//! A plate reverb after Dattorro: four all-pass diffusers into a tank of two halves that feed
//! each other. Each half is a swept all-pass, a delay, a low-pass, another all-pass and another
//! delay. The two sides of the output are sums of taps along the tank.

use aeon_dsp::echo::Line;
use aeon_dsp::math::{exp, js_round, sin};
use std::f64::consts::PI;

/// The sample rate that the lengths of the plate are given for
const PLATE_RATE: f64 = 29_761.0;
/// Seconds around the tank, which the level passes four times the decay gain in
pub const LOOP_SECONDS: f64 = 0.725;
const EXCURSION: f64 = 12.0;
const WET: f64 = 0.6;
const PRE_DELAY_SECONDS: f64 = 0.012;
const TAPS: [f64; 14] = [
    266.0, 2974.0, 1913.0, 1996.0, 1990.0, 187.0, 1066.0, 353.0, 3627.0, 1228.0, 2673.0, 2111.0,
    335.0, 121.0,
];

/// A ring whose size is a power of two. All of them are written at the same clock, so a sample
/// that is `n` samples old sits `n` places behind the clock.
struct Ring {
    line: Line,
    length: usize,
}

impl Ring {
    fn new(length: usize, spare: usize) -> Self {
        Self {
            line: Line::new((length + spare + 1) as f64),
            length,
        }
    }
    #[inline]
    fn tap(&self, clock: usize, age: usize) -> f64 {
        self.line.0[clock.wrapping_sub(age) & (self.line.0.len() - 1)]
    }
    /// The sample that comes out of the line
    #[inline]
    fn end(&self, clock: usize) -> f64 {
        self.tap(clock, self.length)
    }
    #[inline]
    fn put(&mut self, clock: usize, x: f64) {
        let mask = self.line.0.len() - 1;
        self.line.0[clock & mask] = x;
    }
    #[inline]
    fn diffuse(&mut self, clock: usize, x: f64, amount: f64) -> f64 {
        let d = self.end(clock);
        let v = x - amount * d;
        self.put(clock, v);
        d + amount * v
    }
}

/// One half of the tank
struct Half {
    swept: Ring,
    delay: Ring,
    allpass: Ring,
    last: Ring,
    damp: f64,
    phase: f64,
    sweep: f64,
    slope: f64,
}

/// What both halves share in a block
struct Tank {
    decay: f64,
    diffusion: f64,
    damping: f64,
}

impl Half {
    fn rest(&mut self, phase: f64) {
        for ring in [
            &mut self.swept,
            &mut self.delay,
            &mut self.allpass,
            &mut self.last,
        ] {
            ring.line.0.fill(0.0);
        }
        self.damp = 0.0;
        self.phase = phase;
        self.sweep = 0.0;
    }

    fn aim(&mut self, frames: f64, hz: f64, rate: f64, excursion: f64) {
        self.phase += (frames * hz) / rate;
        self.phase -= self.phase.floor();
        self.slope = (excursion * sin(2.0 * PI * self.phase) - self.sweep) / frames;
    }

    /// One sample, with what comes from the diffusers and from the end of the other half
    #[inline]
    fn next(&mut self, w: usize, x: f64, other: f64, tank: &Tank) {
        let Tank {
            decay,
            diffusion,
            damping,
        } = *tank;
        self.sweep += self.slope;
        let at = w as f64 - self.swept.length as f64 - self.sweep;
        let d = self.swept.line.read(at);
        let v = x + decay * other + 0.7 * d;
        self.swept.put(w, v);
        self.damp += damping * (self.delay.end(w) - self.damp);
        self.delay.put(w, d - 0.7 * v);
        let d = self.allpass.end(w);
        let v = decay * self.damp - diffusion * d;
        self.allpass.put(w, v);
        self.last.put(w, d + diffusion * v);
    }
}

pub struct Reverb {
    rate: f64,
    pre: Ring,
    diffusers: [Ring; 4],
    a: Half,
    c: Half,
    taps: [usize; 14],
    clock: usize,
    low: f64,
    band: f64,
    low_cut: f64,
    bandwidth: f64,
    damping: f64,
    /// Depth of the sweep in samples
    excursion: f64,
}

/// Where in its cycle the sweep of the second half starts
const QUARTER: f64 = 0.25;

impl Reverb {
    pub fn new(rate: f64) -> Self {
        let scale = rate / PLATE_RATE;
        let samples = |count: f64| js_round(count * scale).max(1.0) as usize;
        let spare = (EXCURSION * scale).ceil() as usize + 3;
        let ring = |count: f64| Ring::new(samples(count), 0);
        let half = |swept: f64, delay: f64, allpass: f64, last: f64, phase: f64| Half {
            swept: Ring::new(samples(swept), spare),
            delay: ring(delay),
            allpass: ring(allpass),
            last: ring(last),
            damp: 0.0,
            phase,
            sweep: 0.0,
            slope: 0.0,
        };
        let low_pass = |hz: f64| 1.0 - exp((-2.0 * PI * hz) / rate);
        Self {
            rate,
            pre: Ring::new(js_round(PRE_DELAY_SECONDS * rate).max(1.0) as usize, 0),
            diffusers: [142.0, 107.0, 379.0, 277.0].map(ring),
            a: half(672.0, 4453.0, 1800.0, 3720.0, 0.0),
            c: half(908.0, 4217.0, 2656.0, 3163.0, QUARTER),
            taps: TAPS.map(samples),
            clock: 0,
            low: 0.0,
            band: 0.0,
            low_cut: low_pass(120.0),
            bandwidth: low_pass(9000.0),
            damping: low_pass(4800.0),
            excursion: EXCURSION * scale,
        }
    }

    pub fn reset(&mut self) {
        self.pre.line.0.fill(0.0);
        for ring in &mut self.diffusers {
            ring.line.0.fill(0.0);
        }
        self.a.rest(0.0);
        self.c.rest(QUARTER);
        self.low = 0.0;
        self.band = 0.0;
        self.clock = 0;
    }

    /// Add the reverb of both sides to them. The level passes `decay` at four places around the
    /// tank.
    pub fn process(&mut self, l: &mut [f64], r: &mut [f64], mix: f64, decay: f64) {
        let frames = l.len() as f64;
        let wet = WET * mix;
        self.a.aim(frames, 0.5, self.rate, self.excursion);
        self.c.aim(frames, 0.31, self.rate, self.excursion);
        let tank = Tank {
            decay,
            diffusion: (decay + 0.15).clamp(0.25, 0.5),
            damping: self.damping,
        };
        let taps = self.taps;
        let mut w = self.clock;
        for (l, r) in l.iter_mut().zip(r) {
            // Input: without the bass, late by the pre-delay, without the top, then diffused
            let dry = 0.5 * (*l + *r);
            self.low += self.low_cut * (dry - self.low);
            self.pre.put(w, dry - self.low);
            self.band += self.bandwidth * (self.pre.end(w) - self.band);
            let [in1, in2, in3, in4] = &mut self.diffusers;
            let x = in1.diffuse(w, self.band, 0.75);
            let x = in2.diffuse(w, x, 0.75);
            let x = in3.diffuse(w, x, 0.625);
            let x = in4.diffuse(w, x, 0.625);

            // The output is read before the tank moves on.
            let Self { a, c, .. } = self;
            let out_left = c.delay.tap(w, taps[0]) + c.delay.tap(w, taps[1])
                - c.allpass.tap(w, taps[2])
                + c.last.tap(w, taps[3])
                - a.delay.tap(w, taps[4])
                - a.allpass.tap(w, taps[5])
                - a.last.tap(w, taps[6]);
            let out_right = a.delay.tap(w, taps[7]) + a.delay.tap(w, taps[8])
                - a.allpass.tap(w, taps[9])
                + a.last.tap(w, taps[10])
                - c.delay.tap(w, taps[11])
                - c.allpass.tap(w, taps[12])
                - c.last.tap(w, taps[13]);
            let end_left = a.last.end(w);
            let end_right = c.last.end(w);
            a.next(w, x, end_right, &tank);
            c.next(w, x, end_left, &tank);

            *l += wet * out_left;
            *r += wet * out_right;
            w = (w + 1) & 0xf_ffff;
        }
        self.clock = w;
    }
}
