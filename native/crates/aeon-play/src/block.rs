//! The piece of sound that everything in the player works on

/// Frames of a block. The web version renders as many at once, and some controls move once in them.
pub const BLOCK: usize = 128;

/// A block of a signal. A mono signal has the same samples on both sides, and the flag matters to
/// the panner, which plays mono and stereo by different laws.
#[derive(Clone)]
pub struct Block {
    pub left: [f32; BLOCK],
    pub right: [f32; BLOCK],
    pub mono: bool,
}

impl Default for Block {
    fn default() -> Self {
        Self {
            left: [0.0; BLOCK],
            right: [0.0; BLOCK],
            mono: true,
        }
    }
}

impl Block {
    pub fn clear(&mut self) {
        *self = Self::default();
    }

    /// Add another signal. Mono meets stereo on both sides.
    pub fn add(&mut self, other: &Self) {
        self.mono &= other.mono;
        for (to, from) in self.left.iter_mut().zip(&other.left) {
            *to += from;
        }
        for (to, from) in self.right.iter_mut().zip(&other.right) {
            *to += from;
        }
    }

    /// Change each frame by its place.
    #[inline]
    pub fn each(&mut self, mut change: impl FnMut(usize, &mut f32, &mut f32)) {
        for (index, (left, right)) in self.left.iter_mut().zip(&mut self.right).enumerate() {
            change(index, left, right);
        }
    }

    pub fn peak(&self) -> f32 {
        let highest = |side: &[f32]| side.iter().fold(0.0_f32, |peak, x| peak.max(x.abs()));
        highest(&self.left).max(highest(&self.right))
    }
}
