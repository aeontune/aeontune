//! What the audio thread tells the others, without a lock

use aeon_play::loudness::Reading;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering, fence};
use std::time::Instant;

/// The channels that have a meter. It is more than a song of any sensible size has.
const METERS: usize = 1024;

/// The place that is heard at a moment
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(crate) struct Heard {
    /// Nanoseconds since the start of `Shared`
    pub at: u64,
    /// The pass of the loop
    pub cycle: u64,
    pub tick: f64,
    pub seconds_per_tick: f64,
    pub playing: bool,
    pub paused: bool,
}

/// How much of its time the audio thread needs
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Load {
    /// The largest share of the time of a buffer since the last look. Above 1 the sound breaks up.
    pub peak: f32,
    /// Buffers that came too late since the device was opened
    pub late: u32,
}

pub(crate) struct Shared {
    start: Instant,
    /// Odd while the audio thread writes the place
    turn: AtomicU64,
    at: AtomicU64,
    cycle: AtomicU64,
    tick: AtomicU64,
    seconds_per_tick: AtomicU64,
    playing: AtomicBool,
    paused: AtomicBool,
    /// Commands that the audio thread has carried out
    pub done: AtomicU64,
    /// Buffers that were filled. It stands still when a device has gone quiet.
    pub buffers: AtomicU64,
    /// Whether the song ran to its end since the last start
    pub ended: AtomicBool,
    meters: Box<[AtomicU32]>,
    master: AtomicU32,
    /// Loudness and limiter of the output. No number where there is no reading.
    reading: [AtomicU32; 2],
    load: AtomicU32,
    pub late: AtomicU32,
}

/// Levels are never negative, and for those the order of the bits is the order of the numbers.
fn raise(meter: &AtomicU32, level: f32) {
    meter.fetch_max(level.max(0.0).to_bits(), Ordering::Relaxed);
}

fn take(meter: &AtomicU32) -> f32 {
    f32::from_bits(meter.swap(0, Ordering::Relaxed))
}

impl Shared {
    pub fn new() -> Self {
        Self {
            start: Instant::now(),
            turn: AtomicU64::new(0),
            at: AtomicU64::new(0),
            cycle: AtomicU64::new(0),
            tick: AtomicU64::new(0),
            seconds_per_tick: AtomicU64::new(0),
            playing: AtomicBool::new(false),
            paused: AtomicBool::new(false),
            done: AtomicU64::new(0),
            buffers: AtomicU64::new(0),
            ended: AtomicBool::new(false),
            meters: (0..METERS).map(|_| AtomicU32::new(0)).collect(),
            master: AtomicU32::new(0),
            reading: [f32::NAN; 2].map(|none| AtomicU32::new(none.to_bits())),
            load: AtomicU32::new(0),
            late: AtomicU32::new(0),
        }
    }

    pub fn now(&self) -> u64 {
        self.start.elapsed().as_nanos() as u64
    }

    /// Only one thread may write.
    pub fn write_heard(&self, heard: Heard) {
        let turn = self.turn.load(Ordering::Relaxed);
        self.turn.store(turn + 1, Ordering::Relaxed);
        fence(Ordering::Release);
        self.at.store(heard.at, Ordering::Relaxed);
        self.cycle.store(heard.cycle, Ordering::Relaxed);
        self.tick.store(heard.tick.to_bits(), Ordering::Relaxed);
        self.seconds_per_tick
            .store(heard.seconds_per_tick.to_bits(), Ordering::Relaxed);
        self.playing.store(heard.playing, Ordering::Relaxed);
        self.paused.store(heard.paused, Ordering::Relaxed);
        self.turn.store(turn + 2, Ordering::Release);
    }

    pub fn heard(&self) -> Heard {
        loop {
            let turn = self.turn.load(Ordering::Acquire);
            let heard = Heard {
                at: self.at.load(Ordering::Relaxed),
                cycle: self.cycle.load(Ordering::Relaxed),
                tick: f64::from_bits(self.tick.load(Ordering::Relaxed)),
                seconds_per_tick: f64::from_bits(self.seconds_per_tick.load(Ordering::Relaxed)),
                playing: self.playing.load(Ordering::Relaxed),
                paused: self.paused.load(Ordering::Relaxed),
            };
            fence(Ordering::Acquire);
            if turn.is_multiple_of(2) && turn == self.turn.load(Ordering::Relaxed) {
                return heard;
            }
            std::hint::spin_loop();
        }
    }

    pub fn raise_meter(&self, channel: usize, level: f32) {
        if let Some(meter) = self.meters.get(channel) {
            raise(meter, level);
        }
    }

    pub fn raise_master(&self, level: f32) {
        raise(&self.master, level);
    }

    pub fn write_reading(&self, reading: Option<Reading>) {
        let values = reading.map_or([f64::NAN; 2], |x| [x.short_term, x.reduction]);
        for (place, value) in self.reading.iter().zip(values) {
            place.store((value as f32).to_bits(), Ordering::Relaxed);
        }
    }

    pub fn reading(&self) -> Option<Reading> {
        let [short_term, reduction] =
            [0, 1].map(|at| f64::from(f32::from_bits(self.reading[at].load(Ordering::Relaxed))));
        (!short_term.is_nan() && !reduction.is_nan()).then_some(Reading {
            short_term,
            reduction,
        })
    }

    pub fn raise_load(&self, share: f32) {
        raise(&self.load, share);
    }

    /// The loudest sample of a channel since the last look
    pub fn meter(&self, channel: usize) -> f32 {
        self.meters.get(channel).map_or(0.0, take)
    }

    pub fn master(&self) -> f32 {
        take(&self.master)
    }

    pub fn load(&self) -> Load {
        Load {
            peak: take(&self.load),
            late: self.late.load(Ordering::Relaxed),
        }
    }
}
