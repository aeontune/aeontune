//! The width of a channel, a port of `client/effects/width.ts`

use crate::block::{BLOCK, Block};
use aeon_dsp::math::{flush, tan};
use std::f64::consts::{PI, SQRT_2};

/// Bass below this frequency gets no spread, so that it stays in the middle.
const SPREAD_FROM_HZ: f64 = 200.0;
/// Where the phase of the spread has turned by a half turn more
const TURNS_HZ: [f64; 10] = [
    160.0, 260.0, 420.0, 680.0, 1100.0, 1750.0, 2800.0, 4500.0, 7200.0, 11_500.0,
];

/// An all-pass of the first order
#[derive(Clone, Copy, Debug)]
struct Turn {
    a: f64,
    x: f64,
    y: f64,
}

/// Adds a sound to the left and takes the same from the right, so the sum of both never changes.
#[derive(Clone, Debug)]
pub struct Width {
    turns: [Turn; 10],
    /// The gain and the damping of the highpass, and its two memories
    g: f64,
    a: f64,
    low: f64,
    band: f64,
    settings: Option<(f64, f64)>,
}

impl Width {
    pub fn new(rate: f64) -> Self {
        let g = tan(PI * SPREAD_FROM_HZ / rate);
        Self {
            turns: TURNS_HZ.map(|hz| {
                let t = tan(PI * (hz / rate).min(0.45));
                Turn {
                    a: (t - 1.0) / (t + 1.0),
                    x: 0.0,
                    y: 0.0,
                }
            }),
            g,
            a: 1.0 / (1.0 + g * (g + SQRT_2)),
            low: 0.0,
            band: 0.0,
            settings: None,
        }
    }

    pub fn reset(&mut self) {
        for turn in &mut self.turns {
            (turn.x, turn.y) = (0.0, 0.0);
        }
        (self.low, self.band, self.settings) = (0.0, 0.0, None);
    }

    fn turned(&mut self, x: f64) -> f64 {
        let Self { g, a, .. } = *self;
        let high = (x - (SQRT_2 + g) * self.band - self.low) * a;
        let middle = self.band + g * high;
        let bottom = self.low + g * middle;
        self.band = flush(middle + g * high);
        self.low = flush(bottom + g * middle);
        self.turns.iter_mut().fold(high, |x, turn| {
            let y = flush(turn.a * (x - turn.y) + turn.x);
            (turn.x, turn.y) = (x, y);
            y
        })
    }

    /// The settings, as factors, reach their new values at the end of the block.
    pub fn process(&mut self, block: &mut Block, width: f64, spread: f64) {
        let from = self
            .settings
            .replace((width, spread))
            .unwrap_or((width, spread));
        let spreads = from.1 > 0.0 || spread > 0.0;
        block.each(|frame, left, right| {
            let share = (frame + 1) as f64 / BLOCK as f64;
            let (l, r) = (f64::from(*left), f64::from(*right));
            let mut side = (from.0 + (width - from.0) * share - 1.0) * (l - r) / 2.0;
            if spreads {
                side += (from.1 + (spread - from.1) * share) * self.turned((l + r) / 2.0);
            }
            *left = (l + side) as f32;
            *right = (r - side) as f32;
        });
        block.mono = false;
    }
}
