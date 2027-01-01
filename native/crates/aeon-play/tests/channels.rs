//! The panels of a channel against `client/` and `shared/`. See `tools/player-cases.ts`.

use aeon_play::channel_panel::*;
use aeon_project::{Effect, EqBand, FilterMode, Tone};
use serde_json::Value;

fn cases() -> Value {
    let cases: Value = serde_json::from_str(include_str!("cases.json")).unwrap();
    cases["channel"].clone()
}

fn list(case: &Value) -> &Vec<Value> {
    case.as_array().unwrap()
}

/// Compare a knob with its case: label, start, step, and for each place the value, its words and
/// the place of that value.
fn compare(case: &Value, knob: &Knob) {
    let number = |case: &Value| case.as_f64().unwrap();
    assert_eq!(case["label"], knob.label);
    assert_eq!(number(&case["min"]), knob.min(), "{}", knob.label);
    assert!((number(&case["step"]) - knob.step).abs() < 1e-9);
    for turn in list(&case["turns"]) {
        let name = format!("{} at {}", knob.label, turn[0]);
        let value = knob.value(number(&turn[0]));
        assert!((value - number(&turn[1])).abs() < 1e-9, "{name}: {value}");
        assert_eq!(turn[2], knob.text(number(&turn[1])), "{name}");
        let place = knob.place(number(&turn[1]));
        assert!((place - number(&turn[3])).abs() < 1e-8, "{name}: {place}");
    }
}

#[test]
fn filter_and_tone_turn_and_say_the_same() {
    let cases = cases();
    let knobs = [
        ("cutoff", &CUTOFF),
        ("resonance", &RESONANCE),
        ("lowCut", &LOW_CUT),
        ("hz", &BAND_HZ),
        ("gainDb", &BAND_GAIN),
        ("q", &BAND_Q),
        ("width", &WIDTH),
        ("spread", &SPREAD),
    ];
    for (id, knob) in knobs {
        compare(&cases["knobs"][id], knob);
    }
    let modes = [FilterMode::LowPass, FilterMode::HighPass];
    for (case, mode) in list(&cases["open"]).iter().zip(modes) {
        assert_eq!(case.as_f64(), Some(open_cutoff(mode)));
    }
    for (case, (_, band)) in list(&cases["bands"]).iter().zip(BANDS) {
        let wanted: EqBand = serde_json::from_value(case.clone()).unwrap();
        assert_eq!(band, wanted);
    }
}

#[test]
fn the_drawn_tone_is_the_same() {
    for case in list(&cases()["tones"]) {
        let tone: Tone = serde_json::from_value(case["tone"].clone()).unwrap();
        assert_eq!(case["turned"], is_turned(&tone));
        for point in list(&case["curve"]) {
            let (hz, wanted) = (point[0].as_f64().unwrap(), point[1].as_f64().unwrap());
            let decibels = tone_db(&tone, hz);
            assert!((decibels - wanted).abs() < 1e-6, "{hz} Hz: {decibels}");
        }
    }
}

#[test]
fn effects_start_and_turn_the_same() {
    let cases = cases();
    assert_eq!(cases["maxEffects"], MAX_EFFECTS);
    assert_eq!(list(&cases["effects"]).len(), EffectType::ALL.len());
    for (case, kind) in list(&cases["effects"]).iter().zip(EffectType::ALL) {
        let mut effect = kind.new_effect("new".into(), 0);
        let wanted: Effect = serde_json::from_value(case["effect"].clone()).unwrap();
        assert_eq!(effect, wanted);
        assert_eq!(EffectType::of(&effect), kind);
        assert_eq!(list(&case["knobs"]).len(), kind.settings().len());
        for setting in kind.settings() {
            let knobs = list(&case["knobs"]);
            let knob = knobs.iter().find(|knob| knob["id"] == setting.id);
            compare(knob.unwrap(), &setting.knob);
            let value = *setting_of(&mut effect, setting.id).unwrap();
            assert_eq!(case["effect"][setting.id].as_f64(), Some(value));
        }
    }
}

#[test]
fn a_vocal_preset_keeps_the_key() {
    let mut effect = EffectType::Vocal.new_effect("new".into(), 7);
    assert_eq!(vocal_preset(&effect), Some(0));
    for (index, case) in list(&cases()["vocalPresets"]).iter().enumerate() {
        set_vocal_preset(&mut effect, index);
        assert_eq!(vocal_preset(&effect), Some(index));
        assert_eq!(case["name"], VOCAL_PRESETS[index].0);
        let now = serde_json::to_value(&effect).unwrap();
        for (id, value) in case["values"].as_object().unwrap() {
            assert_eq!(now[id].as_f64(), value.as_f64(), "{id}");
        }
        assert_eq!(now["root"], 7);
    }
    *setting_of(&mut effect, "tune").unwrap() = 1.0;
    assert_eq!(vocal_preset(&effect), None);
}
