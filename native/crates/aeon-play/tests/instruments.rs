//! Compares what the player says of each instrument with the engines of the web version.
//! `npm run cases:player` writes the cases.

use aeon_play::instruments::KINDS;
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
