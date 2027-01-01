//! The panels of a channel: how the knobs of its filter, its tone and its effects turn, the words
//! for their values, and what the tone does to each frequency. The rules are those of
//! `client/filter-values.ts`, `client/tone-values.ts`, `client/effect-values.ts` and
//! `shared/channel-effects.ts`, and `tests/channels.rs` compares them.

use crate::texts::fixed;
use aeon_dsp::math::js_round;
use aeon_project::{Effect, EffectKind, EqBand, FilterMode, LowCut, Tone, VocalScale};
use std::f64::consts::PI;

enum Scale {
    /// The value is the place.
    Share(fn(f64) -> String),
    /// Every doubling takes the same way. Values have so many digits that count.
    Octaves(f64, f64, usize, fn(f64) -> String),
    Percent(f64),
    /// Half decibels up to a limit on both sides
    HalfDecibels(f64),
    /// Whole numbers of a unit
    Whole(f64, f64, &'static str),
}

pub struct Knob {
    pub label: &'static str,
    /// The least turn, as a share of the range
    pub step: f64,
    scale: Scale,
}

impl Knob {
    const fn whole(
        label: &'static str,
        unit: &'static str,
        (min, max): (f64, f64),
        step: f64,
    ) -> Self {
        Self {
            label,
            step: step / (max - min),
            scale: Scale::Whole(min, max, unit),
        }
    }

    /// Where the knob begins. It ends at 1.
    pub fn min(&self) -> f64 {
        match self.scale {
            Scale::HalfDecibels(_) => -1.0,
            _ => 0.0,
        }
    }

    /// Where the knob stands for a value
    pub fn place(&self, value: f64) -> f64 {
        match self.scale {
            Scale::Share(_) => value,
            Scale::Octaves(min, max, ..) => (value / min).ln() / (max / min).ln(),
            Scale::Percent(max) | Scale::HalfDecibels(max) => value / max,
            Scale::Whole(min, max, _) => (value - min) / (max - min),
        }
    }

    /// The value at a place, rounded as a project stores it
    pub fn value(&self, place: f64) -> f64 {
        match self.scale {
            Scale::Share(_) => place,
            Scale::Octaves(min, max, digits, _) => {
                let value = min * (max / min).powf(place);
                let rounded = format!("{value:.0$e}", digits - 1);
                rounded.parse().unwrap_or(value)
            }
            Scale::Percent(max) => js_round(place * max),
            // Without the sign of a negative zero
            Scale::HalfDecibels(max) => js_round(place * max * 2.0) / 2.0 + 0.0,
            Scale::Whole(min, max, _) => js_round(min + place * (max - min)) + 0.0,
        }
    }

    pub fn text(&self, value: f64) -> String {
        let value = self.value(self.place(value));
        match self.scale {
            Scale::Share(show) | Scale::Octaves(.., show) => show(value),
            Scale::Percent(_) => format!("{value}%"),
            Scale::HalfDecibels(_) => {
                let sign = match value {
                    0.0 => "",
                    ..0.0 => "−",
                    _ => "+",
                };
                format!("{sign}{} dB", fixed(value.abs(), 1))
            }
            Scale::Whole(_, _, unit) => format!("{value}{unit}"),
        }
    }
}

const LEAST_CUTOFF_HZ: f64 = 80.0;
const MOST_CUTOFF_HZ: f64 = 20_000.0;
const MAX_RESONANCE_DB: f64 = 18.0;

pub static CUTOFF: Knob = Knob {
    label: "Cutoff",
    step: 0.01,
    scale: Scale::Share(|cutoff| {
        let hz = LEAST_CUTOFF_HZ * (MOST_CUTOFF_HZ / LEAST_CUTOFF_HZ).powf(cutoff);
        if hz < 1000.0 {
            format!("{} Hz", js_round(hz))
        } else {
            format!("{} kHz", fixed(hz / 1000.0, 1))
        }
    }),
};
pub static RESONANCE: Knob = Knob {
    label: "Resonance",
    step: 0.01,
    scale: Scale::Share(|resonance| format!("{} dB", fixed(resonance * MAX_RESONANCE_DB, 1))),
};

/// A gain as a fader shows it
pub fn decibels(gain: f64) -> String {
    if gain > 0.0 {
        format!("{:.1} dB", 20.0 * gain.log10()).replace('-', "−")
    } else {
        "−∞ dB".into()
    }
}

/// A pan from -1 to 1 in words
pub fn pan(pan: f64) -> String {
    if pan == 0.0 {
        return "Center".into();
    }
    let side = if pan < 0.0 { 'L' } else { 'R' };
    format!("{side}{}", (pan.abs() * 100.0).round())
}

/// The cutoff that lets everything through
pub fn open_cutoff(mode: FilterMode) -> f64 {
    match mode {
        FilterMode::HighPass => 0.0,
        FilterMode::LowPass => 1.0,
    }
}

fn hertz(hz: f64) -> String {
    if hz < 1000.0 {
        format!("{} Hz", js_round(hz))
    } else {
        let digits = if hz < 10_000.0 { 2 } else { 1 };
        format!("{} kHz", fixed(hz / 1000.0, digits))
    }
}

/// The frequency that a low cut has fallen by 3 dB at
fn low_cut_hz(cutoff: f64) -> f64 {
    10.0 * 1000_f64.powf(cutoff)
}

pub static LOW_CUT: Knob = Knob {
    label: "Cutoff",
    step: 0.01,
    scale: Scale::Share(|cutoff| {
        if cutoff == 0.0 {
            "Open".into()
        } else {
            hertz(low_cut_hz(cutoff))
        }
    }),
};
pub const NO_LOW_CUT: LowCut = LowCut {
    cutoff: 0.0,
    slope: 24,
};
/// Decibels per octave
pub const SLOPES: [u8; 3] = [12, 24, 48];

/// The lowest and the highest frequency of a band, which are the edges of the drawn curve too
pub const TONE_HZ: (f64, f64) = (20.0, 20_000.0);
pub static BAND_HZ: Knob = Knob {
    label: "Frequency",
    step: 0.005,
    scale: Scale::Octaves(TONE_HZ.0, TONE_HZ.1, 3, hertz),
};
pub static BAND_GAIN: Knob = Knob {
    label: "Gain",
    step: 0.5 / 18.0,
    scale: Scale::HalfDecibels(18.0),
};
pub static BAND_Q: Knob = Knob {
    label: "Q",
    step: 0.005,
    scale: Scale::Octaves(0.3, 10.0, 2, |q| fixed(q, if q < 1.0 { 2 } else { 1 })),
};
pub static WIDTH: Knob = Knob {
    label: "Width",
    step: 1.0 / 200.0,
    scale: Scale::Percent(200.0),
};
pub static SPREAD: Knob = Knob {
    label: "Spread",
    step: 1.0 / 100.0,
    scale: Scale::Percent(100.0),
};
pub const PLAIN_WIDTH: f64 = 100.0;

/// The bands of the equalizer from low to high, as they are before they are touched
pub const BANDS: [(&str, EqBand); 4] = [
    ("Low shelf", band(100.0, None)),
    ("Low mid", band(300.0, Some(1.0))),
    ("High mid", band(3000.0, Some(1.0))),
    ("High shelf", band(8000.0, None)),
];

const fn band(hz: f64, q: Option<f64>) -> EqBand {
    EqBand {
        hz,
        gain_db: 0.0,
        q,
    }
}

/// The bands of a tone that were touched, from low to high
pub fn bands(tone: &Tone) -> [Option<EqBand>; 4] {
    let eq = tone.eq.unwrap_or_default();
    [eq.low, eq.low_mid, eq.high_mid, eq.high]
}

pub fn set_band(tone: &mut Tone, index: usize, band: EqBand) {
    let eq = tone.eq.get_or_insert_default();
    let place = match index {
        0 => &mut eq.low,
        1 => &mut eq.low_mid,
        2 => &mut eq.high_mid,
        _ => &mut eq.high,
    };
    *place = Some(band);
}

/// Whether any part of the tone is turned away from neutral, bypassed or not
pub fn is_turned(tone: &Tone) -> bool {
    tone.low_cut.is_some_and(|cut| cut.cutoff > 0.0)
        || bands(tone).iter().flatten().any(|band| band.gain_db != 0.0)
        || tone.width.unwrap_or(PLAIN_WIDTH) != PLAIN_WIDTH
        || tone.spread.unwrap_or(0.0) != 0.0
}

/// The rate that the drawn curve is worked out for. Others differ a little in the top octave.
const RATE: f64 = 48_000.0;

fn warped(hz: f64) -> f64 {
    (PI * hz.min(RATE * 0.499) / RATE).tan()
}

fn band_db(index: usize, band: &EqBand, hz: f64) -> f64 {
    if band.gain_db == 0.0 {
        return 0.0;
    }
    // The power of s² a + s b + c at a multiple of the frequency of the band
    let w = warped(hz) / warped(band.hz);
    let power = |a: f64, b: f64, c: f64| (c - a * w * w).powi(2) + (b * w).powi(2);
    let a = 10_f64.powf(band.gain_db / 40.0);
    if let 1 | 2 = index {
        let q = band.q.unwrap_or(1.0);
        return 10.0 * (power(1.0, a / q, 1.0) / power(1.0, 1.0 / (a * q), 1.0)).log10();
    }
    // The shelves have a slope of 1.
    let (bend, flat) = ((2.0 * a).sqrt(), 20.0 * a.log10());
    let share = if index == 0 {
        power(1.0, bend, a) / power(a, bend, 1.0)
    } else {
        power(a, bend, 1.0) / power(1.0, bend, a)
    };
    flat + 10.0 * share.log10()
}

/// Decibels that the low cut and the equalizer change a frequency by
pub fn tone_db(tone: &Tone, hz: f64) -> f64 {
    if tone.bypass {
        return 0.0;
    }
    let cut = tone.low_cut.unwrap_or(NO_LOW_CUT);
    let mut decibels = 0.0;
    if cut.cutoff > 0.0 {
        let order = i32::from(cut.slope / 6);
        let share = warped(low_cut_hz(cut.cutoff)) / warped(hz);
        decibels -= 10.0 * (1.0 + share.powi(2 * order)).log10();
    }
    for (index, band) in bands(tone).iter().enumerate() {
        decibels += band.map_or(0.0, |band| band_db(index, &band, hz));
    }
    decibels
}

pub const MAX_EFFECTS: usize = 6;

/// A control of an effect, by its name in a project
pub struct Setting {
    pub id: &'static str,
    pub knob: Knob,
}

const fn setting(
    id: &'static str,
    label: &'static str,
    unit: &'static str,
    range: (f64, f64),
    step: f64,
) -> Setting {
    Setting {
        id,
        knob: Knob::whole(label, unit, range, step),
    }
}

const MIX: Setting = setting("mix", "Wet mix", "%", (0.0, 100.0), 1.0);
static DELAY: [Setting; 3] = [
    setting("timeMs", "Time", " ms", (20.0, 1000.0), 5.0),
    setting("feedback", "Feedback", "%", (0.0, 70.0), 1.0),
    MIX,
];
static OVERDRIVE: [Setting; 2] = [setting("driveDb", "Drive", " dB", (0.0, 24.0), 1.0), MIX];
static REVERB: [Setting; 4] = [
    setting("decayMs", "Decay", " ms", (200.0, 8000.0), 100.0),
    setting("damping", "Damping", "%", (0.0, 100.0), 1.0),
    setting("preDelayMs", "Pre-delay", " ms", (0.0, 200.0), 1.0),
    MIX,
];
static COMPRESSOR: [Setting; 6] = [
    setting("thresholdDb", "Threshold", " dB", (-60.0, 0.0), 1.0),
    setting("ratio", "Ratio", ":1", (1.0, 20.0), 1.0),
    setting("attackMs", "Attack", " ms", (1.0, 200.0), 1.0),
    setting("releaseMs", "Release", " ms", (10.0, 1000.0), 5.0),
    setting("makeupDb", "Make-up", " dB", (0.0, 24.0), 1.0),
    MIX,
];
static VOCAL: [Setting; 6] = [
    setting("tune", "Tune", "%", (0.0, 100.0), 1.0),
    setting("speedMs", "Speed", " ms", (0.0, 400.0), 5.0),
    setting("deEss", "De-ess", "%", (0.0, 100.0), 1.0),
    setting("compress", "Compress", "%", (0.0, 100.0), 1.0),
    setting("double", "Double", "%", (0.0, 100.0), 1.0),
    MIX,
];

/// What a vocal processor can be set to at once: tune, speed, de-ess, compress and double
pub const VOCAL_PRESETS: [(&str, [f64; 5]); 3] = [
    ("Natural lead", [60.0, 120.0, 50.0, 45.0, 0.0]),
    ("Hard tuned", [100.0, 0.0, 50.0, 60.0, 15.0]),
    ("Backing vocal", [85.0, 40.0, 70.0, 65.0, 70.0]),
];

pub const VOCAL_SCALES: [(&str, VocalScale); 6] = [
    ("All notes", VocalScale::Chromatic),
    ("Major", VocalScale::Major),
    ("Minor", VocalScale::Minor),
    ("Harmonic minor", VocalScale::HarmonicMinor),
    ("Major pentatonic", VocalScale::MajorPentatonic),
    ("Minor pentatonic", VocalScale::MinorPentatonic),
];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EffectType {
    Delay,
    Overdrive,
    Reverb,
    Compressor,
    Vocal,
}

impl EffectType {
    pub const ALL: [Self; 5] = [
        Self::Delay,
        Self::Overdrive,
        Self::Reverb,
        Self::Compressor,
        Self::Vocal,
    ];

    pub fn of(effect: &Effect) -> Self {
        match effect.kind {
            EffectKind::Delay { .. } => Self::Delay,
            EffectKind::Overdrive { .. } => Self::Overdrive,
            EffectKind::Reverb { .. } => Self::Reverb,
            EffectKind::Compressor { .. } => Self::Compressor,
            EffectKind::Vocal { .. } => Self::Vocal,
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Self::Delay => "Delay",
            Self::Overdrive => "Overdrive",
            Self::Reverb => "Reverb",
            Self::Compressor => "Compressor",
            Self::Vocal => "Vocal",
        }
    }

    pub fn settings(self) -> &'static [Setting] {
        match self {
            Self::Delay => &DELAY,
            Self::Overdrive => &OVERDRIVE,
            Self::Reverb => &REVERB,
            Self::Compressor => &COMPRESSOR,
            Self::Vocal => &VOCAL,
        }
    }

    /// An effect as it is when it is added to a channel
    /// @param root The key of the song. No note is wrong until the user picks a scale.
    pub fn new_effect(self, id: String, root: u8) -> Effect {
        let (mix, kind) = match self {
            Self::Delay => (
                30.0,
                EffectKind::Delay {
                    time_ms: 250.0,
                    feedback: 30.0,
                },
            ),
            Self::Overdrive => (30.0, EffectKind::Overdrive { drive_db: 9.0 }),
            Self::Reverb => (
                30.0,
                EffectKind::Reverb {
                    decay_ms: 1800.0,
                    damping: 50.0,
                    pre_delay_ms: 10.0,
                },
            ),
            // It takes the place of the incoming sound. Less than that is parallel.
            Self::Compressor => (
                100.0,
                EffectKind::Compressor {
                    threshold_db: -24.0,
                    ratio: 4.0,
                    attack_ms: 10.0,
                    release_ms: 150.0,
                    makeup_db: 0.0,
                    sidechain_track_id: None,
                },
            ),
            Self::Vocal => {
                let [tune, speed_ms, de_ess, compress, double] = VOCAL_PRESETS[0].1;
                (
                    100.0,
                    EffectKind::Vocal {
                        root,
                        scale: VocalScale::Chromatic,
                        tune,
                        speed_ms,
                        de_ess,
                        compress,
                        double,
                    },
                )
            }
        };
        Effect {
            id,
            bypass: false,
            mix,
            kind,
        }
    }
}

/// Where an effect keeps a setting
pub fn setting_of<'a>(effect: &'a mut Effect, id: &str) -> Option<&'a mut f64> {
    if id == "mix" {
        return Some(&mut effect.mix);
    }
    Some(match (&mut effect.kind, id) {
        (EffectKind::Delay { time_ms, .. }, "timeMs") => time_ms,
        (EffectKind::Delay { feedback, .. }, "feedback") => feedback,
        (EffectKind::Overdrive { drive_db }, "driveDb") => drive_db,
        (EffectKind::Reverb { decay_ms, .. }, "decayMs") => decay_ms,
        (EffectKind::Reverb { damping, .. }, "damping") => damping,
        (EffectKind::Reverb { pre_delay_ms, .. }, "preDelayMs") => pre_delay_ms,
        (EffectKind::Compressor { threshold_db, .. }, "thresholdDb") => threshold_db,
        (EffectKind::Compressor { ratio, .. }, "ratio") => ratio,
        (EffectKind::Compressor { attack_ms, .. }, "attackMs") => attack_ms,
        (EffectKind::Compressor { release_ms, .. }, "releaseMs") => release_ms,
        (EffectKind::Compressor { makeup_db, .. }, "makeupDb") => makeup_db,
        (EffectKind::Vocal { tune, .. }, "tune") => tune,
        (EffectKind::Vocal { speed_ms, .. }, "speedMs") => speed_ms,
        (EffectKind::Vocal { de_ess, .. }, "deEss") => de_ess,
        (EffectKind::Vocal { compress, .. }, "compress") => compress,
        (EffectKind::Vocal { double, .. }, "double") => double,
        _ => return None,
    })
}

/// The preset that a vocal processor is set to, if there is one
pub fn vocal_preset(effect: &Effect) -> Option<usize> {
    let EffectKind::Vocal {
        tune,
        speed_ms,
        de_ess,
        compress,
        double,
        ..
    } = effect.kind
    else {
        return None;
    };
    let now = [tune, speed_ms, de_ess, compress, double];
    VOCAL_PRESETS.iter().position(|(_, values)| *values == now)
}

/// Set a vocal processor to a preset. Its key and its scale belong to the song and stay.
pub fn set_vocal_preset(effect: &mut Effect, preset: usize) {
    for (setting, value) in VOCAL.iter().zip(VOCAL_PRESETS[preset].1) {
        if let Some(place) = setting_of(effect, setting.id) {
            *place = value;
        }
    }
}
