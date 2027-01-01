//! Compares the nodes of the player with those of Chromium. `npm run cases:nodes` records them.

use aeon_play::block::{BLOCK, Block};
use aeon_play::nodes::{
    Biquad, DelayLine, LOOP_LATENCY, Oscillator, Overdrive, Shape, Triangle, pan,
};
use aeon_play::resample::resample;
use serde_json::Value;

const RATE: f64 = 48_000.0;

fn recorded() -> Value {
    serde_json::from_str(include_str!("nodes.json")).unwrap()
}

fn samples(value: &Value) -> Vec<f64> {
    let list = value.as_array().unwrap();
    list.iter().map(|x| x.as_f64().unwrap()).collect()
}

/// The same noise as in `tools/write-browser-nodes.ts`
fn noise(frames: usize, seed: u32) -> Vec<f32> {
    let mut state = seed;
    (0..frames)
        .map(|_| {
            state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            ((f64::from(state) / 2_147_483_648.0 - 1.0) * 0.5) as f32
        })
        .collect()
}

/// The largest difference has to stay below a level in decibels.
#[track_caller]
fn alike(name: &str, ours: &[f32], browser: &[f64], limit: f64) {
    assert_eq!(ours.len(), browser.len(), "{name}");
    let pairs = ours.iter().zip(browser);
    let worst = pairs.fold(0.0_f64, |worst, (a, b)| {
        worst.max((f64::from(*a) - b).abs())
    });
    let level = 20.0 * worst.max(1e-12).log10();
    println!("{name}: {level:.1} dBFS");
    assert!(level < limit, "{name} differs by {level:.1} dBFS");
}

#[test]
fn filters_match() {
    for case in recorded()["filters"].as_array().unwrap() {
        let name = case["type"].as_str().unwrap();
        let shape = match name {
            "lowpass" => Shape::LowPass,
            "highpass" => Shape::HighPass,
            "peaking" => Shape::Peaking,
            "lowshelf" => Shape::LowShelf,
            _ => Shape::HighShelf,
        };
        let number = |key: &str| case[key].as_f64().unwrap();
        let mut filter = Biquad::new(shape, RATE);
        filter.tune(number("hz"), number("q"), number("gain"));
        let ours: Vec<f32> = noise(400, 2).iter().map(|x| filter.next(1, *x)).collect();
        alike(name, &ours, &samples(&case["output"]), -130.0);
    }
}

#[test]
fn a_moving_filter_matches() {
    let mut filter = Biquad::new(Shape::LowPass, RATE);
    let ours: Vec<f32> = noise(1200, 2)
        .iter()
        .enumerate()
        .map(|(frame, x)| {
            let share = (frame as f64 / 1000.0).min(1.0);
            filter.tune(
                200.0 * 45.0_f64.powf(share),
                (frame as f64 / 50.0).min(18.0),
                0.0,
            );
            filter.next(0, *x)
        })
        .collect();
    alike("sweep", &ours, &samples(&recorded()["sweep"]), -110.0);
}

#[test]
fn a_decoded_recording_matches() {
    for case in recorded()["recordings"].as_array().unwrap() {
        let from = case["from"].as_f64().unwrap();
        // The file has 16 bits.
        let written = noise(900, 6).into_iter().map(|x| {
            let whole = (f64::from(x) * 32_767.0 + 0.5).floor();
            (whole / 32_768.0) as f32
        });
        let ours = resample(&written.collect::<Vec<_>>(), from, RATE);
        alike(
            &format!("{from} Hz"),
            &ours,
            &samples(&case["output"]),
            -90.0,
        );
    }
}

#[test]
fn the_panner_matches() {
    for case in recorded()["pans"].as_array().unwrap() {
        let mut block = Block::default();
        let stereo = case["channels"] == 2;
        block.left[..32].copy_from_slice(&noise(32, 3));
        block.right[..32].copy_from_slice(&noise(32, if stereo { 4 } else { 3 }));
        block.mono = !stereo;
        pan(&mut block, &[case["pan"].as_f64().unwrap(); BLOCK]);
        alike(
            "left",
            &block.left[..32],
            &samples(&case["output"][0]),
            -130.0,
        );
        alike(
            "right",
            &block.right[..32],
            &samples(&case["output"][1]),
            -130.0,
        );
    }
}

#[test]
fn the_delay_matches() {
    let mut line = DelayLine::new(RATE);
    let mut heard = vec![0.0; LOOP_LATENCY];
    for x in noise(2400, 5) {
        let back = heard[heard.len() - LOOP_LATENCY];
        heard.push(line.read(0.021_337_1 * RATE)[0]);
        line.write([x + back * 0.6; 2]);
    }
    let ours = &heard[LOOP_LATENCY..];
    alike("delay", ours, &samples(&recorded()["delay"]), -110.0);
}

#[test]
fn the_overdrive_matches() {
    let mut drive = Overdrive::default();
    let input = noise(1000, 1);
    let ours: Vec<f32> = input.iter().map(|x| drive.next(x * 2.5)).collect();
    alike(
        "overdrive",
        &ours,
        &samples(&recorded()["overdrive"]),
        -110.0,
    );
}

#[test]
fn the_triangle_matches() {
    let wave = Triangle::shared();
    let ours: Vec<f32> = (0..4000)
        .map(|frame| {
            let since = f64::from(frame) - 100.25;
            if since < 0.0 {
                return 0.0;
            }
            wave.at((since * 440.0 / RATE).fract(), 440.0, RATE)
        })
        .collect();
    alike("triangle", &ours, &samples(&recorded()["triangle"]), -95.0);
}

#[test]
fn an_oscillator_with_a_slide_matches() {
    let mut oscillator = Oscillator::default();
    let mut ours = Vec::new();
    while ours.len() < 2000 {
        let mut block = [0.0; BLOCK];
        let time = ours.len() as f64 / RATE;
        oscillator.render(&mut block, time, 200.25 / RATE, RATE, |since| {
            110.0 * 1.5_f64.powf((since / 0.01).min(1.0))
        });
        ours.extend(block);
    }
    // What differs is a phase that is off by a tiny, steady amount.
    let browser = samples(&recorded()["slide"]);
    alike("slide", &ours[..2000], &browser, -85.0);
}
