use ukko::{POLYPHONY, Ukko, spec};

#[test]
fn plays_every_program_as_webassembly_does() {
    aeon_testing::plays_as_webassembly_does::<Ukko>(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/tests/hashes.txt"
    ));
}

#[test]
fn holds_a_key_until_it_is_released() {
    aeon_testing::holds_a_key_until_it_is_released::<Ukko>(&[(spec::MODE, 2.0)], 2.0);
}

#[test]
fn allocates_nothing_while_it_plays() {
    aeon_testing::allocates_nothing_while_it_plays::<Ukko>(POLYPHONY + 6);
}

#[test]
fn survives_any_controls_notes_and_tempo() {
    aeon_testing::survives_any_controls_notes_and_tempo::<Ukko>(1.0);
}
