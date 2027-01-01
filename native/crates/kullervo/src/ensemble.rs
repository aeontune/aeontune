//! Swept delay lines. I and II are two lines that move in opposite directions, one for each
//! side. Ens is three lines a third of a cycle apart, each moved by a slow and a fast sweep at
//! once, as in the string machines of the 1970s.

use aeon_dsp::echo::Line;
use aeon_dsp::math::sin;
use std::f64::consts::PI;

const FADE_SECONDS: f64 = 0.01;

struct Kind {
    /// Seconds
    delay: f64,
    /// Rate in hertz and depth in seconds of the slow and of the fast sweep
    slow: (f64, f64),
    fast: (f64, f64),
    /// Level of the wet side at the full amount, and how much the dry side gives way to it
    wet: f64,
    duck: f64,
    /// Three lines sound
    three: bool,
}

const KINDS: [Kind; 3] = [
    Kind {
        delay: 0.006,
        slow: (0.5, 0.0016),
        fast: (0.0, 0.0),
        wet: 0.9,
        duck: 0.0,
        three: false,
    },
    Kind {
        delay: 0.006,
        slow: (0.85, 0.0019),
        fast: (0.0, 0.0),
        wet: 0.9,
        duck: 0.0,
        three: false,
    },
    Kind {
        delay: 0.005,
        slow: (0.63, 0.0011),
        fast: (6.1, 0.00011),
        wet: 1.25,
        duck: 0.55,
        three: true,
    },
];

pub struct Ensemble {
    rate: f64,
    lines: [Line; 3],
    write: usize,
    slow: f64,
    fast: f64,
    /// Falls to zero while the kind changes
    fade: f64,
    sweep: [f64; 3],
    /// The kind that sounds, or nothing before the first block
    kind: Option<usize>,
}

impl Ensemble {
    pub fn new(rate: f64) -> Self {
        Self {
            rate,
            lines: std::array::from_fn(|_| Line::new(0.03 * rate)),
            write: 0,
            slow: 0.0,
            fast: 0.0,
            fade: 1.0,
            sweep: [0.0; 3],
            kind: None,
        }
    }

    pub fn reset(&mut self) {
        for line in &mut self.lines {
            line.0.fill(0.0);
        }
        self.slow = 0.0;
        self.fast = 0.0;
        self.fade = 1.0;
        self.sweep = [0.0; 3];
        self.kind = None;
    }

    pub fn process(&mut self, l: &mut [f64], r: &mut [f64], amount: f64, wanted: usize) {
        let rate = self.rate;
        let length = l.len() as f64;
        let mut jump = false;
        match self.kind {
            None => {
                self.kind = Some(wanted);
                jump = true;
            }
            Some(kind) if kind != wanted => {
                // The lines of another kind sit elsewhere, so the wet side dips while they move.
                self.fade -= length / (FADE_SECONDS * rate);
                if self.fade <= 0.0 {
                    self.fade = 0.0;
                    self.kind = Some(wanted);
                    jump = true;
                }
            }
            Some(_) if self.fade < 1.0 => {
                self.fade = (self.fade + length / (FADE_SECONDS * rate)).min(1.0);
            }
            Some(_) => {}
        }
        let kind = &KINDS[self.kind.unwrap_or(0).min(2)];
        self.slow += (length * kind.slow.0) / rate;
        self.slow -= self.slow.floor();
        self.fast += (length * kind.fast.0) / rate;
        self.fast -= self.fast.floor();
        let mut slope = [0.0; 3];
        for (n, slope) in slope.iter_mut().enumerate() {
            let offset = n as f64 / if kind.three { 3.0 } else { 2.0 };
            let target = rate
                * (kind.delay
                    + kind.slow.1 * sin(2.0 * PI * (self.slow + offset))
                    + kind.fast.1 * sin(2.0 * PI * (self.fast + offset)));
            if jump {
                self.sweep[n] = target;
            }
            *slope = (target - self.sweep[n]) / length;
        }
        let wet = kind.wet * amount * self.fade;
        let dry = 1.0 - kind.duck * amount * self.fade;
        let norm = 1.0 / (dry * dry + wet * wet).sqrt();
        let dry_gain = dry * norm;
        let side_gain = wet * norm * if kind.three { 0.8 } else { 1.0 };
        let centre_gain = if kind.three { wet * norm * 0.6 } else { 0.0 };
        let mask = self.lines[0].0.len() - 1;
        for (l, r) in l.iter_mut().zip(r) {
            let input = [*l, *r, 0.5 * (*l + *r)];
            let mut out = [0.0; 3];
            for n in 0..3 {
                self.sweep[n] += slope[n];
                self.lines[n].0[self.write] = input[n];
                out[n] = self.lines[n].read(self.write as f64 - self.sweep[n]);
            }
            let centre = centre_gain * out[2];
            *l = dry_gain * input[0] + side_gain * out[0] + centre;
            *r = dry_gain * input[1] + side_gain * out[1] + centre;
            self.write = (self.write + 1) & mask;
        }
    }
}
