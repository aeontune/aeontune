use crate::biquad::Biquad;
use crate::effects::{Flanger, FlangerSettings, Wah, WahSettings};
use crate::string::{GuitarString, Pluck};
use aeon_dsp::half_band::HalfBand;
use aeon_dsp::math::{cos, exp, js_round, pow, sin, tanh, xorshift};
use std::f64::consts::TAU;

pub const CHUNK: usize = 32;
/// Strings of a take: six that sound, and as many that fade while their notes give way
const STRINGS: usize = 12;
/// The string that a scrape runs along: the low E
const SCRAPE_HZ: f64 = 82.41;
/// Grains a second at the slow and at the fast end of a scrape
const SCRAPE_SLOW: f64 = 160.0;
const SCRAPE_FAST: f64 = 1500.0;
/// Seconds in which the note before gives way to a new one
const CHOKE_SECONDS: f64 = 0.003;
/// Seconds in which the level of a new note takes over
const LEVEL_SECONDS: f64 = 0.0015;
/// Level of a string before the drive
pub const STRING_LEVEL: f64 = 0.25;
/// Where the pickup sits on the string, as a share of its length, for each take
const PICKUP: [f64; 2] = [0.11, 0.137];
const PICKUP_HZ: [f64; 2] = [4400.0, 4000.0];
const TAIL_SECONDS: f64 = 0.06;
/// Places of an effect in the chain
const BEFORE_DRIVE: usize = 1;
const AFTER_DRIVE: usize = 2;

/// What a take is told for a block
#[derive(Default)]
pub struct Settings {
    pub tight_hz: f64,
    pub low_cut_hz: f64,
    pub voice_hz: f64,
    pub presence: f64,
    pub tone_hz: f64,
    pub cabinet_hz: f64,
    /// Gains of the two stages of the drive
    pub first: f64,
    pub second: f64,
    /// 0 for off, 1 for before the drive and 2 for after it
    pub flanger_place: usize,
    pub flanger: FlangerSettings,
    pub wah_place: usize,
    pub wah: WahSettings,
}

/// The pick on its way along a string
struct Scrape {
    string: usize,
    /// Samples it has left and has run for
    left: f64,
    age: f64,
    /// Grains a sample, and what that is multiplied with in a sample
    rate: f64,
    step: f64,
    phase: f64,
    gain: f64,
    seed: i32,
}

/// The drive at four times the sample rate: a soft stage that leans to one side, then a hard
/// one, with a high-pass and a low-pass between them. Every string goes through it together,
/// which is what makes a chord growl.
struct Drive {
    outer: HalfBand<8>,
    inner: HalfBand<4>,
    blocked: f64,
    blocked_in: f64,
    rounded: f64,
    block_slew: f64,
    round_slew: f64,
}

impl Drive {
    fn new(rate: f64) -> Self {
        Self {
            outer: HalfBand::new(5.65),
            inner: HalfBand::new(5.4),
            blocked: 0.0,
            blocked_in: 0.0,
            rounded: 0.0,
            block_slew: exp((-TAU * 30.0) / (4.0 * rate)),
            round_slew: 1.0 - exp((-TAU * 9000.0) / (4.0 * rate)),
        }
    }

    fn reset(&mut self) {
        self.outer.reset();
        self.inner.reset();
        self.blocked = 0.0;
        self.blocked_in = 0.0;
        self.rounded = 0.0;
    }

    #[inline]
    fn bend(&mut self, x: f64, first: f64, second: f64) -> f64 {
        let soft = tanh(first * x + 0.2) - 0.197375;
        self.blocked = self.block_slew * (self.blocked + soft - self.blocked_in);
        self.blocked_in = soft;
        self.rounded += self.round_slew * (self.blocked - self.rounded);
        let hard = second * self.rounded;
        let square = hard * hard;
        hard / (1.0 + square * square).sqrt().sqrt()
    }

    #[inline]
    fn next(&mut self, x: f64, first: f64, second: f64) -> f64 {
        let (even, odd) = self.outer.up(x);
        let mut half = |x: f64| {
            let (even, odd) = self.inner.up(x);
            let even = self.bend(even, first, second);
            let odd = self.bend(odd, first, second);
            self.inner.down(even, odd)
        };
        let even = half(even);
        let odd = half(odd);
        self.outer.down(even, odd)
    }
}

/// One guitarist: the strings, the pick, the amplifier and the cabinet
pub struct Take {
    rate: f64,
    index: usize,
    strings: [GuitarString; STRINGS],
    tight: Biquad,
    pickup: Biquad,
    low_cut: [Biquad; 2],
    peak: Biquad,
    cabinet: [Biquad; 2],
    drive: Drive,
    flanger: Flanger,
    wah: Wah,
    /// The burst of noise that the pick makes, and where the sounding one is in it
    click: Box<[f64]>,
    click_at: usize,
    click_gain: f64,
    scrape: Option<Scrape>,
    scrape_low: f64,
    scrape_edge: f64,
    /// Level of the note behind the drive, and where it is going
    level: f64,
    level_aim: f64,
    level_slew: f64,
    /// The gentle low-pass of the Tone control
    tilt: f64,
    tilt_slew: f64,
    /// How hard the strings are played, for the wah
    follow: f64,
    follow_up: f64,
    follow_down: f64,
    /// Where the effects were in the block before
    flanger_place: usize,
    wah_place: usize,
    quiet: f64,
    pub resting: bool,
}

impl Take {
    pub fn new(rate: f64, index: usize) -> Self {
        let slew = |seconds: f64| 1.0 - exp(-1.0 / (seconds * rate));
        let mut pickup = Biquad::default();
        pickup.low_pass(PICKUP_HZ[index], 1.3, rate);
        let click = vec![0.0; js_round(0.02 * rate) as usize].into_boxed_slice();
        // The second take swings a quarter of a turn behind, so the two sides move apart.
        let phase = index as f64 * 0.25;
        Self {
            rate,
            index,
            strings: std::array::from_fn(|_| GuitarString::new(rate)),
            tight: Biquad::default(),
            pickup,
            low_cut: Default::default(),
            peak: Biquad::default(),
            cabinet: Default::default(),
            drive: Drive::new(rate),
            flanger: Flanger::new(rate, phase),
            wah: Wah::new(rate, phase),
            click_at: click.len(),
            click,
            click_gain: 0.0,
            scrape: None,
            scrape_low: 0.0,
            scrape_edge: js_round(0.012 * rate),
            level: 0.0,
            level_aim: 0.0,
            level_slew: slew(LEVEL_SECONDS),
            tilt: 0.0,
            tilt_slew: 1.0,
            follow: 0.0,
            follow_up: slew(0.004),
            follow_down: slew(0.12),
            flanger_place: 0,
            wah_place: 0,
            quiet: 0.0,
            resting: true,
        }
    }

    /// The burst of the pick: seeded noise through a band-pass that dies in a few milliseconds
    pub fn shape_click(&mut self, centre_hz: f64) {
        let rate = self.rate;
        let mut seed = [0x6d2b_79f5_u32, 0x9e37_79b9][self.index] as i32;
        let w = (TAU * centre_hz.min(0.4 * rate)) / rate;
        let alpha = sin(w) / (2.0 * 0.8);
        let a0 = 1.0 + alpha;
        let b0 = alpha / a0;
        let a1 = (-2.0 * cos(w)) / a0;
        let a2 = (1.0 - alpha) / a0;
        let (mut z1, mut z2) = (0.0, 0.0);
        let mut peak: f64 = 0.0;
        for (i, click) in self.click.iter_mut().enumerate() {
            seed = xorshift(seed);
            let noise = f64::from(seed as u32) / 2_147_483_648.0 - 1.0;
            let y = b0 * noise + z1;
            z1 = z2 - a1 * y;
            z2 = -b0 * noise - a2 * y;
            let t = i as f64 / rate;
            // A fast rise and a fall with a time constant of 2.5 ms
            *click = y * exp(-t / 0.0025) * (1.0 - exp(-t / 0.0002));
            peak = peak.max(click.abs());
        }
        for click in &mut self.click {
            *click /= peak;
        }
    }

    fn free(&self) -> Option<usize> {
        self.strings.iter().position(|string| !string.active)
    }

    fn wake(&mut self) {
        self.resting = false;
        self.quiet = 0.0;
    }

    /// Pick one string for a note. Nothing happens if every string is taken.
    pub fn strike(&mut self, pluck: Pluck) {
        if let Some(free) = self.free() {
            self.strings[free].strike(pluck, PICKUP[self.index]);
        }
        self.wake();
    }

    /// The noise of the pick, and the level of the note behind the drive
    pub fn pick(&mut self, click: f64, level: f64) {
        self.level_aim = level;
        self.click_at = 0;
        self.click_gain = click;
    }

    /// Whether a string still plays the note
    pub fn has(&self, tag: u64) -> bool {
        self.strings.iter().any(|string| string.plays(tag))
    }

    fn strings_of(&mut self, tag: u64) -> impl Iterator<Item = &mut GuitarString> {
        self.strings
            .iter_mut()
            .filter(move |string| string.plays(tag))
    }

    /// The strings of a note fall by so many decibels a second from now on.
    pub fn decay(&mut self, tag: u64, decibels: f64) {
        for string in self.strings_of(tag) {
            string.set_decay(decibels);
        }
    }

    /// The strings of a note slide to another pitch.
    pub fn glide(&mut self, tag: u64, ratio: f64, slew: f64) {
        for string in self.strings_of(tag) {
            string.slide(ratio, slew);
        }
    }

    /// The strings of a note give way. Without a note, every string does.
    pub fn choke(&mut self, tag: Option<u64>) {
        let samples = js_round(CHOKE_SECONDS * self.rate).max(1.0);
        for index in 0..STRINGS {
            let string = &mut self.strings[index];
            if !string.active || string.fading || tag.is_some_and(|tag| tag != string.tag) {
                continue;
            }
            string.choke(samples);
            if self.scrape.as_ref().map(|scrape| scrape.string) == Some(index) {
                self.end_scrape();
            }
        }
    }

    /// Run the pick along a string for so many samples. The windings of the string strike the
    /// edge of the pick one after the other, faster or slower as the pick moves.
    pub fn scrape(&mut self, tag: u64, samples: f64, rising: bool, gain: f64, level: f64) {
        let second = self.index == 1;
        let Some(free) = self.free() else { return };
        // The string is held loosely, so it rings for a moment and adds its own tone.
        let pluck = Pluck {
            tag,
            hz: SCRAPE_HZ * if second { 1.004 } else { 1.0 },
            amp: 0.0,
            decay: 180.0,
            treble: 250.0,
            slew: 0.5,
            position: 0.1,
            wait: 0,
        };
        self.strings[free].strike(pluck, PICKUP[self.index]);
        let (from, to) = if rising {
            (SCRAPE_SLOW, SCRAPE_FAST)
        } else {
            (SCRAPE_FAST, SCRAPE_SLOW)
        };
        self.scrape = Some(Scrape {
            string: free,
            left: samples,
            age: 0.0,
            rate: from / self.rate,
            step: pow(to / from, 1.0 / samples),
            phase: 1.0,
            gain,
            seed: if second { 0x51ed_270b } else { 0x2545_f491 },
        });
        self.level_aim = level;
        self.wake();
    }

    /// Lift the pick: the scrape fades in a few milliseconds.
    pub fn end_scrape(&mut self) {
        if let Some(scrape) = &mut self.scrape {
            scrape.left = scrape.left.min(self.scrape_edge);
            self.strings[scrape.string].set_decay(700.0);
        }
    }

    pub fn tune(&mut self, settings: &Settings) {
        let rate = self.rate;
        // The second take plays through a cabinet that is a little different.
        let shift = if self.index == 1 { 1.07 } else { 1.0 };
        self.tight.high_pass(settings.tight_hz, 0.707, rate);
        for (filter, q) in self.low_cut.iter_mut().zip([0.541, 1.307]) {
            filter.high_pass(settings.low_cut_hz, q, rate);
        }
        self.peak
            .peaking(settings.voice_hz * shift, 0.9, settings.presence, rate);
        for (filter, q) in self.cabinet.iter_mut().zip([0.541, 1.307]) {
            filter.low_pass(settings.cabinet_hz / shift, q, rate);
        }
        self.tilt_slew = 1.0 - exp((-TAU * settings.tone_hz.min(0.45 * rate)) / rate);
    }

    pub fn reset(&mut self) {
        for filter in [&mut self.tight, &mut self.pickup, &mut self.peak]
            .into_iter()
            .chain(&mut self.low_cut)
            .chain(&mut self.cabinet)
        {
            filter.reset();
        }
        for string in &mut self.strings {
            string.stop();
        }
        self.drive.reset();
        self.flanger.reset();
        self.wah.reset();
        self.tilt = 0.0;
        self.follow = 0.0;
        self.level = 0.0;
        self.level_aim = 0.0;
        self.click_at = self.click.len();
        self.scrape = None;
        self.resting = true;
        self.quiet = 0.0;
    }

    /// The grains of a scrape for a block: one pulse for each winding, of uneven height
    fn scratch(&mut self, grains: &mut [f64]) {
        let Some(scrape) = &mut self.scrape else {
            return;
        };
        let edge = self.scrape_edge;
        for out in grains {
            let mut grain = 0.0;
            if scrape.left > 0.0 {
                scrape.phase += scrape.rate;
                scrape.rate *= scrape.step;
                if scrape.phase >= 1.0 {
                    scrape.phase -= 1.0;
                    scrape.seed = xorshift(scrape.seed);
                    let edge = (scrape.age / edge).min(scrape.left / edge).min(1.0);
                    let height = (0.6 * f64::from(scrape.seed as u32)) / 4_294_967_295.0;
                    grain = scrape.gain * edge * (0.4 + height);
                }
                scrape.left -= 1.0;
                scrape.age += 1.0;
            }
            self.scrape_low += 0.5 * (grain - self.scrape_low);
            *out = self.scrape_low;
        }
        if scrape.left <= 0.0 && self.scrape_low.abs() < 1e-9 {
            self.scrape = None;
        }
    }

    /// Render the take into `out`.
    pub fn run(&mut self, out: &mut [f64], settings: &Settings) {
        let length = out.len();
        let mut mix = [0.0; CHUNK];
        let mut grains = [0.0; CHUNK];
        let (mix, grains) = (&mut mix[..length], &mut grains[..length]);
        let scraped = self.scrape.as_ref().map(|scrape| scrape.string);
        if scraped.is_some() {
            self.scratch(grains);
            // The grains go to the amplifier as they are, and they also set the string moving.
            for (mix, grain) in mix.iter_mut().zip(&*grains) {
                *mix += 0.6 * grain;
            }
        }
        for (index, string) in self.strings.iter_mut().enumerate() {
            if string.active {
                string.run(mix, (scraped == Some(index)).then_some(&*grains));
            }
        }
        for (mix, click) in mix.iter_mut().zip(&self.click[self.click_at..]) {
            *mix += self.click_gain * click;
        }
        self.click_at = (self.click_at + length).min(self.click.len());
        // How hard the strings are played moves the wah. It is read before any effect.
        for mix in &*mix {
            let size = mix.abs();
            let slew = if size > self.follow {
                self.follow_up
            } else {
                self.follow_down
            };
            self.follow += slew * (size - self.follow);
        }
        if settings.flanger_place != self.flanger_place {
            self.flanger.reset();
        }
        if settings.wah_place != self.wah_place {
            self.wah.reset();
        }
        self.flanger_place = settings.flanger_place;
        self.wah_place = settings.wah_place;
        let pedal = settings.wah.pedal
            + settings.wah.envelope * (self.follow / (1.6 * STRING_LEVEL)).min(1.0);
        if self.wah_place == BEFORE_DRIVE {
            self.wah.process(mix, pedal, &settings.wah);
        }
        if self.flanger_place == BEFORE_DRIVE {
            self.flanger.process(mix, &settings.flanger);
        }
        for (out, &mut x) in out.iter_mut().zip(mix) {
            // Less bass into the drive keeps the low strings from turning to mud.
            let x = self.pickup.next(self.tight.next(x));
            let y = self.drive.next(x, settings.first, settings.second);
            self.level += self.level_slew * (self.level_aim - self.level);
            let [low1, low2] = &mut self.low_cut;
            let y = self.peak.next(low2.next(low1.next(y * self.level)));
            self.tilt += self.tilt_slew * (y - self.tilt);
            let [high1, high2] = &mut self.cabinet;
            *out = high2.next(high1.next(self.tilt));
        }
        if self.wah_place == AFTER_DRIVE {
            self.wah.process(out, pedal, &settings.wah);
        }
        if self.flanger_place == AFTER_DRIVE {
            self.flanger.process(out, &settings.flanger);
        }
        let peak = out.iter().fold(0.0_f64, |peak, x| peak.max(x.abs()));
        // The take rests once its strings have stopped and the cabinet and the effects have rung
        // out.
        let sounds = self.strings.iter().any(|string| string.active)
            || self.scrape.is_some()
            || self.click_at < self.click.len()
            || peak > 1e-6;
        if sounds {
            self.quiet = 0.0;
        } else {
            self.quiet += length as f64;
        }
        if self.quiet > TAIL_SECONDS * self.rate {
            self.reset();
        }
    }
}
