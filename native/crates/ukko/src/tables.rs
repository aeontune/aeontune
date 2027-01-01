//! The wavetables of Ukko, computed from formulas as in `tables.ts`. Every table is a row of
//! single-cycle frames that the Position control morphs through. Each frame is stored once per
//! octave with fewer harmonics, so that a high note reads a version that does not fold back.

use aeon_dsp::math::{cos, js_round, log2, pow, sin};
use std::f64::consts::PI;
use std::sync::OnceLock;

/// Mip levels of a frame. Level 0 has 512 harmonics and each next one half of that.
pub const LEVELS: usize = 10;
const BASE_HARMONICS: usize = 512;
/// Samples of one cycle on each level
pub const SIZES: [usize; LEVELS] = [2048, 2048, 2048, 2048, 1024, 512, 512, 512, 512, 512];
/// Samples are stored in 16 bits. This is full scale.
pub const TABLE_SCALE: f64 = 32_767.0;
/// The highest harmonic of a level may reach this part of the sample rate.
const HARMONIC_LIMIT: f64 = 0.66;
const TAU: f64 = 2.0 * PI;

pub struct Wavetable {
    pub frames: usize,
    /// Level after level. A level holds the frames and a copy of the last one, and a frame its
    /// cycle and a copy of the first sample, so that interpolation never needs to wrap.
    pub data: Vec<i16>,
    /// Where each level starts in the data
    pub offsets: [usize; LEVELS],
}

/// The level whose harmonics stay under the limit for a phase step in cycles per sample
pub fn level_for(step: f64) -> usize {
    let level = log2((step * BASE_HARMONICS as f64) / HARMONIC_LIMIT).ceil();
    // A step of zero gives minus infinity, which the cast turns into the lowest number.
    (level as i32).clamp(0, LEVELS as i32 - 1) as usize
}

/// Cosine and sine amplitudes of the harmonics 1 to 512. Index 0 stays empty: no DC.
struct Spectrum {
    cos: [f64; BASE_HARMONICS + 1],
    sin: [f64; BASE_HARMONICS + 1],
}

/// In-place radix-2 transform with the kernel e^(-j 2 pi k n / N)
struct Fft {
    cos: Vec<f64>,
    sin: Vec<f64>,
    swap: Vec<usize>,
}

impl Fft {
    fn new(size: usize) -> Self {
        let bits = size.trailing_zeros();
        let turn = |i: usize| (2.0 * PI * i as f64) / size as f64;
        Self {
            cos: (0..size / 2).map(|i| cos(turn(i))).collect(),
            sin: (0..size / 2).map(|i| -sin(turn(i))).collect(),
            swap: (0..size)
                .map(|i| i.reverse_bits() >> (usize::BITS - bits))
                .collect(),
        }
    }

    fn run(&self, re: &mut [f64], im: &mut [f64]) {
        let size = re.len();
        for (i, &j) in self.swap.iter().enumerate() {
            if j > i {
                re.swap(i, j);
                im.swap(i, j);
            }
        }
        let mut half = 1;
        while half < size {
            let stride = size / (2 * half);
            for start in (0..size).step_by(2 * half) {
                for k in 0..half {
                    let wr = self.cos[k * stride];
                    let wi = self.sin[k * stride];
                    let a = start + k;
                    let b = a + half;
                    let tr = re[b] * wr - im[b] * wi;
                    let ti = re[b] * wi + im[b] * wr;
                    re[b] = re[a] - tr;
                    im[b] = im[a] - ti;
                    re[a] += tr;
                    im[a] += ti;
                }
            }
            half *= 2;
        }
    }
}

const ANALYSIS: usize = 2048;

/// Builds the tables with plans for the three sizes of a cycle
struct Builder {
    plans: [Fft; 3],
    spectrum: Spectrum,
}

impl Builder {
    fn plan(&self, size: usize) -> &Fft {
        match size {
            2048 => &self.plans[0],
            1024 => &self.plans[1],
            _ => &self.plans[2],
        }
    }

    /// The spectrum of one cycle of a waveform given over the phase from 0 to 1
    fn analyse(&mut self, wave: impl Fn(f64) -> f64) {
        let mut re: Vec<f64> = (0..ANALYSIS)
            .map(|n| wave(n as f64 / ANALYSIS as f64))
            .collect();
        let mut im = vec![0.0; ANALYSIS];
        self.plan(ANALYSIS).run(&mut re, &mut im);
        for h in 1..=BASE_HARMONICS {
            self.spectrum.cos[h] = (2.0 * re[h]) / ANALYSIS as f64;
            self.spectrum.sin[h] = (-2.0 * im[h]) / ANALYSIS as f64;
        }
    }

    /// One cycle of `size` samples from the first `harmonics` harmonics
    fn synthesise(&self, harmonics: usize, size: usize) -> Vec<f64> {
        let mut re = vec![0.0; size];
        let mut im = vec![0.0; size];
        let Spectrum { cos, sin } = &self.spectrum;
        for h in 1..=harmonics {
            re[h] = cos[h] / 2.0;
            re[size - h] = cos[h] / 2.0;
            im[h] = sin[h] / 2.0;
            im[size - h] = -sin[h] / 2.0;
        }
        self.plan(size).run(&mut re, &mut im);
        re
    }

    /// Fill the spectrum of the frame of a table at `t`, from 0 for the first to 1 for the last.
    fn frame(&mut self, recipe: Recipe, t: f64) {
        match recipe {
            Recipe::Basic => self.basic(t),
            Recipe::Harmonic => self.harmonic(t),
            Recipe::Vowel => self.vowel(t),
            // A pulse that narrows from a square to a width of 4 %
            Recipe::Pwm => {
                let width = 0.5 - 0.46 * t;
                for h in 1..=BASE_HARMONICS {
                    self.spectrum.cos[h] = sin(PI * h as f64 * width) / h as f64;
                    self.spectrum.sin[h] = 0.0;
                }
            }
            // A saw that restarts with the cycle while it runs up to 7.5 times as fast
            Recipe::Sync => {
                let ratio = 1.0 + 6.5 * t;
                self.analyse(|phase| {
                    let x = phase * ratio;
                    2.0 * (x - x.floor()) - 1.0
                });
            }
            // A sine whose phase is modulated by its second and fifth harmonic
            Recipe::Fm => {
                let index = 0.2 + 7.0 * t;
                self.analyse(|phase| {
                    sin(TAU * phase
                        + index * sin(2.0 * TAU * phase)
                        + 0.4 * index * sin(5.0 * TAU * phase))
                });
            }
            Recipe::Metallic => self.metallic(t),
            // A sine that is held over fewer and fewer steps of time and level, from 32 to 3
            Recipe::Digital => {
                let steps = js_round(32.0 * pow(3.0 / 32.0, t));
                let levels = (steps / 4.0).max(1.0);
                self.analyse(|phase| {
                    let held = sin((TAU * ((phase * steps).floor() + 0.5)) / steps);
                    js_round(held * levels) / levels
                });
            }
            // A sine read with a bent phase
            Recipe::Phase => {
                let knee = 0.5 * pow(0.12, t);
                self.analyse(|x| {
                    let bent = if x < knee {
                        x / (2.0 * knee)
                    } else {
                        0.5 + (x - knee) / (2.0 * (1.0 - knee))
                    };
                    -cos(TAU * bent)
                });
            }
            // A sine folded back on itself up to ten times
            Recipe::Fold => {
                let gain = 1.0 + 9.0 * t;
                self.analyse(|x| sin(gain * (PI / 2.0) * sin(TAU * x)));
            }
        }
    }

    /// Sine, triangle, saw and square, all rising through zero at the start of the cycle
    fn basic(&mut self, t: f64) {
        let shape = js_round(t * 3.0) as u32;
        for h in 1..=BASE_HARMONICS {
            let odd = h % 2 == 1;
            let n = h as f64;
            self.spectrum.sin[h] = match shape {
                0 if h == 1 => 1.0,
                1 if odd => (if h % 4 == 1 { 1.0 } else { -1.0 }) / (n * n),
                2 => (if odd { 1.0 } else { -1.0 }) / n,
                3 if odd => 1.0 / n,
                _ => 0.0,
            };
        }
    }

    /// A saw through a resonant low-pass whose corner climbs from the 1st to the 60th harmonic
    fn harmonic(&mut self, t: f64) {
        let corner = 1.5 * pow(40.0, t);
        let damping = 1.0 / 5.0;
        for h in 1..=BASE_HARMONICS {
            let r = h as f64 / corner;
            let re = 1.0 - r * r;
            let im = r * damping;
            let gain = 1.0 / (h as f64 * (re * re + im * im));
            // The saw is a sine series. Multiply -j / h by the response 1 / (re + j im).
            self.spectrum.cos[h] = -im * gain;
            self.spectrum.sin[h] = re * gain;
        }
    }

    /// A saw through three formants that move from A through E, I and O to U
    fn vowel(&mut self, t: f64) {
        let place = t * (VOWELS.len() - 1) as f64;
        let from = (place.floor() as usize).min(VOWELS.len() - 2);
        let mix = place - from as f64;
        let formants: [f64; 3] = std::array::from_fn(|i| {
            let hz = VOWELS[from][i];
            hz * pow(VOWELS[from + 1][i] / hz, mix)
        });
        for h in 1..=BASE_HARMONICS {
            let hz = h as f64 * VOWEL_PITCH;
            // A floor keeps the fundamental of a bass note.
            let mut re = 0.12;
            let mut im = 0.0;
            for i in 0..3 {
                let x = (2.0 * (hz - formants[i])) / FORMANT_WIDTHS[i];
                re += FORMANT_LEVELS[i] / (1.0 + x * x);
                im -= (FORMANT_LEVELS[i] * x) / (1.0 + x * x);
            }
            self.spectrum.cos[h] = im / h as f64;
            self.spectrum.sin[h] = re / h as f64;
        }
    }

    /// Partials of a stiff bar, which lie further apart the higher they are, each moved to the
    /// nearest harmonic. The stiffness grows with each frame.
    fn metallic(&mut self, t: f64) {
        let Spectrum { cos: c, sin: s } = &mut self.spectrum;
        c.fill(0.0);
        s.fill(0.0);
        let stiffness = 0.0005 * pow(80.0, t);
        let mut seed: u32 = 0x2545_f491;
        for k in 1..=14 {
            let k = f64::from(k);
            let h = (js_round(3.0 * k * (1.0 + stiffness * k * k).sqrt()) - 2.0).max(1.0) as usize;
            // A fixed phase for each partial keeps the peaks of the wave low.
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let phase = (TAU * f64::from(seed)) / 4_294_967_296.0;
            if h > BASE_HARMONICS {
                continue;
            }
            c[h] += cos(phase) / pow(k, 0.6);
            s[h] += sin(phase) / pow(k, 0.6);
        }
    }

    fn build(&mut self, recipe: Recipe) -> Wavetable {
        let frames = if matches!(recipe, Recipe::Basic) {
            4
        } else {
            16
        };
        let mut offsets = [0; LEVELS];
        let mut length = 0;
        for (offset, size) in offsets.iter_mut().zip(SIZES) {
            *offset = length;
            length += (frames + 1) * (size + 1);
        }
        let mut data = vec![0; length];
        self.spectrum.cos.fill(0.0);
        self.spectrum.sin.fill(0.0);
        for f in 0..frames {
            self.frame(recipe, f as f64 / (frames - 1) as f64);
            let cycles: [Vec<f64>; LEVELS] =
                std::array::from_fn(|level| self.synthesise(BASE_HARMONICS >> level, SIZES[level]));
            // A level with fewer harmonics can peak higher than the full wave, and all must fit.
            let peak = cycles
                .iter()
                .flatten()
                .fold(0.0, |peak: f64, x| peak.max(x.abs()));
            let power = cycles[0].iter().fold(0.0, |power, x| power + x * x);
            let scale =
                TABLE_SCALE * (1.0 / peak).min(FRAME_RMS / (power / SIZES[0] as f64).sqrt());
            for (level, cycle) in cycles.iter().enumerate() {
                let size = SIZES[level];
                let start = offsets[level] + f * (size + 1);
                for (sample, x) in data[start..].iter_mut().zip(cycle) {
                    *sample = js_round(x * scale) as i16;
                }
                data[start + size] = data[start];
                // The copy of the last frame lets the position rest on it.
                if f == frames - 1 {
                    data.copy_within(start..start + size + 1, start + size + 1);
                }
            }
        }
        Wavetable {
            frames,
            data,
            offsets,
        }
    }
}

// First three formants of the vowels A, E, I, O and U of an adult male voice, in Hz
const VOWELS: [[f64; 3]; 5] = [
    [730.0, 1090.0, 2440.0],
    [530.0, 1840.0, 2480.0],
    [270.0, 2290.0, 3010.0],
    [570.0, 840.0, 2410.0],
    [300.0, 870.0, 2240.0],
];
const FORMANT_LEVELS: [f64; 3] = [1.0, 0.55, 0.3];
const FORMANT_WIDTHS: [f64; 3] = [90.0, 110.0, 160.0];
/// The note at which the formants are at their real place: C2
const VOWEL_PITCH: f64 = 65.41;
/// Every frame has this level, unless its peak would pass 1.
const FRAME_RMS: f64 = 0.5;

#[derive(Clone, Copy)]
enum Recipe {
    Basic,
    Harmonic,
    Vowel,
    Pwm,
    Sync,
    Fm,
    Metallic,
    Digital,
    Phase,
    Fold,
}

/// In the order of the Table switch
const RECIPES: [Recipe; 10] = [
    Recipe::Basic,
    Recipe::Harmonic,
    Recipe::Vowel,
    Recipe::Pwm,
    Recipe::Sync,
    Recipe::Fm,
    Recipe::Metallic,
    Recipe::Digital,
    Recipe::Phase,
    Recipe::Fold,
];

pub const SINE_SIZE: usize = 1024;

pub struct Tables {
    pub waves: [Wavetable; RECIPES.len()],
    /// One cycle of a sine with a copy of the first sample, for the sub oscillator
    pub sine: [f32; SINE_SIZE + 1],
}

/// All tables. They are computed on the first call and shared after that.
pub fn tables() -> &'static Tables {
    static TABLES: OnceLock<Tables> = OnceLock::new();
    TABLES.get_or_init(|| {
        let mut builder = Builder {
            plans: [2048, 1024, 512].map(Fft::new),
            spectrum: Spectrum {
                cos: [0.0; BASE_HARMONICS + 1],
                sin: [0.0; BASE_HARMONICS + 1],
            },
        };
        Tables {
            waves: RECIPES.map(|recipe| builder.build(recipe)),
            sine: std::array::from_fn(|n| sin((TAU * n as f64) / SINE_SIZE as f64) as f32),
        }
    })
}
