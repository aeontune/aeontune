use crate::waves::Pending;

#[derive(Clone, Copy, PartialEq)]
pub enum Stage {
    Attack,
    Decay,
    Release,
}

/// The attack aims above the top so that it arrives, and the other stages below their end.
pub const ATTACK_TARGET: f64 = 1.3;
const ENV_FLOOR: f64 = 0.001;

/// The steps of an envelope in a sample
#[derive(Clone, Copy)]
pub struct Steps {
    pub attack: f64,
    pub decay: f64,
    pub release: f64,
}

#[derive(Clone, Copy)]
pub struct Envelope {
    pub value: f64,
    pub stage: Stage,
}

impl Envelope {
    #[inline]
    pub fn advance(&mut self, steps: Steps, sustain: f64) {
        let Self { value, stage } = self;
        match stage {
            Stage::Attack => {
                *value += steps.attack * (ATTACK_TARGET - *value);
                if *value >= 1.0 {
                    *value = 1.0;
                    *stage = Stage::Decay;
                }
            }
            Stage::Decay => {
                *value += steps.decay * (sustain - ENV_FLOOR - *value);
                if *value < sustain {
                    *value = sustain;
                }
            }
            Stage::Release => {
                *value -= steps.release * (ENV_FLOOR + *value);
                if *value < 0.0 {
                    *value = 0.0;
                }
            }
        }
    }
}

pub struct Voice {
    pub id: u32,
    pub active: bool,
    pub gate: bool,
    /// Gave way to a newer note and fades out
    pub fading: bool,
    pub fade: f64,
    /// Order of the note-ons, for finding the oldest
    pub born: u64,
    pub start: f64,
    pub end: f64,
    /// The pitch of the note, and the pitch that sounds while it glides there
    pub key: f64,
    pub pitch: f64,
    pub glide_step: f64,
    pub glide_left: f64,
    /// What the velocity makes of the level, and where the level is on its way there
    pub gain: f64,
    pub level: f64,
    pub cutoff_offset: f64,
    /// Phases of the centre saw and the six side saws
    pub saws: [f64; 7],
    pub osc2: f64,
    pub sub: f64,
    pub pending: Pending,
    pub noise: i32,
    pub amp: Envelope,
    pub filter: Envelope,
    /// Tangent of the cutoff, negative until the first block has set it
    pub g: f64,
    /// Two filter stages with two states each
    pub left: [f64; 4],
    pub right: [f64; 4],
}

impl Voice {
    pub fn new() -> Self {
        let rest = Envelope {
            value: 0.0,
            stage: Stage::Release,
        };
        Self {
            id: 0,
            active: false,
            gate: false,
            fading: false,
            fade: 1.0,
            born: 0,
            start: 0.0,
            end: 0.0,
            key: 60.0,
            pitch: 60.0,
            glide_step: 0.0,
            glide_left: 0.0,
            gain: 1.0,
            level: 1.0,
            cutoff_offset: 0.0,
            saws: [0.0; 7],
            osc2: 0.0,
            sub: 0.0,
            pending: [0.0; 4],
            noise: 1,
            amp: rest,
            filter: rest,
            g: -1.0,
            left: [0.0; 4],
            right: [0.0; 4],
        }
    }

    pub fn reset_filter(&mut self) {
        self.left = [0.0; 4];
        self.right = [0.0; 4];
        self.g = -1.0;
    }
}
