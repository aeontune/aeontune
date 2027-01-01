use ilmarinen::{Ilmarinen, spec};

#[test]
fn plays_every_program_as_webassembly_does() {
    aeon_testing::plays_as_webassembly_does::<Ilmarinen>(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/tests/hashes.txt"
    ));
}

#[test]
fn holds_a_key_until_it_is_released() {
    for voices in [0.0, 1.0] {
        // At the top of Sustain a string never stops by itself.
        let values = [(spec::VOICES, voices), (spec::SUSTAIN, 1.0)];
        aeon_testing::holds_a_key_until_it_is_released::<Ilmarinen>(&values, 4.0);
    }
}

#[test]
fn allocates_nothing_while_it_plays() {
    aeon_testing::allocates_nothing_while_it_plays::<Ilmarinen>(16);
}

#[test]
fn survives_any_controls_notes_and_tempo() {
    aeon_testing::survives_any_controls_notes_and_tempo::<Ilmarinen>(1.0);
}
