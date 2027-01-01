//! What the panel of an instrument says for a value, such as "1.2 kHz". The curves and the words
//! are those of `client/engines/*/params.ts`, and `tests/instruments.rs` compares them.

use crate::instruments::Kind;
use aeon_dsp::Param;
use aeon_dsp::math::js_round;

/// A number with so many digits behind the point, as `toFixed` writes it: half goes away from zero
pub(crate) fn fixed(value: f64, digits: i32) -> String {
    let scaled = value.abs() * 10_f64.powi(digits);
    let half = scaled.fract() == 0.5 && (value * 2_f64.powi(digits + 1)).fract() == 0.0;
    let value = if half {
        (scaled + 0.5) / 10_f64.powi(digits) * value.signum()
    } else if value == 0.0 {
        // Without the sign of a negative zero
        0.0
    } else {
        value
    };
    format!("{value:.0$}", digits as usize)
}

fn whole(value: f64) -> String {
    fixed(js_round(value), 0)
}

fn percent(value: f64) -> String {
    whole(value * 100.0) + "%"
}

fn signed(value: f64, digits: i32, unit: &str) -> String {
    let sign = if value > 0.0 { "+" } else { "" };
    format!("{sign}{}{unit}", fixed(value, digits))
}

fn either_way(value: f64, digits: i32, unit: &str) -> String {
    format!("±{}{unit}", fixed(value, digits))
}

fn decibels(value: f64) -> String {
    fixed(value, 1) + " dB"
}

/// A frequency with three digits that count
fn hertz(hz: f64) -> String {
    match hz {
        10_000.0.. => fixed(hz / 1000.0, 1) + " kHz",
        1000.0.. => fixed(hz / 1000.0, 2) + " kHz",
        100.0.. => fixed(hz, 0) + " Hz",
        10.0.. => fixed(hz, 1) + " Hz",
        _ => fixed(hz, 2) + " Hz",
    }
}

/// A frequency with one digit behind the point of a kilohertz
fn short_hertz(hz: f64) -> String {
    if hz >= 1000.0 {
        fixed(hz / 1000.0, 1) + " kHz"
    } else {
        fixed(hz, 0) + " Hz"
    }
}

fn time(seconds: f64) -> String {
    match seconds {
        10.0.. => fixed(seconds, 1) + " s",
        1.0.. => fixed(seconds, 2) + " s",
        0.01.. => fixed(seconds * 1000.0, 0) + " ms",
        _ => fixed(seconds * 1000.0, 1) + " ms",
    }
}

/// How far an LFO bends the pitch each way
fn bend(semitones: f64) -> String {
    if semitones < 1.0 {
        either_way(semitones * 100.0, 0, " ct")
    } else {
        either_way(semitones, 1, " st")
    }
}

fn balance(value: f64) -> String {
    format!("{}:{}", whole((1.0 - value) * 100.0), whole(value * 100.0))
}

/// A knob whose values are `span` times apart from end to end
fn curve(x: f64, from: f64, span: f64) -> f64 {
    from * span.powf(x)
}

/// As `curve`, and nothing at the end of the knob
fn curve_or_none(x: f64, from: f64, span: f64) -> f64 {
    if x <= 0.0 { 0.0 } else { curve(x, from, span) }
}

fn otava(id: &str, x: f64) -> String {
    match id {
        "detune" => either_way(1.2 + 45.0 * x + 150.0 * x.powf(6.0), 1, " ct"),
        "osc2Semi" => signed(js_round(x), 0, " st"),
        "osc2Fine" => signed(x, 1, " ct"),
        "balance" => balance(x),
        "level" => signed(x, 1, " dB"),
        "cutoff" => hertz(curve(x, 20.0, 1000.0)),
        "envDepth" => signed(x * 8.0, 1, " oct"),
        "fAttack" | "aAttack" => time(curve(x, 0.0005, 8000.0)),
        "fDecay" | "fRelease" | "aDecay" | "aRelease" => time(curve(x, 0.003, 4000.0)),
        "lfoRate" => hertz(curve(x, 0.05, 400.0)),
        "lfoPitch" => bend(12.0 * x * x),
        "lfoFilter" => either_way(x * 4.0, 1, " oct"),
        "lfoPw" => format!("±{}", percent(x * 0.45)),
        "arpGate" => whole(x) + "%",
        "chorusRate" => hertz(curve(x, 0.1, 50.0)),
        "delayFeedback" => percent(x * 0.9),
        "glide" => time(curve_or_none(x, 0.004, 300.0)),
        _ => percent(x),
    }
}

fn kullervo(id: &str, x: f64) -> String {
    match id {
        "osc2Semi" => signed(js_round(x), 0, " st"),
        "osc2Fine" => signed(x, 1, " ct"),
        "balance" => balance(x),
        "level" => signed(x, 1, " dB"),
        "cutoff" => hertz(curve(x, 20.0, 1000.0)),
        "drive" => signed(x * 24.0, 1, " dB"),
        "highPass" if x <= 0.0 => "Off".into(),
        "highPass" => hertz(curve(x, 16.0, 125.0)),
        "envDepth" => signed(x * 8.0, 1, " oct"),
        "fAttack" | "aAttack" => time(curve(x, 0.001, 10_000.0)),
        "fDecay" | "fRelease" | "aDecay" | "aRelease" => time(curve(x, 0.005, 4000.0)),
        "lfoRate" => hertz(curve(x, 0.05, 400.0)),
        "lfoFade" => time(curve_or_none(x, 0.05, 100.0)),
        "lfoPitch" => bend(12.0 * x * x),
        "lfoPw" => format!("±{}", percent(x * 0.45)),
        "lfoFilter" => either_way(x * 4.0, 1, " oct"),
        "detune" => either_way(60.0 * x * x, 1, " ct"),
        "glide" => time(curve_or_none(x, 0.005, 400.0)),
        "arpGate" => whole(x) + "%",
        "delayFeedback" => percent(x * 0.9),
        "reverbTime" => time(curve(x, 0.8, 15.0)),
        _ => percent(x),
    }
}

fn c64(id: &str, x: f64) -> String {
    /// Seconds of a full attack for each rate of the chip
    const ATTACK: [f64; 16] = [
        0.002, 0.008, 0.016, 0.024, 0.038, 0.056, 0.068, 0.08, 0.1, 0.25, 0.5, 0.8, 1.0, 3.0, 5.0,
        8.0,
    ];
    let rate = |times: f64| {
        let seconds = ATTACK[js_round(x).clamp(0.0, 15.0) as usize] * times;
        format!("{} · {}", whole(x), time(seconds))
    };
    let frames = || whole(x) + " fr";
    // The controls of the three oscillators are named `o1Tune` and so on.
    let id = id
        .strip_prefix(['o'])
        .and_then(|rest| rest.strip_prefix(['1', '2', '3']))
        .unwrap_or(id);
    match id {
        "Tune" | "pitchEnv" => signed(js_round(x), 0, " st"),
        "Fine" => signed(x, 1, " ct"),
        "Attack" => rate(1.0),
        "Decay" | "Release" => rate(3.0),
        "Sustain" | "cutoff" | "resonance" => whole(x),
        "Delay" | "tableSpeed" | "arpSpeed" => frames(),
        "fEnv" => signed(js_round(x * 2047.0), 0, ""),
        "fAttack" => time(curve_or_none(x, 0.005, 400.0)),
        "fDecay" => time(curve(x, 0.02, 400.0)),
        "vibRate" => hertz(curve(x, 1.0, 16.0)),
        "vibDepth" => format!("±{} ct", whole(200.0 * x * x)),
        "vibDelay" => time(2.0 * x * x),
        "pwmRate" | "lfoRate" => hertz(curve(x, 0.05, 400.0)),
        "pwmDepth" => format!("±{}", percent(x * 0.48)),
        "lfoPitch" => bend(24.0 * x * x),
        "lfoCutoff" => format!("±{}", whole(x * 1023.0)),
        "pitchTime" => time(curve(x, 0.01, 300.0)),
        "glide" => time(curve_or_none(x, 0.004, 300.0)),
        "level" => signed(x, 1, " dB"),
        _ => percent(x),
    }
}

fn ilmarinen(id: &str, x: f64) -> String {
    let milliseconds = |seconds: f64| {
        let digits = if seconds < 0.01 { 1 } else { 0 };
        fixed(1000.0 * seconds, digits) + " ms"
    };
    let rate = |hz: f64| fixed(hz, if hz < 10.0 { 2 } else { 1 }) + " Hz";
    match id {
        "pickTone" => short_hertz(curve(x, 900.0, 10.0)),
        "glide" => milliseconds(curve(x, 0.005, 80.0)),
        "muteTime" => milliseconds(curve(x, 0.02, 6.0)),
        "tight" => short_hertz(curve(x, 40.0, 20.0)),
        "drive" => decibels(6.0 + 48.0 * x),
        "lowCut" => short_hertz(curve(x, 50.0, 5.0)),
        "voice" => short_hertz(curve(x, 800.0, 3.5)),
        "presence" => decibels(12.0 * x),
        "tone" => short_hertz(curve(x, 400.0, 30.0)),
        "cabinet" => short_hertz(curve(x, 2500.0, 3.2)),
        "flangerRate" => rate(curve(x, 0.05, 240.0)),
        "flangerFeedback" => percent(0.9 * x),
        "wahPedal" => short_hertz(curve(x.clamp(0.0, 1.0), 280.0, 10.0)),
        "wahRate" => rate(curve(x, 0.1, 120.0)),
        "detune" => fixed(20.0 * x, 1) + " ct",
        "loose" => fixed(25.0 * x, 1) + " ms",
        "accent" => format!("+{}", decibels(12.0 * x)),
        _ => percent(x),
    }
}

fn louhi(id: &str, x: f64) -> String {
    let time = |seconds: f64| match seconds {
        1.0.. => fixed(seconds, 1) + " s",
        0.01.. => whole(seconds * 1000.0) + " ms",
        _ => fixed(seconds * 1000.0, 1) + " ms",
    };
    match id {
        _ if id.starts_with("bar") => fixed(8.0 * x, 1),
        "percussionDecay" => time(curve(x, 0.03, 100.0)),
        "clickTone" => short_hertz(curve(x, 500.0, 16.0)),
        "attack" => time(curve(x, 0.001, 500.0)),
        "fade" => time(curve(x, 0.05, 80.0)),
        "release" => time(curve(x, 0.006, 200.0)),
        "drive" => decibels(36.0 * x),
        "cutoff" => short_hertz(curve(x, 80.0, 250.0)),
        "envMod" => fixed(6.0 * x, 1) + " oct",
        "envDecay" => time(curve(x, 0.03, 60.0)),
        "slide" => time(curve(x, 0.01, 40.0)),
        "arpGate" => whole(x) + "%",
        _ => percent(x),
    }
}

fn ukko(id: &str, x: f64) -> String {
    let percent = |value: f64| whole(value * 100.0) + " %";
    let either = |value: f64| {
        let sign = if value > 0.0 { "+" } else { "" };
        format!("{sign}{}", percent(value))
    };
    let octaves = |range: f64| signed(x * range, 1, " oct");
    let time = |seconds: f64| match seconds {
        1.0.. => fixed(seconds, 2) + " s",
        0.1.. => whole(seconds * 1000.0) + " ms",
        _ => fixed(seconds * 1000.0, 1) + " ms",
    };
    match id {
        "aSemi" | "bSemi" => signed(js_round(x), 0, " st"),
        "aFine" | "bFine" => signed(x, 0, " ct"),
        "aLevel" | "bLevel" | "subLevel" | "noiseLevel" if x == 0.0 => "-inf dB".into(),
        "aLevel" | "bLevel" | "subLevel" | "noiseLevel" => decibels(20.0 * (x * x).log10()),
        "aDetune" | "bDetune" => fixed(100.0 * x * x, 1) + " ct",
        "cutoff" => hertz(curve(x, 20.0, 1000.0)),
        "reso" => format!("Q {}", fixed(curve(x, 0.5, 40.0), 1)),
        "fDrive" => signed(x * 24.0, 1, " dB"),
        "velCut" => octaves(6.0),
        "dAmount" => signed(x * 36.0, 1, " dB"),
        "ampA" | "modA" => time(curve(x, 0.001, 8000.0)),
        "ampD" | "ampR" | "modD" | "modR" => time(curve(x, 0.005, 2000.0)),
        "modCut" => octaves(8.0),
        "l1Cut" | "l2Cut" | "rRate" => octaves(5.0),
        "rCut" => octaves(10.0),
        "l1Rate" | "l2Rate" => hertz(curve(x, 0.05, 800.0)),
        "modPos" | "l1Pos" | "l1Level" | "rCurve" | "rPos" | "rNoise" | "rLevel" => either(x),
        "l2Pitch" => signed(24.0 * x * x.abs(), 2, " st"),
        "rPitch" => signed(x, 1, " st"),
        "glide" => time(2.0 * x * x),
        "volume" => signed(x, 1, " dB"),
        "spaceSize" => time(curve(x, 0.4, 20.0)),
        "arpGate" => whole(x) + " %",
        _ => percent(x),
    }
}

impl Kind {
    /// What the panel shows for a value of a control
    pub fn text(&self, param: &Param, value: f64) -> String {
        if !param.options.is_empty() {
            let option = param.options.get(js_round(value - param.min) as usize);
            return option.map_or_else(|| value.to_string(), |name| (*name).into());
        }
        match self.id {
            "otava" => otava(param.id, value),
            "ukko" => ukko(param.id, value),
            "louhi" => louhi(param.id, value),
            "kullervo" => kullervo(param.id, value),
            "ilmarinen" => ilmarinen(param.id, value),
            "c64" => c64(param.id, value),
            // Hiisi has numbers alone.
            _ => whole(value * 100.0),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::fixed;

    #[test]
    fn numbers_are_rounded_as_in_the_web_version() {
        let rounded = [
            (0.5, 0),
            (2.5, 0),
            (-2.5, 0),
            (1.45, 1),
            (1.25, 1),
            (-0.0, 0),
            (-0.01, 1),
        ]
        .map(|(value, digits)| fixed(value, digits));
        assert_eq!(rounded, ["1", "3", "-3", "1.4", "1.3", "0", "-0.0"]);
    }
}
