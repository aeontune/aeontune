//! Arithmetic that gives the same bits on every platform. The functions of the standard library
//! call those of the system, which differ, so the instruments take these in their place.

pub use libm::{atan2, cos, exp, log, log2, log10, pow, sin, tan, tanh};

/// `Math.round` of JavaScript: halves go up, also below zero, where `f64::round` goes down.
#[inline]
pub fn js_round(x: f64) -> f64 {
    let low = x.floor();
    if x - low >= 0.5 { low + 1.0 } else { low }
}

#[inline]
pub fn clamp01(x: f64) -> f64 {
    x.clamp(0.0, 1.0)
}

/// Move towards a value by a step at most.
#[inline]
pub fn approach(from: f64, to: f64, step: f64) -> f64 {
    if to > from {
        to.min(from + step)
    } else {
        to.max(from - step)
    }
}

/// The next number of a seeded sequence of noise
#[inline]
pub fn xorshift(mut x: i32) -> i32 {
    x ^= x << 13;
    x ^= ((x as u32) >> 17) as i32;
    x ^ (x << 5)
}

/// Values this small would slow the arithmetic down long before they could be heard.
#[inline]
pub fn flush(x: f64) -> f64 {
    if x.abs() < 1e-30 { 0.0 } else { x }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rounds_as_javascript_does() {
        for (x, rounded) in [
            (2.5, 3.0),
            (-2.5, -2.0),
            (-2.51, -3.0),
            (0.499_999_999_999_999_94, 0.0),
            (-0.5, 0.0),
            (7.0, 7.0),
        ] {
            assert_eq!(js_round(x), rounded, "{x}");
        }
    }
}
