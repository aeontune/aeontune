//! Opens the archives of `tools/file-cases.ts`, which the web version has opened or refused.

use aeon_files::read;
use serde_json::Value;
use std::io::{Cursor, Error};

fn bytes(hex: &str) -> Vec<u8> {
    let (pairs, _) = hex.as_bytes().as_chunks::<2>();
    let pairs = pairs.iter().map(|pair| std::str::from_utf8(pair).unwrap());
    pairs
        .map(|pair| u8::from_str_radix(pair, 16).unwrap())
        .collect()
}

#[test]
fn files_open_as_in_the_web_version() {
    let cases: Value = serde_json::from_str(include_str!("cases.json")).unwrap();
    let cases = cases.as_array().unwrap();
    assert!(cases.len() > 20);
    for case in cases {
        let name = case["name"].as_str().unwrap();
        let file = Cursor::new(bytes(case["file"].as_str().unwrap()));
        let answer = match read(file, |error: Error| panic!("{name}: {error}")) {
            Ok(mut file) => {
                let mut sounds = Vec::new();
                let take = |hash: &str, _| {
                    sounds.push(hash.to_string());
                    Ok(())
                };
                file.sounds(|_| true, take).unwrap();
                serde_json::json!({ "title": file.project.title, "sounds": sounds })
            }
            Err(error) => serde_json::json!({ "error": error }),
        };
        assert_eq!(answer, case["answer"], "{name}");
    }
}
