use aeon_dsp::math::{atan2, cos, js_round, log10, pow, sin};
use std::f64::consts::TAU;

/// Share of the period by which the low-frequency delay of the stiffness all-pass is longer
const STIFFNESS: f64 = 0.02;

/// Phase delay in samples of the all-pass (a + z⁻¹) / (1 + a z⁻¹) at an angular frequency
fn all_pass_delay(a: f64, w: f64) -> f64 {
    1.0 - (2.0 * atan2(a * sin(w), 1.0 + a * cos(w))) / w
}

/// How a string is picked
#[derive(Clone, Copy)]
pub struct Pluck {
    /// The note that the string plays
    pub tag: u64,
    pub hz: f64,
    /// With no level the string is only set up, for a scrape to play on.
    pub amp: f64,
    /// Decibels a second that the fundamental falls
    pub decay: f64,
    /// Decibels a second that 4 kHz falls on top of that
    pub treble: f64,
    /// Coefficient of the low-pass that rounds the pick
    pub slew: f64,
    /// Where the pick strikes, as a share of the string
    pub position: f64,
    /// Samples until the pick strikes
    pub wait: usize,
}

/// One string: a delay line whose loop loses a little of its treble on every round
pub struct GuitarString {
    rate: f64,
    line: Box<[f64]>,
    /// Cosine of 4 kHz, where the loss of treble is counted
    turn: f64,
    write: usize,
    age: usize,
    /// The samples at which the wave of the pick changes its level, and where it ends
    first: usize,
    second: usize,
    split: f64,
    last: usize,
    excited: usize,
    /// Samples since the level of the string was last judged, and its peak since then
    watched: f64,
    peak: f64,
    pub active: bool,
    pub fading: bool,
    pub tag: u64,
    delay: f64,
    delay_aim: f64,
    /// Share of the way to the aim in a sample, or zero once it is there
    glide: f64,
    stiff: f64,
    damp: f64,
    gain: f64,
    stiff_in: f64,
    stiff_out: f64,
    damp_out: f64,
    pick1: f64,
    pick2: f64,
    pick_slew: f64,
    amp: f64,
    share: f64,
    fade: f64,
    fade_step: f64,
    /// Where the pickup sits, as a share of the string
    pickup: f64,
    period: f64,
    hz: f64,
    decay: f64,
}

impl GuitarString {
    pub fn new(rate: f64) -> Self {
        let mut size = 1024;
        while (size as f64) < rate / 36.0 {
            size *= 2;
        }
        Self {
            rate,
            line: vec![0.0; size].into_boxed_slice(),
            turn: cos((TAU * 4000.0_f64.min(0.4 * rate)) / rate),
            write: 0,
            age: 0,
            first: 0,
            second: 0,
            split: 0.0,
            last: 0,
            excited: 0,
            watched: 0.0,
            peak: 0.0,
            active: false,
            fading: false,
            tag: 0,
            delay: 0.0,
            delay_aim: 0.0,
            glide: 0.0,
            stiff: 0.0,
            damp: 0.0,
            gain: 0.0,
            stiff_in: 0.0,
            stiff_out: 0.0,
            damp_out: 0.0,
            pick1: 0.0,
            pick2: 0.0,
            pick_slew: 0.0,
            amp: 0.0,
            share: 0.0,
            fade: 0.0,
            fade_step: 0.0,
            pickup: 0.0,
            period: 0.0,
            hz: 0.0,
            decay: 0.0,
        }
    }

    /// Whether the string plays the note and has not given way
    pub fn plays(&self, tag: u64) -> bool {
        self.active && !self.fading && self.tag == tag
    }

    /// The pole of the loop low-pass with which 4 kHz falls by so many decibels a second
    fn pole(&self, treble: f64, hz: f64) -> f64 {
        let through = pow(10.0, -treble / hz / 10.0);
        if through >= 1.0 {
            return 0.0;
        }
        let a = 1.0 - through * self.turn;
        let b = 1.0 - through;
        (a - (a * a - b * b).sqrt()) / b
    }

    /// The length of the delay line with which the loop is in tune at a frequency: the period
    /// without the delays of the two filters. The line is read between two samples, and that
    /// reading delays a little less than its share says, so the share is solved for.
    fn reach(&self, hz: f64) -> f64 {
        let w = (TAU * hz) / self.rate;
        let keep = self.damp;
        let total = self.rate / hz
            - atan2(keep * sin(w), 1.0 - keep * cos(w)) / w
            - all_pass_delay(self.stiff, w);
        let whole = total.floor().max(1.0);
        let wanted = (total - whole).clamp(0.0, 1.0);
        let mut share = wanted;
        for _ in 0..3 {
            share += wanted - atan2(share * sin(w), 1.0 - share + share * cos(w)) / w;
        }
        whole + share.clamp(0.0, 1.0)
    }

    /// `pickup` is where the pickup sits, as a share of the string.
    pub fn strike(&mut self, pluck: Pluck, pickup: f64) {
        let Pluck {
            hz, treble, wait, ..
        } = pluck;
        self.line.fill(0.0);
        self.stiff_in = 0.0;
        self.stiff_out = 0.0;
        self.damp_out = 0.0;
        self.pick1 = 0.0;
        self.pick2 = 0.0;
        self.glide = 0.0;
        self.fade_step = 0.0;
        self.peak = 0.0;
        self.tag = pluck.tag;
        let period = self.rate / hz;
        // Stiffness: an all-pass that delays the low partials more, so the high ones run sharp
        // and the shape of the wave keeps moving, as it does on a steel string.
        let slow = 1.0 + STIFFNESS * period;
        self.stiff = (1.0 - slow) / (1.0 + slow);
        // The loop filter: a low-pass of one pole, which takes a little of the treble on every
        // round. Reading the line between two samples takes some treble too, by the place between
        // them, so the low-pass takes that much less and every pitch is as bright.
        self.damp = self.pole(treble, hz);
        let rough = self.reach(hz);
        let share = rough - rough.floor();
        let read = -10.0 * log10(1.0 - 2.0 * share * (1.0 - share) * (1.0 - self.turn)) * hz;
        self.damp = self.pole((treble - read).max(0.0), hz);
        self.delay_aim = self.reach(hz);
        self.delay = self.delay_aim;
        self.period = period;
        self.hz = hz;
        self.set_decay(pluck.decay);
        // A plucked string leaves the pick as a wave of two levels: one for as long as the pick is
        // from the bridge, the other for the rest of the period. It has no mean, and it is scaled
        // so that every pitch and every place of the pick has the same level. Two low-passes round
        // it.
        let place = pluck.position.clamp(0.02, 0.5);
        self.pick_slew = pluck.slew;
        self.amp = pluck.amp / (place * (1.0 - place)).sqrt();
        self.share = place;
        let gap = (place * period).max(1.0);
        self.first = wait;
        self.second = wait + gap.floor() as usize;
        self.split = gap - gap.floor();
        self.last = wait + js_round(period) as usize;
        self.excited = self.last + 2 + (20.0 / pluck.slew).ceil() as usize;
        self.pickup = pickup;
        self.fade = 1.0;
        self.write = 0;
        self.age = 0;
        self.watched = 0.0;
        self.active = true;
        self.fading = false;
    }

    /// Let the fundamental fall by so many decibels a second from now on.
    pub fn set_decay(&mut self, decibels: f64) {
        self.decay = decibels;
        let w = TAU / self.period;
        let keep = self.damp;
        let share = self.delay_aim - self.delay_aim.floor();
        let turned = ((1.0 - keep) / (1.0 - 2.0 * keep * cos(w) + keep * keep).sqrt())
            * (1.0 - 2.0 * share * (1.0 - share) * (1.0 - cos(w))).sqrt();
        // A loop gain over one would let the string grow below its fundamental.
        self.gain = (pow(10.0, -decibels / self.hz / 20.0) / turned).min(1.0);
    }

    /// Slide to another pitch without a new pick. `slew` is the share of the way in a sample.
    pub fn slide(&mut self, ratio: f64, slew: f64) {
        self.hz *= ratio;
        self.period = self.rate / self.hz;
        self.delay_aim = self.reach(self.hz);
        self.glide = slew;
        self.set_decay(self.decay);
    }

    /// Give way to the next note.
    pub fn choke(&mut self, samples: f64) {
        self.fading = true;
        self.fade_step = 1.0 / samples;
    }

    pub fn stop(&mut self) {
        self.active = false;
        self.fading = false;
    }

    /// Add the pickup signal of the string to `out`. What `feed` holds also drives the string.
    pub fn run(&mut self, out: &mut [f64], feed: Option<&[f64]>) {
        let mask = self.line.len() - 1;
        let slew = self.pick_slew;
        let fade_step = if self.fading { self.fade_step } else { 0.0 };
        let mut whole = self.delay.floor();
        let mut share = self.delay - whole;
        // The pickup stays at its place on the string while the string changes its length.
        let pickup = (self.pickup * (self.delay + 2.0)).max(1.0);
        let reach = pickup.floor() as usize;
        let part = pickup - pickup.floor();
        let mut peak = 0.0;
        for (i, out) in out.iter_mut().enumerate() {
            let mut x = feed.map_or(0.0, |feed| feed[i]);
            let age = self.age;
            if age <= self.excited {
                let mut pulse = 0.0;
                if age >= self.first && age < self.last {
                    pulse = if age < self.second {
                        self.amp * (1.0 - self.share)
                    } else if age == self.second {
                        self.amp * (self.split - self.share)
                    } else {
                        -self.amp * self.share
                    };
                }
                self.pick1 += slew * (pulse - self.pick1);
                self.pick2 += slew * (self.pick1 - self.pick2);
                x += self.pick2;
            }
            if self.glide > 0.0 {
                self.delay += self.glide * (self.delay_aim - self.delay);
                if (self.delay_aim - self.delay).abs() < 1e-3 {
                    self.delay = self.delay_aim;
                    self.glide = 0.0;
                }
                whole = self.delay.floor();
                share = self.delay - whole;
            }
            let write = self.write;
            let read = |age: usize| write.wrapping_sub(age) & mask;
            let late = whole as usize;
            let near = self.line[read(late)];
            let back = near + share * (self.line[read(late + 1)] - near);
            let stiffened = self.stiff * (back - self.stiff_out) + self.stiff_in;
            self.stiff_in = back;
            self.stiff_out = stiffened;
            self.damp_out = stiffened + self.damp * (self.damp_out - stiffened);
            let value = x + self.gain * self.damp_out;
            self.line[write] = value;
            // The pickup hears the string at one place, which takes out the partials that rest
            // there.
            let a = self.line[read(reach)];
            let b = self.line[read(reach + 1)];
            let heard = value - (a + part * (b - a));
            self.write = (write + 1) & mask;
            self.age += 1;
            if heard.abs() > peak {
                peak = heard.abs();
            }
            *out += heard * self.fade;
            self.fade -= fade_step;
            if self.fade <= 0.0 {
                self.stop();
                break;
            }
        }
        // A string that stays at nothing for several periods rests. Between the pulses of a low
        // note a block can be empty, so one block says nothing.
        if peak > self.peak {
            self.peak = peak;
        }
        self.watched += out.len() as f64;
        if self.watched > 4.0 * self.period {
            if self.age > self.excited && feed.is_none() && self.peak < 1e-7 {
                self.stop();
            }
            self.watched = 0.0;
            self.peak = 0.0;
        }
    }
}
