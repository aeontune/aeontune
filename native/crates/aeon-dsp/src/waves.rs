//! Band-limited waves. A step in a waveform is replaced with the integral of a cubic B-spline,
//! which spreads it over four samples. `after` and `before` are the difference between that and
//! the ideal step, by the distance from the step in samples.

#[inline]
pub fn after(x: f64) -> f64 {
    if x < 1.0 {
        return x * (2.0 / 3.0 + x * x * (x / 8.0 - 1.0 / 3.0)) - 0.5;
    }
    let u = 2.0 - x;
    let s = u * u;
    (-s * s) / 24.0
}
#[inline]
pub fn before(x: f64) -> f64 {
    if x >= -1.0 {
        return 0.5 + x * (2.0 / 3.0 - x * x * (1.0 / 3.0 + x / 8.0));
    }
    let u = x + 2.0;
    let s = u * u;
    (s * s) / 24.0
}
/// A corner, where the slope changes by one a sample
#[inline]
pub fn corner(x: f64) -> f64 {
    let a = x.abs();
    if a >= 1.0 {
        let u = 2.0 - a;
        let s = u * u;
        return (s * s * u) / 120.0;
    }
    a * a * (1.0 / 3.0 + a * a * (a / 40.0 - 1.0 / 12.0)) - a / 2.0 + 7.0 / 30.0
}

/// The step of a phase in a sample, and one over it
#[derive(Clone, Copy)]
pub struct Pace {
    pub d: f64,
    pub inv: f64,
}

impl Pace {
    pub fn new(d: f64) -> Self {
        Self { d, inv: 1.0 / d }
    }
    #[inline]
    pub fn advance(self, p: &mut f64) -> f64 {
        *p += self.d;
        if *p >= 1.0 {
            *p -= 1.0;
        }
        *p
    }
    /// Correction of a unit step where the phase wraps
    #[inline]
    pub fn step(self, p: f64) -> f64 {
        let Self { d, inv } = self;
        if p < d + d {
            after(p * inv)
        } else if p > 1.0 - d - d {
            before((p - 1.0) * inv)
        } else {
            0.0
        }
    }
    #[inline]
    pub fn bend(self, p: f64) -> f64 {
        let Self { d, inv } = self;
        if p < d + d {
            corner(p * inv)
        } else if p > 1.0 - d - d {
            corner((p - 1.0) * inv)
        } else {
            0.0
        }
    }
    #[inline]
    pub fn saw(self, p: f64) -> f64 {
        p + p - 1.0 - 2.0 * self.step(p)
    }
    #[inline]
    pub fn pulse(self, p: f64, width: f64) -> f64 {
        let mut q = p - width;
        if q < 0.0 {
            q += 1.0;
        }
        // Without the mean, so that a narrow pulse carries no offset into the filter.
        (if p < width { 2.0 } else { 0.0 }) - width - width + 2.0 * (self.step(p) - self.step(q))
    }
    #[inline]
    pub fn triangle(self, p: f64) -> f64 {
        let q = if p < 0.5 { p + 0.5 } else { p - 0.5 };
        1.0 - 4.0 * (p - 0.5).abs() + 8.0 * self.d * (self.bend(p) - self.bend(q))
    }
}
