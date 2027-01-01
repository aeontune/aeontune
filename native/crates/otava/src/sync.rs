//! Oscillator 2 while oscillator 1 syncs it

use aeon_dsp::waves::{Pace, after, before, corner};

/// Samples of a synced oscillator 2 that still wait for the edges after them: from two before the
/// newest to one after it
pub type Pending = [f64; 4];

/// Add a step of the given height to the samples around it. `x` is how long before the newest the
/// step is.
fn place_step(q: &mut Pending, x: f64, height: f64) {
    q[0] += height * before(x - 2.0);
    q[1] += height * before(x - 1.0);
    q[2] += height * after(x);
    q[3] += height * after(x + 1.0);
}
/// The same for a corner where the slope changes by `change` a sample
fn place_corner(q: &mut Pending, x: f64, change: f64) {
    q[0] += change * corner(x - 2.0);
    q[1] += change * corner(x - 1.0);
    q[2] += change * corner(x);
    q[3] += change * corner(x + 1.0);
}

/// Oscillator 2 while oscillator 1 starts its wave again. That cuts a step into the wave at a
/// moment that the phase alone does not tell, so here every edge is placed by its time. For that
/// this oscillator runs two samples late.
pub struct Synced {
    pub shape: usize,
    pub width: f64,
    pub pace: Pace,
}

impl Synced {
    /// The wave without the correction of its edges
    fn naive(&self, p: f64) -> f64 {
        match self.shape {
            0 => p + p - 1.0,
            1 => (if p < self.width { 2.0 } else { 0.0 }) - self.width - self.width,
            _ => 1.0 - 4.0 * (p - 0.5).abs(),
        }
    }

    /// Place the edges that the wave has between two phases.
    fn cross(&self, q: &mut Pending, from: f64, to: f64, x: f64) {
        let Pace { d, inv } = self.pace;
        if self.shape == 0 {
            if to >= 1.0 {
                place_step(q, x + (to - 1.0) * inv, -2.0);
            }
            return;
        }
        let middle = if self.shape == 1 { self.width } else { 0.5 };
        let mut passed = -1.0;
        if from < middle && to >= middle {
            passed = to - middle;
        } else if from < 1.0 + middle && to >= 1.0 + middle {
            passed = to - 1.0 - middle;
        }
        if self.shape == 1 {
            if passed >= 0.0 {
                place_step(q, x + passed * inv, -2.0);
            }
            if to >= 1.0 {
                place_step(q, x + (to - 1.0) * inv, 2.0);
            }
        } else {
            if passed >= 0.0 {
                place_corner(q, x + passed * inv, -8.0 * d);
            }
            if to >= 1.0 {
                place_corner(q, x + (to - 1.0) * inv, 8.0 * d);
            }
        }
    }

    /// One sample, with the phase and the pace of oscillator 1
    pub fn next(&self, q: &mut Pending, mut p: f64, master: f64, lead: Pace) -> (f64, f64) {
        let Pace { d, .. } = self.pace;
        let wrap = |to: f64| if to < 1.0 { to } else { to - 1.0 };
        if master < lead.d {
            let since = master * lead.inv;
            let to = p + (1.0 - since) * d;
            self.cross(q, p, to, since);
            let was = wrap(to);
            place_step(q, since, self.naive(0.0) - self.naive(was));
            // The triangle starts upwards again. Coming down, that is a corner as well.
            if self.shape == 2 && was >= 0.5 {
                place_corner(q, since, 8.0 * d);
            }
            p = since * d;
            self.cross(q, 0.0, p, 0.0);
        } else {
            let to = p + d;
            self.cross(q, p, to, 0.0);
            p = wrap(to);
        }
        let out = q[0];
        q[0] = q[1];
        q[1] = q[2] + self.naive(p);
        q[2] = q[3];
        q[3] = 0.0;
        (out, p)
    }
}
