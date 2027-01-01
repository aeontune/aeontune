//! What the instruments of AeonTune share. Nothing here knows where the sound goes: no files, no
//! threads, no clock and no code for one platform.

pub mod echo;
pub mod envelope;
pub mod half_band;
pub mod math;
pub mod shape;
pub mod waves;

/// A note on the clock of the caller, in seconds
#[derive(Clone, Copy, Debug)]
pub struct Note {
    /// Names the note for `release`. Callers that know the end of every note leave it at 0.
    pub id: u32,
    pub start: f64,
    /// Infinity for a key that is held until `release`
    pub end: f64,
    pub pitch: f64,
    /// From 0 to 1
    pub velocity: f64,
    /// The pitch that a legato note glides from
    pub slide_from: Option<f64>,
    /// The beat of the song on which it starts. Without one its patterns start with the note.
    pub beat: Option<f64>,
}

impl Note {
    /// Whether all of it can be played. Only the end may be infinite.
    pub fn is_sound(&self) -> bool {
        let Self {
            start,
            end,
            pitch,
            velocity,
            ..
        } = self;
        start.is_finite() && !end.is_nan() && pitch.is_finite() && velocity.is_finite()
    }
}

/// One control of an instrument. The list comes from the TypeScript of the studio.
#[derive(Debug)]
pub struct Param {
    pub id: &'static str,
    pub label: &'static str,
    pub group: &'static str,
    pub min: f64,
    pub max: f64,
    pub initial: f64,
    /// Positions of a switch, from `min` in steps of 1. Empty for a knob.
    pub options: &'static [&'static str],
}

impl Param {
    /// A value inside the range, and a whole number for a switch
    #[inline]
    pub fn limit(&self, value: f64) -> f64 {
        let limited = value.clamp(self.min, self.max);
        if self.options.is_empty() {
            limited
        } else {
            math::js_round(limited)
        }
    }
}

/// A named sound: values by the index of their control. The others take their initial value.
#[derive(Debug)]
pub struct Program {
    pub id: &'static str,
    pub name: &'static str,
    pub category: &'static str,
    pub values: &'static [(usize, f64)],
}

/// An instrument that plays notes into two channels. Every platform plays it through this.
///
/// `render` and everything that runs while a note sounds allocate no memory.
pub trait Instrument {
    const PARAMS: &'static [Param];
    const PROGRAMS: &'static [Program];

    fn new(rate: f64, bpm: f64) -> Self;
    /// Compute what all instances share, before anything plays.
    fn prepare() {}
    /// Turn a control by its index. It moves to the new value over a few milliseconds.
    fn set_param(&mut self, index: usize, value: f64);
    fn set_bpm(&mut self, bpm: f64);
    /// Add a note. They need not come in time order.
    fn add(&mut self, note: Note);
    /// Let go of the notes with this ID at a time.
    fn release(&mut self, id: u32, at: f64);
    /// Forget the notes that have not started. Sounding notes run to their end.
    fn clear(&mut self);
    /// Forget every note and fade all sound out within a few milliseconds.
    fn silence(&mut self);
    /// Render into two channels of one length, whose first sample is at `time` seconds.
    fn render(&mut self, left: &mut [f32], right: &mut [f32], time: f64);
    /// Whether nothing sounds, rings or waits
    fn finished(&self) -> bool;
    /// Voices that sound and are not fading out after a cut
    fn sounding(&self) -> usize;
}
