//! Owns the device and gives the audio thread what it needs. Building a desk and opening a device
//! may take a while, so this has a thread of its own.

use crate::callback::{Callback, Command};
use crate::device::{Backend, DeviceInfo, Trouble};
use crate::shared::{Heard, Shared};
use crate::sound::{Info, Notice};
use aeon_play::{Arranger, Desk, Player, Range};
use aeon_project::{Arrangement, Project, compile};
use rtrb::{Consumer, Producer, RingBuffer};
use std::sync::atomic::Ordering;
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

/// Commands that the audio thread may be behind by
const COMMANDS: usize = 256;
/// Desks that may be on their way. While a knob turns, the newest one waits here instead.
const DESKS: usize = 2;
/// How long the device stays awake after the last sound, tails included
const AWAKE: Duration = Duration::from_secs(5);
/// A device that fills no buffer for so long while a song plays has to be opened again.
const STUCK: Duration = Duration::from_secs(1);

pub(crate) enum Request {
    Song(Arc<Project>, Range),
    Play(u32),
    Seek(u32),
    Pause,
    Resume,
    Stop,
    /// Play through the device with this ID, or through the one that the system uses.
    Output(Option<String>),
    /// Look for devices.
    Look,
}

struct Open<S> {
    stream: S,
    device: DeviceInfo,
    arranger: Arranger,
    commands: Producer<Command>,
    used: Consumer<Box<Desk>>,
    /// Desks that did not come back yet, without the one that plays
    away: usize,
    resting: bool,
}

pub(crate) struct Control<B: Backend> {
    backend: B,
    shared: Arc<Shared>,
    info: Arc<Mutex<Info>>,
    open: Option<Open<B::Stream>>,
    song: Option<(Arc<Project>, Arc<Arrangement>, Range)>,
    /// Whether the song changed since the last desk
    changed: bool,
    /// The device that the user chose
    choice: Option<String>,
    /// Whether the user wants to hear the song
    playing: bool,
    paused: bool,
    /// Requests to play, move or stop that were handled
    handled: u64,
    trouble: (Sender<Trouble>, Receiver<Trouble>),
    /// When something was last heard, and when the last buffer was filled
    awake: Instant,
    buffers: (u64, Instant),
}

impl<B: Backend> Control<B> {
    pub fn new(backend: B, shared: Arc<Shared>, info: Arc<Mutex<Info>>) -> Self {
        Self {
            backend,
            shared,
            info,
            open: None,
            song: None,
            changed: false,
            choice: None,
            playing: false,
            paused: false,
            handled: 0,
            trouble: channel(),
            awake: Instant::now(),
            buffers: (0, Instant::now()),
        }
    }

    fn tell(&self, change: impl FnOnce(&mut Info)) {
        change(&mut self.info.lock().unwrap_or_else(PoisonError::into_inner));
    }

    /// Carry out requests, and what has to be done from time to time.
    pub fn work(&mut self, requests: impl Iterator<Item = Request>, now: Instant) {
        let mut requests = requests.peekable();
        while let Some(request) = requests.next() {
            // Only the newest of several songs in a row counts.
            let old = matches!(request, Request::Song(..))
                && matches!(requests.peek(), Some(Request::Song(..)));
            if !old {
                self.handle(request, now);
            }
        }
        self.tick(now);
    }

    /// Nothing is on its way to the audio thread any more.
    fn settle(&self) {
        self.shared.done.store(self.handled, Ordering::Release);
    }

    fn handle(&mut self, request: Request, now: Instant) {
        if !matches!(
            request,
            Request::Song(..) | Request::Output(_) | Request::Look
        ) {
            self.handled += 1;
        }
        match request {
            Request::Song(project, range) => {
                let fresh = compile(&project);
                // The same notes again save the work of going through them.
                let arrangement = match self.song.take() {
                    Some((_, known, _)) if *known == fresh => known,
                    _ => Arc::new(fresh),
                };
                self.song = Some((project, arrangement, range));
                self.changed = true;
            }
            Request::Play(tick) => {
                self.return_to_choice(now);
                (self.playing, self.paused) = (true, false);
                self.awake = now;
                if self.open.is_none() {
                    self.open(tick, now);
                    self.settle();
                } else {
                    self.command(Command::Play(tick), now);
                }
            }
            Request::Seek(tick) => self.command(Command::Seek(tick), now),
            Request::Pause => {
                self.paused = self.playing;
                self.awake = now;
                self.command(Command::Pause, now);
            }
            Request::Resume => {
                self.paused = false;
                self.awake = now;
                self.command(Command::Resume, now);
            }
            Request::Stop => {
                (self.playing, self.paused) = (false, false);
                self.awake = now;
                self.command(Command::Stop, now);
            }
            Request::Output(choice) => {
                self.choice = choice;
                self.reopen(now);
            }
            Request::Look => {
                let outputs = self.backend.outputs();
                self.tell(|info| info.outputs = outputs);
            }
        }
    }

    fn tick(&mut self, now: Instant) {
        while let Ok(trouble) = self.trouble.1.try_recv() {
            self.repair(trouble, now);
        }
        if let Some(open) = &mut self.open {
            while open.used.pop().is_ok() {
                open.away = open.away.saturating_sub(1);
            }
        }
        if self.shared.ended.load(Ordering::Relaxed) && self.playing {
            self.playing = false;
            self.awake = now;
        }
        self.send_desk(false);
        let filled = self.shared.buffers.load(Ordering::Acquire);
        let resting = self.open.as_ref().is_some_and(|open| open.resting);
        if filled != self.buffers.0 || !self.playing || resting {
            self.buffers = (filled, now);
        } else if now.duration_since(self.buffers.1) > STUCK {
            self.reopen(now);
        }
        if (!self.playing || self.paused) && now.duration_since(self.awake) > AWAKE {
            self.rest(true);
        }
    }

    /// How long `tick` can wait when nothing is asked for
    pub fn pause(&self) -> Duration {
        let waiting = |open: &Open<B::Stream>| self.changed || open.away > 0;
        Duration::from_millis(match &self.open {
            Some(open) if !open.resting && waiting(open) => 5,
            Some(open) if !open.resting => 100,
            _ => 1000,
        })
    }

    fn rest(&mut self, rest: bool) {
        if let Some(open) = &mut self.open
            && open.resting != rest
            && self.backend.rest(&open.stream, rest).is_ok()
        {
            open.resting = rest;
        }
    }

    fn command(&mut self, command: Command, now: Instant) {
        // What was asked for earlier comes first.
        self.send_desk(true);
        if matches!(command, Command::Play(_) | Command::Resume) {
            self.rest(false);
        }
        let sent = self
            .open
            .as_mut()
            .is_some_and(|open| open.commands.push(command).is_ok());
        if !sent {
            self.reopen(now);
            self.settle();
        }
    }

    /// Give the audio thread the newest song.
    fn send_desk(&mut self, at_once: bool) {
        if !self.changed {
            return;
        }
        let (Some(open), Some((project, arrangement, range))) = (&mut self.open, &self.song) else {
            return;
        };
        if open.commands.is_full() || (open.away >= DESKS && !at_once) {
            return;
        }
        let desk = open.arranger.desk(project, arrangement, *range);
        if open.commands.push(Command::Desk(desk)).is_ok() {
            open.away += 1;
            self.changed = false;
        }
    }

    /// Open the chosen device, or the one of the system where that does not work.
    fn open(&mut self, tick: u32, now: Instant) {
        let Some((project, arrangement, range)) = &self.song else {
            self.playing = false;
            return;
        };
        let mut failed = None;
        let choices = [self.choice.as_deref(), None];
        let choices = if self.choice.is_some() {
            &choices[..]
        } else {
            &choices[1..]
        };
        for choice in choices {
            let mut parts = None;
            let (shared, playing, paused) = (&self.shared, self.playing, self.paused);
            let mut start = |rate: f64, channels: usize| {
                let mut arranger = Arranger::new(rate);
                let mut player = Player::new(rate, arranger.desk(project, arrangement, *range));
                if playing {
                    shared.ended.store(false, Ordering::Relaxed);
                    player.play(tick);
                    if paused {
                        player.pause();
                    }
                }
                // No other callback is left that could write it.
                shared.write_heard(Heard {
                    cycle: 0,
                    at: shared.now(),
                    tick: f64::from(tick),
                    seconds_per_tick: player.seconds_per_tick(),
                    playing,
                    paused,
                });
                let (commands, obeyed) = RingBuffer::new(COMMANDS);
                let (used, back) = RingBuffer::new(DESKS + 2);
                parts = Some((arranger, commands, back));
                Callback::new(player, channels, rate, obeyed, used, shared.clone())
            };
            let report = self.trouble.0.clone();
            let opened = self
                .backend
                .open(*choice, &mut start, report, self.shared.clone());
            match (opened, parts) {
                (Ok((stream, rate)), Some((arranger, commands, used))) => {
                    let device = match choice {
                        Some(id) => self.backend.outputs().into_iter().find(|x| x.id == *id),
                        None => self.backend.default_output(),
                    };
                    let device = device.unwrap_or(DeviceInfo {
                        id: String::new(),
                        name: "Unknown device".into(),
                    });
                    self.tell(|info| {
                        info.device = Some(device.clone());
                        info.rate = rate;
                    });
                    self.open = Some(Open {
                        stream,
                        device,
                        arranger,
                        commands,
                        used,
                        away: 0,
                        resting: false,
                    });
                    self.changed = false;
                    self.buffers = (self.shared.buffers.load(Ordering::Acquire), now);
                    return;
                }
                (Err(error), _) => failed = Some(error),
                (Ok(_), None) => {}
            }
        }
        self.playing = false;
        let why = failed.unwrap_or_else(|| "There is no device to play through.".into());
        self.tell(|info| {
            info.device = None;
            info.notices.push(Notice::Silent { why });
        });
    }

    /// Open the device again, and go on from the place that was heard last.
    fn reopen(&mut self, now: Instant) {
        let tick = self.shared.heard().tick as u32;
        if self.open.take().is_none() {
            return;
        }
        if self.playing {
            self.open(tick, now);
        }
        if self.open.is_none() {
            let heard = self.shared.heard();
            self.shared.write_heard(Heard {
                playing: false,
                paused: false,
                ..heard
            });
        }
        // Commands that did not arrive will not be carried out any more.
        self.settle();
    }

    /// A device that was chosen and came back is used again from the next start on.
    fn return_to_choice(&mut self, now: Instant) {
        let (Some(choice), Some(open)) = (&self.choice, &self.open) else {
            return;
        };
        if open.device.id != *choice && self.backend.outputs().iter().any(|x| x.id == *choice) {
            self.playing = false;
            self.reopen(now);
        }
    }

    fn repair(&mut self, trouble: Trouble, now: Instant) {
        let Some(open) = &self.open else { return };
        let before = open.device.clone();
        // The system also moves the sound where headphones are unplugged.
        let gone =
            trouble == Trouble::Gone || !self.backend.outputs().iter().any(|x| x.id == before.id);
        if gone {
            // A loudspeaker in the room should not go on with what headphones played.
            let played = std::mem::take(&mut self.playing) && !self.paused;
            self.paused = false;
            self.reopen(now);
            self.tell(|info| {
                info.device = None;
                info.notices.push(Notice::Unplugged {
                    device: before.name,
                    played,
                });
            });
        } else {
            self.reopen(now);
        }
    }
}
