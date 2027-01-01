//! What runs on the audio thread. It never allocates, frees memory, locks or waits.

use crate::shared::{Heard, Shared};
use aeon_play::block::BLOCK;
use aeon_play::loudness::Meter;
use aeon_play::{Desk, Player};
use rtrb::{Consumer, Producer};
use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::Instant;

pub(crate) enum Command {
    Desk(Box<Desk>),
    Play(u32),
    Seek(u32),
    Pause,
    Resume,
    Stop,
}

pub(crate) struct Callback {
    player: Player,
    meter: Meter,
    channels: usize,
    rate: f64,
    commands: Consumer<Command>,
    /// Goes back to be freed
    used: Producer<Box<Desk>>,
    shared: Arc<Shared>,
    /// What was carried out in this buffer, apart from desks
    done: u64,
}

impl Callback {
    pub fn new(
        player: Player,
        channels: usize,
        rate: f64,
        commands: Consumer<Command>,
        used: Producer<Box<Desk>>,
        shared: Arc<Shared>,
    ) -> Self {
        Self {
            player,
            meter: Meter::new(rate),
            channels,
            rate,
            commands,
            used,
            shared,
            done: 0,
        }
    }

    /// Carry out what was asked for, in order. A desk that has to wait for the one before holds up
    /// what comes behind it.
    fn obey(&mut self) {
        // Frees the place for the next desk. It stays where it is while nobody takes the old ones.
        if !self.used.is_full()
            && let Some(desk) = self.player.used()
        {
            let _ = self.used.push(desk);
        }
        while let Ok(command) = self.commands.peek() {
            if matches!(command, Command::Desk(_)) && !self.player.takes() {
                break;
            }
            match self.commands.pop() {
                Ok(Command::Desk(desk)) => {
                    // `takes` was asked before.
                    let _ = self.player.replace(desk);
                    continue;
                }
                Ok(Command::Play(tick)) => {
                    self.shared.ended.store(false, Ordering::Relaxed);
                    self.player.play(tick);
                    self.meter.reset();
                    self.shared.write_reading(None);
                }
                Ok(Command::Seek(tick)) => self.player.seek(tick),
                Ok(Command::Pause) => self.player.pause(),
                Ok(Command::Resume) => self.player.resume(),
                Ok(Command::Stop) => self.player.stop(),
                Err(_) => break,
            }
            self.done += 1;
        }
    }

    /// @param delay Seconds until the first frame is heard
    pub fn fill(&mut self, output: &mut [f32], delay: f64) {
        let begin = Instant::now();
        let channels = self.channels;
        let frames = output.len() / channels;
        for output in output.chunks_mut(BLOCK * channels) {
            self.obey();
            let (mut left, mut right) = ([0.0; BLOCK], [0.0; BLOCK]);
            let count = output.len() / channels;
            self.player.fill(&mut left[..count], &mut right[..count]);
            let gain = self.player.limiter_gain();
            if self.meter.add(&left[..count], &right[..count], gain) {
                self.shared.write_reading(self.meter.reading());
            }
            for (frame, output) in output.chunks_exact_mut(channels).enumerate() {
                match output {
                    [only] => *only = (left[frame] + right[frame]) / 2.0,
                    [first, second, rest @ ..] => {
                        (*first, *second) = (left[frame], right[frame]);
                        rest.fill(0.0);
                    }
                    [] => {}
                }
            }
            for channel in 0..self.player.channels() {
                self.shared.raise_meter(channel, self.player.peak(channel));
            }
            self.shared.raise_master(self.player.master_peak());
        }
        // The player stands at the end of the buffer.
        let delay = delay + frames as f64 / self.rate;
        let (cycle, tick) = self.player.heard_in_pass(delay);
        self.shared.write_heard(Heard {
            at: self.shared.now(),
            cycle,
            tick,
            seconds_per_tick: self.player.seconds_per_tick(),
            playing: self.player.playing(),
            paused: self.player.paused(),
        });
        self.shared
            .ended
            .fetch_or(self.player.ended(), Ordering::Relaxed);
        // Whoever waits for a command reads the place after it.
        self.shared
            .done
            .fetch_add(std::mem::take(&mut self.done), Ordering::Release);
        let share = begin.elapsed().as_secs_f64() * self.rate / frames.max(1) as f64;
        self.shared.raise_load(share as f32);
        if share > 1.0 {
            self.shared.late.fetch_add(1, Ordering::Relaxed);
        }
        self.shared.buffers.fetch_add(1, Ordering::Release);
    }
}
