//! Tests that every instrument has to pass outside of a browser. `tests/sound.rs` of each calls
//! them. `client/engines/parity.ts` plays the same notes in WebAssembly and reads the same file of
//! hashes, so the two builds cannot differ in a single bit.

use aeon_dsp::{Instrument, Note};
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;
use std::fmt::Write;

pub const RATE: f64 = 48_000.0;

/// Counts what each thread allocates
struct Counter;
thread_local!(static ALLOCATIONS: Cell<usize> = const { Cell::new(0) });
unsafe impl GlobalAlloc for Counter {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        let _ = ALLOCATIONS.try_with(|count| count.set(count.get() + 1));
        unsafe { System.alloc(layout) }
    }
    unsafe fn dealloc(&self, memory: *mut u8, layout: Layout) {
        unsafe { System.dealloc(memory, layout) }
    }
}
#[global_allocator]
static COUNTER: Counter = Counter;

pub fn note(start: f64, end: f64, pitch: f64, velocity: f64) -> Note {
    Note {
        id: 0,
        start,
        end,
        pitch,
        velocity,
        slide_from: None,
        beat: None,
    }
}

pub fn render<T: Instrument>(
    synth: &mut T,
    from: f64,
    seconds: f64,
    mut sink: impl FnMut(&[f32], &[f32]),
) {
    let (mut left, mut right) = ([0.0; 128], [0.0; 128]);
    for block in 0..(seconds * RATE / 128.0) as usize {
        let time = from + (block * 128) as f64 / RATE;
        synth.render(&mut left, &mut right, time);
        sink(&left, &right);
    }
}

pub fn peak<T: Instrument>(synth: &mut T, from: f64, seconds: f64) -> f32 {
    let mut most: f32 = 0.0;
    render(synth, from, seconds, |left, right| {
        for x in left.iter().chain(right) {
            assert!(x.is_finite());
            most = most.max(x.abs());
        }
    });
    most
}

/// Every program gives the samples whose hashes are in the file, as WebAssembly does.
pub fn plays_as_webassembly_does<T: Instrument>(file: &str) {
    let mut hashes = String::new();
    for program in T::PROGRAMS {
        let mut synth = T::new(RATE, 120.0);
        for &(index, value) in program.values {
            synth.set_param(index, value);
        }
        synth.add(Note {
            beat: Some(5.0),
            ..note(0.0, 0.55, 45.0, 0.8)
        });
        synth.add(Note {
            slide_from: Some(45.0),
            beat: Some(6.0),
            ..note(0.5, 1.0, 48.0, 0.5)
        });
        // FNV-1a over the samples
        let mut hash: u32 = 0x811c_9dc5;
        render(&mut synth, 0.0, 1.5, |left, right| {
            for (l, r) in left.iter().zip(right) {
                for x in [l, r] {
                    hash = (hash ^ x.to_bits()).wrapping_mul(0x0100_0193);
                }
            }
        });
        writeln!(hashes, "{} {hash:08x}", program.id).unwrap();
    }
    // Set after a wanted change of the sound, and say in the PR that it changes.
    if std::env::var_os("WRITE_HASHES").is_some() {
        std::fs::write(file, &hashes).unwrap();
    }
    assert_eq!(std::fs::read_to_string(file).unwrap(), hashes);
}

/// A key without an end sounds until `release`, and then all of it fades within `tail` seconds.
/// The values have to make a sound that lasts, in a mode with several voices.
pub fn holds_a_key_until_it_is_released<T: Instrument>(values: &[(usize, f64)], tail: f64) {
    let mut synth = T::new(RATE, 120.0);
    for &(index, value) in values {
        synth.set_param(index, value);
    }
    synth.add(Note {
        id: 7,
        ..note(0.0, f64::INFINITY, 57.0, 1.0)
    });
    assert!(peak(&mut synth, 0.0, 5.0) > 0.02);
    assert!(!synth.finished());
    synth.release(8, 5.0);
    assert!(
        peak(&mut synth, 5.0, 1.0) > 0.02,
        "another key does not end it"
    );
    synth.release(7, 6.0);
    peak(&mut synth, 6.0, tail);
    assert!(synth.finished());
    assert_eq!(peak(&mut synth, 6.0 + tail, 0.1), 0.0);
}

/// `voices` is more than the instrument plays at once.
pub fn allocates_nothing_while_it_plays<T: Instrument>(voices: usize) {
    let mut synth = T::new(RATE, 120.0);
    T::prepare();
    let before = ALLOCATIONS.get();
    for program in T::PROGRAMS {
        for (index, param) in T::PARAMS.iter().enumerate() {
            synth.set_param(index, param.initial);
        }
        for &(index, value) in program.values {
            synth.set_param(index, value);
        }
        for voice in 0..voices {
            synth.add(note(0.0, 0.1, 40.0 + voice as f64, 1.0));
        }
        render(&mut synth, 0.0, 0.2, |_, _| {});
        synth.silence();
        render(&mut synth, 0.0, 0.05, |_, _| {});
    }
    assert_eq!(ALLOCATIONS.get(), before);
}

/// Nothing that a host can send makes a sample that is not a number or passes `loudest`.
pub fn survives_any_controls_notes_and_tempo<T: Instrument>(loudest: f32) {
    let mut seed: u32 = 20_270_101;
    let mut next = move || {
        seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        f64::from(seed >> 8) / f64::from(1 << 24)
    };
    let mut synth = T::new(44_100.0, f64::NAN);
    for round in 0..300 {
        for (index, param) in T::PARAMS.iter().enumerate() {
            let value = param.min + next() * (param.max - param.min);
            synth.set_param(index, if next() < 0.02 { f64::NAN } else { value });
        }
        synth.set_param(T::PARAMS.len() + round, 1.0);
        synth.set_bpm(next() * 400.0);
        let time = f64::from(round as u32);
        for _ in 0..12 {
            let start = time + next() * 0.1;
            let mut note = note(
                start,
                start + next() * 0.2 - 0.02,
                next() * 160.0 - 16.0,
                next(),
            );
            note.slide_from = (next() < 0.3).then(|| next() * 127.0);
            note.beat = (next() < 0.5).then(|| next() * 64.0 - 8.0);
            synth.add(note);
        }
        assert!(peak(&mut synth, time, 0.2) <= loudest, "round {round}");
    }
}
