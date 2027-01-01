//! Compares what the player says of each instrument with the engines of the web version.
//! `npm run cases:player` writes the cases.

use aeon_play::instruments::KINDS;
use aeon_play::kits::KITS;
use aeon_project::{Direction, Patch};
use serde_json::Value;

#[test]
fn instruments_have_the_same_programs_and_articulation() {
    let cases: Value = serde_json::from_str(include_str!("cases.json")).unwrap();
    let engines = cases["engines"].as_array().unwrap();
    assert_eq!(engines.len(), KINDS.len());
    for (kind, engine) in KINDS.iter().zip(engines) {
        assert_eq!(engine["id"], kind.id);
        assert_eq!(engine["automated"], serde_json::json!(kind.automated));
        for program in engine["programs"].as_array().unwrap() {
            let name = program["id"].as_str().unwrap();
            let values = kind.values(Some(&Patch {
                program: name.into(),
                values: Default::default(),
            }));
            let web = program["values"].as_array().unwrap();
            let web: Vec<f64> = web.iter().map(|x| x.as_f64().unwrap()).collect();
            assert_eq!(web, values, "{name}");
            assert_eq!(program["monophonic"], kind.monophonic(&values), "{name}");
            let arpeggio = kind.arpeggio(&values);
            let ours = arpeggio.map(|arpeggio| {
                let direction = match arpeggio.direction {
                    Direction::Up => "up",
                    Direction::Down => "down",
                    Direction::UpDown => "up-down",
                    Direction::Random => "random",
                };
                (
                    direction,
                    arpeggio.division,
                    arpeggio.octaves,
                    arpeggio.gate,
                )
            });
            let web = &program["arpeggio"];
            let web = web["direction"].as_str().map(|direction| {
                let number = |key: &str| web[key].as_f64().unwrap();
                let (division, octaves) = (number("division") as u32, number("octaves") as u32);
                (direction, division, octaves, number("gate"))
            });
            assert_eq!(ours, web, "{name}");
        }
    }
}

#[test]
fn panels_have_the_same_sections_and_say_the_same() {
    let cases: Value = serde_json::from_str(include_str!("cases.json")).unwrap();
    for (kind, engine) in KINDS.iter().zip(cases["engines"].as_array().unwrap()) {
        let sections = kind.sections().into_iter().map(|section| {
            serde_json::json!([section.name, section.columns, section.controls.len()])
        });
        assert_eq!(engine["panel"], sections.collect::<Value>(), "{}", kind.id);
        let knobs = kind.params.iter().filter(|param| param.options.is_empty());
        for (param, case) in knobs.zip(engine["knobs"].as_array().unwrap()) {
            assert_eq!(case["id"], param.id);
            assert_eq!(case["drawbar"], kind.is_drawbar(param), "{}", param.id);
            for text in case["texts"].as_array().unwrap() {
                let value = text[0].as_f64().unwrap();
                let name = format!("{} {} at {value}", kind.id, param.id);
                assert_eq!(text[1], kind.text(param, value), "{name}");
            }
        }
    }
}

#[test]
fn drum_machines_have_the_same_knobs_and_say_the_same() {
    let cases: Value = serde_json::from_str(include_str!("cases.json")).unwrap();
    let drums = &cases["drums"];
    for kit in KITS {
        let mut kits = drums["kits"].as_array().unwrap().iter();
        let case = kits.find(|case| case["id"] == kit.id).unwrap();
        for control in case["controls"].as_array().unwrap() {
            let pitch = control[0].as_u64().unwrap() as u8;
            let knobs = kit.knobs(pitch).into_iter().map(|knob| knob.id);
            assert_eq!(control[1], serde_json::json!(knobs.collect::<Vec<_>>()));
        }
    }
    // The kick and a hi-hat have all controls between them.
    let knobs = [36, 42].map(|pitch| KITS[0].knobs(pitch)).concat();
    for case in drums["knobs"].as_array().unwrap() {
        let knob = knobs.iter().find(|knob| case["id"] == knob.id).unwrap();
        assert_eq!(case["label"], knob.label);
        assert_eq!(case["step"], knob.step());
        assert_eq!(case["initial"].as_f64().unwrap(), knob.initial);
        for turn in case["turns"].as_array().unwrap() {
            let number = |at: usize| turn[at].as_f64().unwrap();
            let name = format!("{} at {}", knob.id, number(0));
            assert_eq!(knob.amount(number(0)), number(1), "{name}");
            assert_eq!(turn[2], knob.text(number(1)), "{name}");
            assert!((knob.place(number(1)) - number(3)).abs() < 1e-12, "{name}");
        }
    }
}
