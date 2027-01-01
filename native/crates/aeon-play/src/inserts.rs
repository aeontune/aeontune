//! The insert effects of a channel and its width, as `client/channel-effects.ts` builds them

use crate::block::{BLOCK, Block};
use crate::effects::compressor::{Compressor, Settings};
use crate::effects::reverb::Reverb;
use crate::effects::vocal::{Vocal, VocalSettings, vocal_latency};
use crate::effects::width::Width;
use crate::glide::Glide;
use crate::nodes::{DelayLine, LOOP_LATENCY, Overdrive};
use aeon_dsp::math::{js_round, pow};
use aeon_project::{Effect, EffectKind, Tone, VocalScale};

/// The longest settings in `EFFECT_SETTINGS` of the web version, in seconds
const LONGEST_DELAY: f64 = 1.0;
const LONGEST_PRE_DELAY: f64 = 0.2;
/// No effect can have this ID, because the IDs of a project start with a letter or a digit.
const WIDTH_ID: &str = ":width";
const CONTROLS: usize = 5;
/// Seconds in which a new part opens
const ENTRANCE: f64 = 0.01;

pub fn level(decibels: f64) -> f64 {
    pow(10.0, decibels / 20.0)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum InsertKind {
    Delay,
    Overdrive,
    Reverb,
    Compressor,
    Vocal { root: u8, scale: VocalScale },
    Width,
}

/// An effect as it plays. A change of its numbers glides.
#[derive(Clone, Debug, PartialEq)]
pub struct Insert {
    pub id: String,
    pub kind: InsertKind,
    /// The levels of the sound as it comes and of the effect
    pub dry: f64,
    pub wet: f64,
    /// The settings of its kind in the order of the project, with times in seconds
    pub controls: [f64; CONTROLS],
    /// The channel that a compressor listens to, or its own
    pub key: Key,
    /// Frames that the key has to wait for, on a group whose tracks are late
    pub key_wait: usize,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Key {
    Own,
    Channel(usize),
    /// The channel that it named is gone.
    Silence,
}

impl Insert {
    /// @param find The place of a channel by its ID
    pub fn new(effect: &Effect, find: impl Fn(&str) -> Option<usize>) -> Self {
        let mix = if effect.bypass {
            0.0
        } else {
            effect.mix / 100.0
        };
        let mut makeup = 1.0;
        let mut key = Key::Own;
        let (kind, controls) = match &effect.kind {
            EffectKind::Delay { time_ms, feedback } => (
                InsertKind::Delay,
                [time_ms / 1000.0, feedback / 100.0, 0.0, 0.0, 0.0],
            ),
            EffectKind::Overdrive { drive_db } => (
                InsertKind::Overdrive,
                [level(*drive_db), 0.0, 0.0, 0.0, 0.0],
            ),
            EffectKind::Reverb {
                decay_ms,
                damping,
                pre_delay_ms,
            } => (
                InsertKind::Reverb,
                [
                    decay_ms / 1000.0,
                    damping / 100.0,
                    pre_delay_ms / 1000.0,
                    0.0,
                    0.0,
                ],
            ),
            EffectKind::Compressor {
                threshold_db,
                ratio,
                attack_ms,
                release_ms,
                makeup_db,
                sidechain_track_id,
            } => {
                makeup = level(*makeup_db);
                if let Some(id) = sidechain_track_id {
                    key = find(id).map_or(Key::Silence, Key::Channel);
                }
                let times = (attack_ms / 1000.0, release_ms / 1000.0);
                (
                    InsertKind::Compressor,
                    [*threshold_db, *ratio, times.0, times.1, 0.0],
                )
            }
            EffectKind::Vocal {
                root,
                scale,
                tune,
                speed_ms,
                de_ess,
                compress,
                double,
            } => (
                InsertKind::Vocal {
                    root: *root,
                    scale: *scale,
                },
                [*tune, *speed_ms, *de_ess, *compress, *double],
            ),
        };
        Self {
            id: effect.id.clone(),
            kind,
            dry: 1.0 - mix,
            wet: mix * makeup,
            controls,
            key,
            key_wait: 0,
        }
    }

    /// The width of a channel stands behind its effects and works as one more of them.
    pub fn width(tone: &Tone) -> Option<Self> {
        let (width, spread) = (tone.width.unwrap_or(100.0), tone.spread.unwrap_or(0.0));
        let active = !tone.bypass && (width != 100.0 || spread != 0.0);
        active.then(|| Self {
            id: WIDTH_ID.into(),
            kind: InsertKind::Width,
            dry: 0.0,
            wet: 1.0,
            controls: [width / 100.0, spread / 100.0, 0.0, 0.0, 0.0],
            key: Key::Own,
            key_wait: 0,
        })
    }

    /// Frames that it delays its channel by, whatever its settings are
    pub fn latency(&self, rate: f64) -> usize {
        match self.kind {
            InsertKind::Vocal { .. } => vocal_latency(rate),
            _ => 0,
        }
    }

    /// Whether the state of another insert goes on with these settings
    pub fn follows(&self, other: &Self) -> bool {
        self.id == other.id
            && std::mem::discriminant(&self.kind) == std::mem::discriminant(&other.kind)
            && self.key_wait == other.key_wait
    }
}

/// Lets in what a new part hears. A part that is added in the middle of a sound would otherwise
/// begin with a step, which an echo repeats long after the change.
struct Entrance {
    level: f32,
    step: f32,
}

impl Entrance {
    /// It is open long before the first note of a song that starts.
    fn new(rate: f64) -> Self {
        Self {
            level: 0.0,
            step: (1.0 / (ENTRANCE * rate)) as f32,
        }
    }

    fn open(&mut self) {
        self.level = 1.0;
    }

    fn process(&mut self, block: &mut Block) {
        if self.level == 1.0 {
            return;
        }
        block.each(|_, left, right| {
            self.level = (self.level + self.step).min(1.0);
            *left *= self.level;
            *right *= self.level;
        });
    }
}

/// A delay of whole frames
pub struct Wait {
    entrance: Entrance,
    memory: Vec<[f32; 2]>,
    at: usize,
    mono: bool,
}

impl Wait {
    pub fn new(frames: usize, rate: f64) -> Self {
        Self {
            entrance: Entrance::new(rate),
            memory: vec![[0.0; 2]; frames],
            at: 0,
            mono: true,
        }
    }

    pub fn frames(&self) -> usize {
        self.memory.len()
    }

    pub fn process(&mut self, block: &mut Block) {
        if self.memory.is_empty() {
            return;
        }
        self.entrance.process(block);
        // What waits may still be stereo when a mono sound comes in.
        self.mono &= block.mono;
        block.mono = self.mono;
        block.each(|_, left, right| {
            let heard = std::mem::replace(&mut self.memory[self.at], [*left, *right]);
            [*left, *right] = heard;
            self.at = (self.at + 1) % self.memory.len();
        });
    }

    pub fn reset(&mut self) {
        self.memory.fill([0.0; 2]);
        self.mono = true;
        self.entrance.open();
    }
}

enum Processor {
    Delay {
        line: DelayLine,
        /// What the loop hears, one block late
        back: Box<[[f32; 2]; LOOP_LATENCY]>,
    },
    Overdrive(Box<[Overdrive; 2]>),
    Reverb {
        pre_delay: DelayLine,
        reverb: Box<Reverb>,
    },
    Compressor {
        compressor: Compressor,
        wait: Wait,
    },
    Vocal {
        vocal: Box<Vocal>,
        wait: Wait,
    },
    Width(Box<Width>),
}

/// The state of an insert
pub struct Stage {
    rate: f64,
    entrance: Entrance,
    processor: Processor,
    dry: Glide,
    wet: Glide,
    controls: [Glide; CONTROLS],
    /// Whether the last sound that made a mono channel stereo was mono
    was_mono: bool,
}

impl Stage {
    pub fn new(insert: &Insert, rate: f64) -> Self {
        let processor = match insert.kind {
            InsertKind::Delay => Processor::Delay {
                line: DelayLine::new(LONGEST_DELAY * rate),
                back: Box::new([[0.0; 2]; LOOP_LATENCY]),
            },
            InsertKind::Overdrive => Processor::Overdrive(Default::default()),
            InsertKind::Reverb => Processor::Reverb {
                pre_delay: DelayLine::new(LONGEST_PRE_DELAY * rate),
                reverb: Box::new(Reverb::new(rate)),
            },
            InsertKind::Compressor => Processor::Compressor {
                compressor: Compressor::new(rate),
                wait: Wait::new(insert.key_wait, rate),
            },
            InsertKind::Vocal { .. } => Processor::Vocal {
                vocal: Box::new(Vocal::new(rate)),
                wait: Wait::new(insert.latency(rate), rate),
            },
            InsertKind::Width => Processor::Width(Box::new(Width::new(rate))),
        };
        Self {
            rate,
            entrance: Entrance::new(rate),
            processor,
            dry: Glide::new(rate),
            wet: Glide::new(rate),
            controls: [Glide::new(rate); CONTROLS],
            was_mono: false,
        }
    }

    /// The settings have changed.
    pub fn change(&mut self) {
        for glide in [&mut self.dry, &mut self.wet]
            .into_iter()
            .chain(&mut self.controls)
        {
            glide.change();
        }
    }

    pub fn reset(&mut self) {
        for glide in [&mut self.dry, &mut self.wet]
            .into_iter()
            .chain(&mut self.controls)
        {
            glide.reset();
        }
        self.was_mono = false;
        self.entrance.open();
        match &mut self.processor {
            Processor::Delay { line, back } => {
                line.reset();
                back.fill([0.0; 2]);
            }
            Processor::Overdrive(sides) => sides.iter_mut().for_each(Overdrive::reset),
            Processor::Reverb { pre_delay, reverb } => {
                pre_delay.reset();
                reverb.reset();
            }
            Processor::Compressor { compressor, wait } => {
                compressor.reset();
                wait.reset();
            }
            Processor::Vocal { vocal, wait } => {
                vocal.reset();
                wait.reset();
            }
            Processor::Width(width) => width.reset(),
        }
    }

    /// Whether it makes a mono sound stereo
    pub fn widens(&self) -> bool {
        matches!(
            self.processor,
            Processor::Reverb { .. } | Processor::Vocal { .. } | Processor::Width(_)
        )
    }

    /// Change the block. Returns whether it made a mono sound stereo, whose level then follows the
    /// pan of the channel.
    /// @param keys What the sidechains hear of each channel, and what this one plays into itself
    pub fn process(&mut self, block: &mut Block, insert: &Insert, keys: &[Block]) -> bool {
        let rate = self.rate;
        let mut dry = block.clone();
        if block.peak() > 0.0 {
            self.was_mono = block.mono;
        }
        self.entrance.process(block);
        // A control that an effect reads once in a block is read at its first frame.
        let mut first = [0.0; CONTROLS];
        let mut later = [[0.0; BLOCK]; 3];
        for (index, glide) in self.controls.iter_mut().enumerate() {
            let wanted = insert.controls[index];
            first[index] = wanted;
            if glide.settled(wanted) {
                if let Some(later) = later.get_mut(index) {
                    later.fill(wanted);
                }
                continue;
            }
            for frame in 0..BLOCK {
                let value = glide.next(wanted);
                if frame == 0 {
                    first[index] = value;
                }
                if let Some(later) = later.get_mut(index) {
                    later[frame] = value;
                }
            }
        }
        match &mut self.processor {
            Processor::Delay { line, back } => {
                let [times, feedback, _] = &later;
                block.each(|frame, left, right| {
                    let heard = line.read(times[frame] * rate);
                    let gain = feedback[frame] as f32;
                    let loop_back = std::mem::replace(&mut back[frame], heard);
                    line.write([*left + loop_back[0] * gain, *right + loop_back[1] * gain]);
                    [*left, *right] = heard;
                });
            }
            Processor::Overdrive(sides) => {
                let [first, second] = &mut **sides;
                let [drive, ..] = &later;
                block.each(|frame, left, right| {
                    *left = first.next(*left * drive[frame] as f32);
                    *right = second.next(*right * drive[frame] as f32);
                });
            }
            Processor::Reverb { pre_delay, reverb } => {
                let [_, _, times] = &later;
                block.each(|frame, left, right| {
                    // Without a delay the sound is heard in the frame that it comes in.
                    pre_delay.write([*left, *right]);
                    [*left, *right] = pre_delay.read(times[frame] * rate + 1.0);
                });
                reverb.process(block, first[0], first[1]);
            }
            Processor::Compressor { compressor, wait } => {
                let [threshold_db, ratio, attack, release, _] = first;
                let mut change = [0.0; BLOCK];
                let settings = Settings {
                    threshold_db,
                    ratio,
                    attack,
                    release,
                };
                let mut waiting = Block::default();
                let key = match insert.key {
                    Key::Own => &*block,
                    Key::Channel(place) if wait.frames() > 0 => {
                        waiting = keys[place].clone();
                        wait.process(&mut waiting);
                        &waiting
                    }
                    Key::Channel(place) => &keys[place],
                    Key::Silence => &waiting,
                };
                compressor.process(&key.left, &key.right, &mut change, settings);
                block.each(|frame, left, right| {
                    let gain = 1.0 + change[frame];
                    *left *= gain;
                    *right *= gain;
                });
            }
            Processor::Vocal { vocal, wait } => {
                wait.process(&mut dry);
                let InsertKind::Vocal { root, scale } = insert.kind else {
                    return false;
                };
                // A control that glides to its place never quite gets there.
                let [tune, speed_ms, de_ess, compress, double] =
                    first.map(|x| js_round(x * 100.0) / 100.0);
                let settings = VocalSettings {
                    root,
                    scale,
                    tune,
                    speed_ms,
                    de_ess,
                    compress,
                    double,
                };
                vocal.process(block, &settings);
            }
            Processor::Width(width) => {
                width.process(block, first[0], first[1]);
            }
        }
        block.mono &= dry.mono;
        block.each(|frame, left, right| {
            let (dry_gain, wet_gain) = (
                self.dry.next(insert.dry) as f32,
                self.wet.next(insert.wet) as f32,
            );
            *left = dry.left[frame] * dry_gain + *left * wet_gain;
            *right = dry.right[frame] * dry_gain + *right * wet_gain;
        });
        self.widens() && self.was_mono
    }
}
