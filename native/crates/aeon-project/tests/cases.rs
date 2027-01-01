//! Asks the model what `tools/project-cases.ts` asked the TypeScript, and compares the answers

use aeon_project::{
    Arpeggio, Arrangement, Direction, LoopPlace, PlayedNote, Point, Project, Switches, Take,
    arpeggiate, automation_value, compile, holds_at, line_points, midi_file, move_point,
    pan_of_lane, parse, put_point, record_lane, record_steps, silences, simplify_lane,
    stepped_value, sung_lyrics, validate,
};
use serde::Serialize;
use serde_json::{Value, json};
use std::io::{Cursor, Read};

fn cases() -> Value {
    serde_json::from_str(include_str!("cases.json")).unwrap()
}

/// Numbers are equal by their value, so 1 and 1.0 are. A power may differ in its last bits.
fn same(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(a), Value::Number(b)) => {
            let (a, b) = (a.as_f64().unwrap(), b.as_f64().unwrap());
            a == b || (a - b).abs() <= 1e-15 * a.abs().max(b.abs())
        }
        (Value::Array(a), Value::Array(b)) => {
            a.len() == b.len() && a.iter().zip(b).all(|(a, b)| same(a, b))
        }
        (Value::Object(a), Value::Object(b)) => {
            a.len() == b.len()
                && a.iter()
                    .all(|(key, value)| b.get(key).is_some_and(|other| same(value, other)))
        }
        _ => a == b,
    }
}

fn check(answer: &impl Serialize, expected: &Value, about: &str) {
    let answer = serde_json::to_value(answer).unwrap();
    assert!(
        same(&answer, expected),
        "{about}\n  Rust:       {answer}\n  TypeScript: {expected}"
    );
}

fn child<'a>(parent: &'a mut Value, key: &str) -> &'a mut Value {
    match parent {
        Value::Array(items) => {
            let place: usize = key.parse().unwrap();
            if place == items.len() {
                items.push(Value::Null);
            }
            &mut items[place]
        }
        Value::Object(fields) => fields.entry(key).or_insert(Value::Null),
        _ => panic!("nothing holds {key}"),
    }
}

fn apply(project: &mut Value, change: &Value) {
    let path = change["path"].as_str().unwrap();
    if change.get("remove").is_some() {
        let (parent, key) = path.rsplit_once('/').unwrap_or(("", path));
        let parent = parent
            .split('/')
            .filter(|key| !key.is_empty())
            .fold(project, child);
        match parent {
            Value::Array(items) => drop(items.remove(key.parse().unwrap())),
            Value::Object(fields) => drop(fields.remove(key)),
            _ => panic!("nothing holds {key}"),
        }
        return;
    }
    let value = match change.get("copies") {
        Some(copies) => vec![change["of"].clone(); copies.as_u64().unwrap() as usize].into(),
        None => change["value"].clone(),
    };
    let place = if path.is_empty() {
        project
    } else {
        path.split('/').fold(project, child)
    };
    *place = value;
}

/// The answer for the song as it is, with the parts that differ for a case
fn with_parts(answer: &Value, parts: &Value) -> Value {
    let mut answer = answer.clone();
    let fields = answer.as_object_mut().unwrap();
    for (key, part) in parts.as_object().unwrap() {
        if part.is_null() {
            fields.remove(key);
        } else {
            fields.insert(key.clone(), part.clone());
        }
    }
    answer
}

#[test]
fn a_song_with_every_part_is_read_and_written_out() {
    let cases = cases();
    let project = validate(&cases["song"]).unwrap();
    check(&project, &cases["project"], "project");
    check(&compile(&project), &cases["compiled"], "compiled");
    // What was read once comes back as it is.
    let json = serde_json::to_string(&project).unwrap();
    assert_eq!(parse(&json).unwrap(), project);
}

#[test]
fn changed_songs_are_kept_or_refused_as_on_the_web() {
    let cases = cases();
    for case in cases["cases"].as_array().unwrap() {
        let mut song = cases["song"].clone();
        for change in case["changes"].as_array().unwrap() {
            apply(&mut song, change);
        }
        let about = case["changes"].to_string();
        match (validate(&song), case["error"].as_str()) {
            (Err(error), Some(expected)) => assert_eq!(error.to_string(), expected, "{about}"),
            (Ok(project), None) => {
                let expected = with_parts(&cases["project"], &case["project"]);
                check(&project, &expected, &about);
                let expected = with_parts(&cases["compiled"], &case["compiled"]);
                check(&compile(&project), &expected, &about);
            }
            (Err(error), None) => panic!("{about}\n  Rust refuses it: {error}"),
            (Ok(_), Some(error)) => panic!("{about}\n  only TypeScript refuses it: {error}"),
        }
    }
}

fn example(name: &str) -> Project {
    let songs = concat!(env!("CARGO_MANIFEST_DIR"), "/../../../examples/songs");
    let file = std::fs::read(format!("{songs}/{name}.aeon")).unwrap();
    let mut archive = zip::ZipArchive::new(Cursor::new(file)).unwrap();
    let mut json = String::new();
    archive
        .by_name("project.json")
        .unwrap()
        .read_to_string(&mut json)
        .unwrap();
    parse(&json).unwrap()
}

/// As `noteHash` in the tool
fn note_hash(notes: &[PlayedNote]) -> u32 {
    notes.iter().fold(0x811c_9dc5, |hash, note| {
        [
            note.tick,
            note.duration,
            note.pitch.into(),
            note.velocity.into(),
            note.slide_from.unwrap_or(255).into(),
            note.slide.into(),
        ]
        .iter()
        .fold(hash, |hash: u32, value| {
            (hash ^ value).wrapping_mul(0x0100_0193)
        })
    })
}

#[test]
fn the_example_songs_give_the_same_notes() {
    for song in cases()["examples"].as_array().unwrap() {
        let name = song["name"].as_str().unwrap();
        let Arrangement {
            title,
            duration,
            sections,
            tracks,
            ..
        } = compile(&example(name));
        let hash = midi_file(&example(name))
            .iter()
            .fold(0x811c_9dc5, |hash: u32, byte| {
                (hash ^ u32::from(*byte)).wrapping_mul(0x0100_0193)
            });
        let tracks: Vec<Value> = tracks
            .iter()
            .map(|track| {
                let notes = &track.notes;
                json!({ "id": track.id, "notes": notes.len(), "hash": note_hash(notes) })
            })
            .collect();
        let answer = json!({
            "name": name,
            "title": title,
            "duration": duration,
            "midi": hash,
            "sections": sections.len(),
            "tracks": tracks,
        });
        check(&answer, song, name);
    }
}

fn points(value: &Value) -> Vec<Point> {
    let point = |point: &Value| Point {
        tick: point["tick"].as_u64().unwrap() as u32,
        value: point["value"].as_f64().unwrap(),
        hold: point.get("hold").is_some(),
    };
    value.as_array().unwrap().iter().map(point).collect()
}

#[test]
fn lanes_have_the_same_values() {
    for lane in cases()["lanes"].as_array().unwrap() {
        let points = points(&lane["points"]);
        check(&line_points(&points), &lane["lines"], "lines");
        for at in lane["at"].as_array().unwrap() {
            let tick = at["tick"].as_f64().unwrap();
            let answer = json!({
                "tick": tick,
                "value": automation_value(&points, tick, 0.6),
                "stepped": stepped_value(&points, tick, 0.6),
                "holds": holds_at(&points, tick),
            });
            check(&answer, at, "value of a lane");
        }
    }
}

fn same_points(points: &[Point], wanted: &Value, what: &str) {
    let wanted = self::points(wanted);
    assert_eq!(points.len(), wanted.len(), "{what}: {points:?}");
    for (point, wanted) in points.iter().zip(wanted) {
        let same = (point.tick, point.hold) == (wanted.tick, wanted.hold);
        let near = (point.value - wanted.value).abs() < 1e-8;
        assert!(same && near, "{what}: {point:?} for {wanted:?}");
    }
}

#[test]
fn lanes_are_drawn_and_recorded_the_same_way() {
    let cases = &cases()["laneEdits"];
    let list = |value: &Value| value.as_array().unwrap().clone();
    let number = |value: &Value| value.as_f64().unwrap();
    let (lane, line) = (points(&cases["lane"]), points(&cases["line"]));
    for case in list(&cases["moves"]) {
        let (index, tick) = (
            number(&case["index"]) as usize,
            number(&case["tick"]) as i64,
        );
        let moved = move_point(&lane, index, (tick, 0.5), 1920);
        same_points(&moved, &case["points"], "a moved point");
    }
    for (case, tick) in list(&cases["put"]).iter().zip([0, 5, 960, 1919]) {
        let point = Point {
            tick,
            value: 0.3,
            hold: false,
        };
        same_points(&put_point(&lane, point), case, "a new point");
    }
    for case in list(&cases["simple"]) {
        let simple = simplify_lane(&line, number(&case["by"]));
        same_points(&simple, &case["points"], "a thinned lane");
    }
    for case in list(&cases["pans"]) {
        assert_eq!(pan_of_lane(number(&case[0])), number(&case[1]));
    }
    let place = |value: &Value| LoopPlace {
        cycle: number(&value["cycle"]) as u64,
        tick: number(&value["tick"]) as u32,
    };
    for case in list(&cases["recorded"]) {
        let lane = points(&case["lane"]);
        let samples: Vec<_> = list(&case["samples"])
            .iter()
            .map(|sample| (place(sample), number(&sample["value"])))
            .collect();
        let range = [&case["range"]["start"], &case["range"]["end"]].map(|x| number(x) as u32);
        let take = Take {
            start: range[0],
            end: range[1],
            duration: 1920,
            base: 0.6,
            ramp: 60,
        };
        let recorded = record_lane(&lane, &samples, place(&case["end"]), &take);
        same_points(&recorded, &case["lines"], "a recorded lane");
        let steps = record_steps(&lane, &samples, 120, take.end);
        same_points(&steps, &case["steps"], "a recorded switch");
    }
}

fn notes(value: &Value) -> Vec<PlayedNote> {
    let number = |note: &Value, key: &str| note[key].as_u64().unwrap_or(0) as u32;
    let note = |note: &Value| PlayedNote {
        tick: number(note, "tick"),
        duration: number(note, "duration"),
        pitch: number(note, "pitch") as u8,
        velocity: number(note, "velocity") as u8,
        lyric: note["lyric"].as_str().map(Into::into),
        ..Default::default()
    };
    value.as_array().unwrap().iter().map(note).collect()
}

#[test]
fn arpeggios_play_the_same_steps() {
    for case in cases()["arpeggios"].as_array().unwrap() {
        let settings = &case["arpeggio"];
        let arpeggio = Arpeggio {
            direction: match settings["direction"].as_str().unwrap() {
                "up" => Direction::Up,
                "down" => Direction::Down,
                "up-down" => Direction::UpDown,
                _ => Direction::Random,
            },
            division: settings["division"].as_u64().unwrap() as u32,
            octaves: settings["octaves"].as_u64().unwrap() as u32,
            gate: settings["gate"].as_f64().unwrap(),
            seed: settings["seed"].as_u64().unwrap() as u32,
        };
        let [start, end] = ["start", "end"].map(|key| case[key].as_u64().unwrap() as u32);
        let steps = arpeggiate(&notes(&case["notes"]), 480, start, end, arpeggio);
        check(&steps, &case["steps"], &settings.to_string());
    }
}

#[test]
fn mute_and_solo_silence_the_same_channels() {
    for (bits, expected) in cases()["switches"].as_array().unwrap().iter().enumerate() {
        let channel = |index: usize, group| Switches {
            muted: bits >> (index * 2) & 1 == 1,
            solo: bits >> (index * 2 + 1) & 1 == 1,
            group,
        };
        let tracks = [channel(0, Some(0)), channel(1, Some(0)), channel(2, None)];
        let silent = silences(&tracks, &[channel(3, None)]);
        let answer: String = [silent.tracks, silent.groups, silent.unheard]
            .concat()
            .iter()
            .map(|silent| if *silent { '1' } else { '0' })
            .collect();
        assert_eq!(
            expected.as_str(),
            Some(answer.as_str()),
            "switches {bits:b}"
        );
    }
}

#[test]
fn words_reach_the_notes_that_say_them() {
    let words = &cases()["words"];
    let sung: Vec<Value> = sung_lyrics(&notes(&words["notes"]))
        .iter()
        .map(|(tick, sung)| json!({ "tick": tick, "word": &*sung.word, "part": sung.part }))
        .collect();
    check(&sung, &words["sung"], "words");
}

#[test]
fn midi_files_have_the_same_bytes() {
    let cases = cases();
    for case in cases["midi"].as_array().unwrap() {
        let mut song = cases["song"].clone();
        for change in case["changes"].as_array().unwrap() {
            apply(&mut song, change);
        }
        let file = midi_file(&validate(&song).unwrap());
        let file: String = file.iter().map(|byte| format!("{byte:02x}")).collect();
        assert_eq!(case["file"], file, "{}", case["changes"]);
    }
}
