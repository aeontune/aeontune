use kullervo::{Kullervo, MAX_VOICES, spec};

#[test]
fn plays_every_program_as_webassembly_does() {
    aeon_testing::plays_as_webassembly_does::<Kullervo>(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/tests/hashes.txt"
    ));
}

#[test]
fn holds_a_key_until_it_is_released() {
    for mode in [0.0, 1.0, 2.0] {
        aeon_testing::holds_a_key_until_it_is_released::<Kullervo>(
            &[(spec::VOICE_MODE, mode)],
            4.0,
        );
    }
}

#[test]
fn allocates_nothing_while_it_plays() {
    aeon_testing::allocates_nothing_while_it_plays::<Kullervo>(MAX_VOICES + 6);
}

#[test]
fn survives_any_controls_notes_and_tempo() {
    aeon_testing::survives_any_controls_notes_and_tempo::<Kullervo>(1.0);
}
