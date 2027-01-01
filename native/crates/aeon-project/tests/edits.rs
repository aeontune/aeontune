//! Applies the random chains of edits from `tools/edit-cases.ts` and compares what came of each

use aeon_project::{Change, History, Project, compile, validate};
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::sync::Arc;

/// As `hashOf` in the tool: FNV-1a over the fields in their order by name
fn hash_of(value: &Value, hash: u32) -> u32 {
    fn bytes(hash: u32, bytes: &[u8]) -> u32 {
        bytes.iter().fold(hash, |hash, byte| {
            (hash ^ u32::from(*byte)).wrapping_mul(0x0100_0193)
        })
    }
    let text = |hash, text: &str| bytes(bytes(bytes(hash, &[6]), text.as_bytes()), &[0]);
    match value {
        Value::Array(items) => {
            let hash = items.iter().fold(bytes(hash, &[1]), |x, y| hash_of(y, x));
            bytes(hash, &[2])
        }
        Value::Object(fields) => {
            let mut sorted: Vec<_> = fields.iter().collect();
            sorted.sort_by_key(|(key, _)| *key);
            let hash = sorted
                .into_iter()
                .fold(bytes(hash, &[3]), |hash, (key, item)| {
                    hash_of(item, text(hash, key))
                });
            bytes(hash, &[4])
        }
        Value::Number(number) => bytes(bytes(hash, &[5]), &number.as_f64().unwrap().to_be_bytes()),
        Value::String(word) => text(hash, word),
        Value::Null => bytes(hash, &[7]),
        Value::Bool(true) => bytes(hash, &[8]),
        Value::Bool(false) => bytes(hash, &[9]),
    }
}

fn parts(project: &Project) -> BTreeMap<String, u32> {
    let Value::Object(fields) = serde_json::to_value(project).unwrap() else {
        panic!("a project is an object");
    };
    fields
        .iter()
        .map(|(key, part)| (key.clone(), hash_of(part, 0x811c_9dc5)))
        .collect()
}

/// The web version has the type among the fields of an edit.
fn change(edit: &Value) -> Change {
    let mut fields = edit.as_object().unwrap().clone();
    let kind = fields.remove("type").unwrap();
    serde_json::from_value(json!({ kind.as_str().unwrap(): fields })).unwrap()
}

/// What the locked tracks play, by their ID
fn locked_music(project: &Project) -> BTreeMap<String, Value> {
    let played = compile(project).tracks;
    let tracks = project.tracks.iter().zip(played);
    tracks
        .filter(|(track, _)| track.locked)
        .map(|(track, played)| {
            let sound = (&track.patch, &track.automation, track.gain, track.pan);
            (track.id.clone(), json!([sound, played.notes, played.audio]))
        })
        .collect()
}

#[test]
fn chains_of_edits_give_the_same_projects() {
    let chains: Value = serde_json::from_str(include_str!("edits.json")).unwrap();
    for (number, chain) in chains.as_array().unwrap().iter().enumerate() {
        let mut history = History::new(validate(&chain["song"]).unwrap());
        let mut expected = parts(history.current());
        for (at, step) in chain["steps"].as_array().unwrap().iter().enumerate() {
            let edit = &step["edit"];
            let about = format!("chain {number}, step {at}: {edit}");
            let before = Arc::clone(history.current());
            let result = match edit.as_str() {
                Some("undo") => history.undo(),
                Some(_) => history.redo(),
                None => history.commit(change(edit)),
            };
            let after = history.current();
            let error = result.err().map(|refused| refused.to_string());
            assert_eq!(error.as_deref(), step["refused"].as_str(), "{about}");
            if error.is_some() {
                assert!(Arc::ptr_eq(&before, after), "{about}");
                continue;
            }
            for (part, hash) in step["parts"].as_object().unwrap() {
                match hash.as_u64().unwrap() {
                    0 => drop(expected.remove(part)),
                    hash => drop(expected.insert(part.clone(), hash as u32)),
                }
            }
            let answer = parts(after);
            let wrong: Vec<&String> = expected
                .keys()
                .chain(answer.keys())
                .filter(|part| expected.get(*part) != answer.get(*part))
                .collect();
            assert!(
                wrong.is_empty(),
                "{about}\n  {wrong:?} differ\n  before: {}\n  after: {}",
                serde_json::to_string(&*before).unwrap(),
                serde_json::to_string(&**after).unwrap(),
            );
            // Nothing but the end of the song and time itself changes what a locked track plays.
            if edit.is_object() && edit["type"] != "set-song-end" {
                let music = locked_music(after);
                for (track, before) in locked_music(&before) {
                    if let Some(after) = music.get(&track) {
                        assert_eq!(*after, before, "{about}");
                    }
                }
            }
        }
    }
}

#[test]
fn the_steps_of_a_history_share_the_patterns_that_are_the_same() {
    let chains: Value = serde_json::from_str(include_str!("edits.json")).unwrap();
    let mut history = History::new(validate(&chains[1]["song"]).unwrap());
    let before = Arc::clone(history.current());
    let edit = json!({
        "type": "edit-notes", "clipId": "c4", "source": "user",
        "changes": [{ "type": "update", "noteId": "b1", "fields": { "velocity": 1 } }],
    });
    history.commit(change(&edit)).unwrap();
    let patterns = before.patterns.iter().zip(&history.current().patterns);
    let changed: Vec<&str> = patterns
        .filter(|(before, after)| !Arc::ptr_eq(before, after))
        .map(|(before, _)| before.id.as_str())
        .collect();
    assert_eq!(changed, ["beat"]);
    // An edit that was made for another revision is refused.
    let old = aeon_project::apply(history.current(), before.revision_id, change(&edit));
    assert_eq!(old.unwrap_err().0, "Project revision conflict");
}
