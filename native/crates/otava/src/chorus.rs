use aeon_dsp::echo::Line;
use aeon_dsp::math::sin;
use std::f64::consts::PI;

const CHORUS_BASE_SECONDS: f64 = 0.007;

/// Two delay lines swept in opposite directions, one for each side
pub struct Chorus {
    rate: f64,
    left: Line,
    right: Line,
    write: usize,
    phase: f64,
    sweep: f64,
}

impl Chorus {
    pub fn new(rate: f64) -> Self {
        Self {
            rate,
            left: Line::new(0.03 * rate),
            right: Line::new(0.03 * rate),
            write: 0,
            phase: 0.0,
            sweep: 0.0,
        }
    }

    pub fn reset(&mut self) {
        self.left.0.fill(0.0);
        self.right.0.fill(0.0);
        self.sweep = 0.0;
    }

    pub fn process(&mut self, l: &mut [f64], r: &mut [f64], amount: f64, hz: f64) {
        let rate = self.rate;
        let length = l.len() as f64;
        self.phase += (length * hz) / rate;
        self.phase -= self.phase.floor();
        let depth = (0.001 + 0.0025 * amount) * rate;
        let base = CHORUS_BASE_SECONDS * rate;
        let target = depth * sin(2.0 * PI * self.phase);
        let slope = (target - self.sweep) / length;
        let wet = 0.85 * amount;
        let dry = 1.0 / (1.0 + wet * wet).sqrt();
        let mask = self.left.0.len() - 1;
        for (l, r) in l.iter_mut().zip(r) {
            self.sweep += slope;
            self.left.0[self.write] = *l;
            self.right.0[self.write] = *r;
            let write = self.write as f64;
            let wet_left = self.left.read(write - base - self.sweep);
            let wet_right = self.right.read(write - base + self.sweep);
            *l = dry * (*l + wet * wet_left);
            *r = dry * (*r + wet * wet_right);
            self.write = (self.write + 1) & mask;
        }
    }
}
