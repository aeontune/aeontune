//! The lanes of tracks and groups against `client/lane-values.ts`. See `tools/player-cases.ts`.

use aeon_play::lane_panel::LaneOwner;
use aeon_project::{Group, Track};
use serde_json::Value;

/// The player has no Turso yet, so it knows only the lanes that every bass has.
fn known<'a>(list: &'a Value, key: &str) -> Vec<&'a Value> {
    let known = |item: &&Value| !item[key].as_str().unwrap().starts_with("turso.");
    list.as_array().unwrap().iter().filter(known).collect()
}

/// The point before the lane starts is no case, as the web version adds it elsewhere.
const PLACES: [f64; 3] = [1000.0, 2000.0, 7000.0];

#[test]
fn lanes_have_the_same_names_and_values() {
    let cases: Value = serde_json::from_str(include_str!("cases.json")).unwrap();
    for case in cases["lanes"].as_array().unwrap() {
        let (track, group): (Track, Group);
        let owner = if case["owner"].get("channel").is_some() {
            track = serde_json::from_value(case["owner"].clone()).unwrap();
            LaneOwner::Track(&track)
        } else {
            group = serde_json::from_value(case["owner"].clone()).unwrap();
            LaneOwner::Group(&group)
        };
        let lanes = known(&case["lanes"], "lane");
        let names: Vec<_> = lanes
            .iter()
            .map(|lane| lane["lane"].as_str().unwrap())
            .collect();
        assert_eq!(owner.lanes(), names, "{}", case["owner"]["name"]);
        for lane in lanes {
            let name = lane["lane"].as_str().unwrap();
            assert_eq!(
                owner.control_name(name).as_deref(),
                lane["name"].as_str(),
                "{name}"
            );
            assert_eq!(
                owner.steps(name).map(u64::from),
                lane["steps"].as_u64(),
                "{name}"
            );
            if let Some(texts) = lane["texts"].as_array() {
                for (text, at) in texts.iter().zip([0.0, 0.3, 0.5, 1.0]) {
                    assert_eq!(*text, owner.text(name, at), "{name} at {at}");
                }
            }
            for (place, wanted) in lane["at"].as_array().into_iter().flatten().enumerate() {
                let first = f64::from(owner.points(name)[0].tick);
                if PLACES[place] < first {
                    continue;
                }
                let value = owner.at(name, PLACES[place]);
                assert!(
                    (value - wanted.as_f64().unwrap()).abs() < 1e-6,
                    "{name}: {value}"
                );
            }
            let back = owner.values(name, &owner.positions(name));
            for (back, point) in back.iter().zip(owner.points(name)) {
                assert!((back.value - point.value).abs() < 1e-5, "{name}");
            }
        }
        let choices = owner.choices();
        let wanted = known(&case["choices"], "value");
        assert_eq!(choices.len(), wanted.len());
        for (choice, wanted) in choices.iter().zip(wanted) {
            assert_eq!(wanted["value"], choice.lane);
            assert_eq!(wanted["marked"], choice.drawn, "{}", choice.lane);
            assert_eq!(wanted.get("group").and_then(Value::as_str), choice.group);
        }
    }
}

#[test]
fn a_lane_starts_from_its_control_and_says_what_it_shows() {
    let json = include_str!("mixer-song.json");
    let song = aeon_project::parse(json).unwrap();
    let owner = LaneOwner::Track(&song.tracks[0]);
    assert_eq!(owner.base("volume"), song.tracks[0].gain);
    assert_eq!(owner.at("volume", 500.0), song.tracks[0].gain);
    assert_eq!((owner.base("pan"), owner.base("velocity")), (0.5, 0.5));
    assert_eq!(owner.text("pan", 0.5), "Center");
    assert_eq!(owner.text("volume", 1.0), "0.0 dB");
    assert_eq!(owner.text("cutoff", 0.3), "30%");
    assert_eq!(owner.menu_name("cutoff"), "Filter cutoff");
    assert_eq!(owner.knob_name("cutoff"), "Cutoff");
    assert_eq!(owner.plain_name("lowCut"), "low cut");
}
