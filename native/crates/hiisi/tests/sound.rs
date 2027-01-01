use aeon_dsp::{Instrument, Note};
use aeon_testing::{RATE, note, peak};
use hiisi::{Hiisi, Line};

#[test]
fn plays_every_program_as_webassembly_does() {
    aeon_testing::plays_as_webassembly_does::<Hiisi>(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/tests/hashes.txt"
    ));
}

/// A key that is held dies away by itself, so the test of the other instruments does not fit.
#[test]
fn holds_a_key_until_it_is_released() {
    let mut synth = Hiisi::new(RATE, 120.0);
    synth.add(Note {
        id: 7,
        ..note(0.0, f64::INFINITY, 57.0, 0.5)
    });
    assert!(peak(&mut synth, 0.0, 1.0) > 0.02);
    synth.release(8, 1.0);
    assert!(
        peak(&mut synth, 1.0, 0.5) > 0.02,
        "another key does not end it"
    );
    synth.release(7, 1.5);
    peak(&mut synth, 1.5, 0.1);
    assert!(synth.finished());
    assert_eq!(peak(&mut synth, 1.6, 0.1), 0.0);
}

#[test]
fn allocates_nothing_while_it_plays() {
    aeon_testing::allocates_nothing_while_it_plays::<Hiisi>(200);
}

/// An accented square in the top octaves peaks near 16 at full resonance, in TypeScript too.
#[test]
fn survives_any_controls_notes_and_tempo() {
    aeon_testing::survives_any_controls_notes_and_tempo::<Hiisi>(20.0);
}

#[test]
fn takes_an_accent_from_the_velocity_and_a_slide_from_a_legato_note() {
    let sound = |fill: &dyn Fn(&mut Hiisi)| {
        let mut synth = Hiisi::new(RATE, 120.0);
        fill(&mut synth);
        let mut all = vec![];
        aeon_testing::render(&mut synth, 0.0, 1.0, |left, _| all.extend_from_slice(left));
        all
    };
    let line = |start, pitch, accent, slide| Line {
        id: 0,
        start,
        end: start + 0.25,
        pitch,
        accent,
        slide,
        level: 1.0,
    };
    let keys = sound(&|synth| {
        synth.add(note(0.0, 0.25, 40.0, 110.0 / 127.0));
        synth.add(Note {
            slide_from: Some(40.0),
            ..note(0.25, 0.5, 47.0, 109.0 / 127.0)
        });
    });
    let steps = sound(&|synth| {
        synth.play(line(0.0, 40.0, true, false));
        synth.play(line(0.25, 47.0, false, true));
    });
    assert!(keys == steps);
    assert!(peak(&mut Hiisi::new(RATE, 120.0), 0.0, 0.1) == 0.0);
}
