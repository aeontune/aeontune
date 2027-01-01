//! Compares the effects with those of the web version. `npm run cases:player` writes the cases.

use aeon_play::block::{BLOCK, Block};
use aeon_play::effects::compressor::{Compressor, Settings};
use aeon_play::effects::reverb::Reverb;
use aeon_play::effects::vocal::{Vocal, VocalSettings};
use aeon_play::effects::width::Width;
use aeon_play::limiter::{Limiter, MASTER_GAIN_DB};
use aeon_play::loudness::{Loudness, Meter, measure};
use aeon_project::VocalScale;
use serde_json::Value;

const RATE: f64 = 48_000.0;
const FRAMES: usize = 190 * BLOCK;

fn random_noise(seed: u32) -> impl FnMut() -> f64 {
    let mut state = seed;
    move || {
        state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        f64::from(state) / 2_147_483_648.0 - 1.0
    }
}

/// The same sounds as in `tools/player-cases.ts`
fn hits() -> Vec<[f32; 2]> {
    let mut noise = random_noise(7);
    (0..FRAMES)
        .map(|frame| {
            let fall = (1.0 - (frame % 6000) as f64 / 2500.0).max(0.0);
            let left = 1.3 * fall * fall * noise();
            [left as f32, (0.9 * fall * fall * noise()) as f32]
        })
        .collect()
}

fn voice() -> Vec<[f32; 2]> {
    let mut noise = random_noise(9);
    let mut phase = 0.0_f64;
    (0..FRAMES)
        .map(|frame| {
            let swing = ((frame as f64 / 5000.0) % 2.0 - 1.0).abs();
            phase += (196.0 + 30.0 * swing) / RATE;
            phase -= phase.floor();
            let hiss = noise();
            let sound = match frame {
                9000..12_000 => 0.2 * hiss,
                12_000..14_000 => 0.0,
                _ => 0.3 * (2.0 * phase - 1.0),
            };
            [sound as f32; 2]
        })
        .collect()
}

fn cases() -> Value {
    serde_json::from_str(include_str!("cases.json")).unwrap()
}

/// Run an effect over a sound and compare the frames that the web version has written.
#[track_caller]
fn same(name: &str, input: &[[f32; 2]], written: &Value, mut process: impl FnMut(&mut Block)) {
    let every = cases()["every"].as_u64().unwrap() as usize;
    let mut output = Vec::with_capacity(FRAMES);
    for frames in input.chunks(BLOCK) {
        let mut block = Block::default();
        block.each(|index, left, right| [*left, *right] = frames[index]);
        process(&mut block);
        output.extend(block.left.into_iter().zip(block.right));
    }
    let mut worst = 0.0_f64;
    for (index, (left, right)) in output.iter().step_by(every).enumerate() {
        for (side, ours) in [left, right].into_iter().enumerate() {
            let web = written[side][index].as_f64().unwrap();
            worst = worst.max((f64::from(*ours) - web).abs());
        }
    }
    let level = 20.0 * worst.max(1e-12).log10();
    println!("{name}: {level:.1} dBFS");
    assert!(level < -120.0, "{name} differs by {level:.1} dBFS");
}

#[test]
fn the_compressor_is_the_same() {
    let mut compressor = Compressor::new(RATE);
    let settings = Settings {
        threshold_db: -24.0,
        ratio: 4.0,
        attack: 0.01,
        release: 0.15,
    };
    let written = Value::Array(vec![cases()["compressor"].clone(); 2]);
    same("compressor", &hits(), &written, |block| {
        let mut change = [0.0; BLOCK];
        compressor.process(&block.left, &block.right, &mut change, settings);
        (block.left, block.right) = (change, change);
    });
}

#[test]
fn the_reverb_is_the_same() {
    let mut reverb = Reverb::new(RATE);
    same("reverb", &hits(), &cases()["reverb"], |block| {
        reverb.process(block, 1.8, 0.5);
    });
}

#[test]
fn the_width_is_the_same() {
    let mut width = Width::new(RATE);
    same("width", &hits(), &cases()["width"], |block| {
        width.process(block, 1.4, 0.6);
    });
}

#[test]
fn the_limiter_is_the_same() {
    let mut limiter = Limiter::new(RATE);
    same("limiter", &hits(), &cases()["limiter"], |block| {
        limiter.process(block, MASTER_GAIN_DB);
    });
}

#[test]
fn the_vocal_processor_is_the_same() {
    let hard = VocalSettings {
        root: 2,
        scale: VocalScale::Minor,
        tune: 100.0,
        speed_ms: 0.0,
        de_ess: 50.0,
        compress: 60.0,
        double: 15.0,
    };
    let soft = VocalSettings {
        root: 0,
        scale: VocalScale::Major,
        tune: 60.0,
        speed_ms: 120.0,
        de_ess: 0.0,
        compress: 0.0,
        double: 0.0,
    };
    for (name, settings) in [("vocalHard", hard), ("vocalSoft", soft)] {
        let mut vocal = Vocal::new(RATE);
        same(name, &voice(), &cases()[name], |block| {
            vocal.process(block, &settings);
        });
    }
}

#[test]
fn a_file_is_as_loud_as_in_the_web_version() {
    let parts = [0.5, 0.0001, 0.02, 0.8, 0.3, 0.5, 0.002];
    let parts = parts.iter().flat_map(|level| {
        let part = hits().into_iter();
        part.map(move |x| x.map(|side| (level * f64::from(side)) as f32))
    });
    for (sound, web) in [hits(), voice(), parts.collect()]
        .iter()
        .zip(cases()["loudness"].as_array().unwrap())
    {
        let sides = [0, 1].map(|side| sound.iter().map(|frame| frame[side]).collect());
        let ours = measure(&sides, RATE, || true).unwrap();
        assert!((ours.integrated - web[0].as_f64().unwrap()).abs() < 1e-9);
        assert!((ours.true_peak - web[1].as_f64().unwrap()).abs() < 1e-9);
    }
    let silent = [vec![0.0; 48_000], vec![0.0; 48_000]];
    let nothing = Loudness {
        integrated: f64::NEG_INFINITY,
        true_peak: f64::NEG_INFINITY,
    };
    assert_eq!(measure(&silent, RATE, || true), Some(nothing));
    assert_eq!(measure(&silent, RATE, || false), None);
}

#[test]
fn the_meter_of_the_output_reads_the_last_three_seconds() {
    let parts = [0.5, 0.0001, 0.02, 0.8, 0.3, 0.5, 0.002];
    let mut meter = Meter::new(RATE);
    assert_eq!(meter.reading(), None);
    let cases = cases();
    for (level, web) in parts.iter().zip(cases["shortTerm"].as_array().unwrap()) {
        let [left, right] = [0, 1].map(|side| -> Vec<f32> {
            let part = hits().into_iter();
            part.map(|x| (level * f64::from(x[side])) as f32).collect()
        });
        for (left, right) in left.chunks(128).zip(right.chunks(128)) {
            meter.add(left, right, 1.0);
        }
        let reading = meter.reading().unwrap();
        assert!((reading.short_term - web.as_f64().unwrap()).abs() < 1e-9);
        assert_eq!(reading.reduction, 0.0);
    }
    // The work of the limiter is seen for a second.
    let step = [0.0; 4800];
    let mut pressed = |gain: f64| {
        meter.add(&step, &step, gain);
        meter.reading().unwrap().reduction
    };
    let half = 20.0 * 0.5_f64.log10();
    // The sound before ended in the middle of a step.
    pressed(0.5);
    let seen: Vec<bool> = (0..12).map(|_| pressed(1.0) == half).collect();
    assert!(seen[..9].iter().all(|seen| *seen) && !seen[11]);
    meter.reset();
    assert_eq!(meter.reading(), None);
}
