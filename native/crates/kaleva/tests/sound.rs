use aeon_drums::{DrumKit, Shape};
use kaleva::Kaleva;
use std::fmt::Write;

const RATE: f64 = 44_100.0;

/// The samples of a recording of the studio, which is mono with 16 bits
fn recording(id: &str) -> Vec<f32> {
    let path = format!(
        "{}/../../../client/samples/909/{id}.wav",
        env!("CARGO_MANIFEST_DIR")
    );
    let bytes = std::fs::read(path).unwrap();
    let mut at = 12;
    while &bytes[at..at + 4] != b"data" {
        let size = u32::from_le_bytes(bytes[at + 4..at + 8].try_into().unwrap()) as usize;
        at += 8 + size + size % 2;
    }
    let size = u32::from_le_bytes(bytes[at + 4..at + 8].try_into().unwrap()) as usize;
    bytes[at + 8..at + 8 + size]
        .as_chunks()
        .0
        .iter()
        .map(|&pair| f32::from(i16::from_le_bytes(pair)) / 32_768.0)
        .collect()
}

fn kit() -> Kaleva {
    let mut kit = Kaleva::new(RATE);
    for (sound, known) in Kaleva::SOUNDS.iter().enumerate() {
        kit.record(sound, &recording(known.id));
    }
    kit
}

/// The shapes of `hashes` in `client/engines/kaleva/parity.test.ts`
const SHAPES: [Shape; 4] = [
    Shape {
        tune: 5.0,
        length: 1.0,
        body: 0.0,
        fall: 1.0,
        tone: 0.0,
    },
    Shape {
        tune: -7.0,
        length: 0.5,
        body: 6.0,
        fall: 2.0,
        tone: 4.0,
    },
    Shape {
        tune: 3.0,
        length: 2.5,
        body: -4.0,
        fall: 0.5,
        tone: -6.0,
    },
    Shape {
        tune: 0.0,
        length: 1.0,
        body: 6.0,
        fall: 1.0,
        tone: 8.0,
    },
];

#[test]
fn renders_every_shape_as_webassembly_does() {
    let mut kit = kit();
    let mut hashes = String::new();
    for (sound, known) in Kaleva::SOUNDS.iter().enumerate() {
        for (number, shape) in SHAPES.iter().enumerate() {
            // FNV-1a over the samples
            let hash = kit
                .render(sound, shape)
                .iter()
                .fold(0x811c_9dc5_u32, |hash, x| {
                    (hash ^ x.to_bits()).wrapping_mul(0x0100_0193)
                });
            writeln!(hashes, "{} {number} {hash:08x}", known.id).unwrap();
        }
    }
    let file = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/hashes.txt");
    // Set after a wanted change of the sound, and say in the PR that it changes.
    if std::env::var_os("WRITE_HASHES").is_some() {
        std::fs::write(file, &hashes).unwrap();
    }
    assert_eq!(std::fs::read_to_string(file).unwrap(), hashes);
}

#[test]
fn leaves_a_recording_as_it_is_without_a_shape() {
    let mut kit = kit();
    for (sound, known) in Kaleva::SOUNDS.iter().enumerate() {
        assert!(kit.render(sound, &Shape::default()) == recording(known.id));
    }
}

#[test]
fn survives_shapes_and_sounds_that_make_no_sense() {
    let mut kit = Kaleva::new(RATE);
    assert!(kit.render(0, &SHAPES[0]).is_empty(), "nothing is recorded");
    for sound in 0..Kaleva::SOUNDS.len() {
        for samples in [&[][..], &[0.5][..], &[0.0; 300][..]] {
            kit.record(sound, samples);
            for shape in &SHAPES {
                let samples = kit.render(sound, shape);
                assert!(samples.iter().all(|x| x.is_finite()), "{sound} {shape:?}");
            }
        }
        let bad = Shape {
            length: 0.0,
            ..Shape::default()
        };
        assert_eq!(kit.render(sound, &bad).len(), 300);
    }
    kit.record(99, &[1.0]);
    assert!(kit.render(99, &SHAPES[0]).is_empty());
}
