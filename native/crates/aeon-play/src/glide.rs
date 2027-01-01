//! A value that a user can change while it is heard

/// Seconds in which a value reaches the place that it was moved to
const SECONDS: f64 = 0.01;

/// Follows a value that may move by itself, such as a lane. After a change it glides over from the
/// value that was heard, so no change clicks. Without changes it is the value exactly.
#[derive(Clone, Copy, Debug, Default)]
pub struct Glide {
    heard: Option<f64>,
    /// How far the heard value is from the wanted one, and how many frames are left of it
    offset: f64,
    left: u32,
    frames: u32,
    changed: bool,
}

impl Glide {
    pub fn new(rate: f64) -> Self {
        Self {
            frames: (SECONDS * rate).max(1.0) as u32,
            ..Self::default()
        }
    }

    /// What is asked for next may be elsewhere.
    pub fn change(&mut self) {
        self.changed = true;
    }

    /// Whether the value stands still as long as the wanted one does
    pub fn settled(&self, wanted: f64) -> bool {
        !self.changed && self.left == 0 && self.heard == Some(wanted)
    }

    /// Whether nothing was asked for yet
    pub fn is_new(&self) -> bool {
        self.heard.is_none()
    }

    #[inline]
    pub fn next(&mut self, wanted: f64) -> f64 {
        if self.changed {
            self.changed = false;
            if let Some(heard) = self.heard
                && heard != wanted
            {
                self.offset = heard - wanted;
                self.left = self.frames;
            }
        }
        let value = if self.left > 0 {
            self.left -= 1;
            wanted + self.offset * f64::from(self.left) / f64::from(self.frames)
        } else {
            wanted
        };
        self.heard = Some(value);
        value
    }

    /// The next value is taken at once.
    pub fn reset(&mut self) {
        (self.heard, self.left, self.changed) = (None, 0, false);
    }
}
