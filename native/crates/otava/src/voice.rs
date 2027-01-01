use crate::sync::Pending;
use aeon_dsp::envelope::Envelope;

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
            amp: Envelope::REST,
            filter: Envelope::REST,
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
