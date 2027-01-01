//! Wave tables: a new waveform and pitch for a voice on every frame. `spec.rs` has the tables.

pub struct TableStep {
    /// Waveform bits of the control register, in place of the waveform of the oscillator
    pub wave: Option<u8>,
    /// Semitones above the played note
    pub semi: f64,
    /// A fixed pitch as a MIDI note, whatever note is played
    pub fixed: Option<f64>,
}

pub struct WaveTable {
    pub steps: &'static [TableStep],
    /// The step that follows the last one. Without it the last step stays.
    pub turn: Option<usize>,
}

impl WaveTable {
    /// The step that plays on a frame, counted from the start of the note
    pub fn step(&self, frame: usize) -> &'static TableStep {
        let count = self.steps.len();
        let at = match self.turn {
            _ if frame < count => frame,
            Some(turn) if turn < count => turn + (frame - count) % (count - turn),
            _ => count - 1,
        };
        &self.steps[at]
    }
}
