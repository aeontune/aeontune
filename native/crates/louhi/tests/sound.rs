use louhi::{Louhi, MAX_VOICES, spec};

#[test]
fn plays_every_program_as_webassembly_does() {
    aeon_testing::plays_as_webassembly_does::<Louhi>(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/tests/hashes.txt"
    ));
}

#[test]
fn holds_a_key_until_it_is_released() {
    aeon_testing::holds_a_key_until_it_is_released::<Louhi>(&[(spec::MODE, 0.0)], 2.0);
    aeon_testing::holds_a_key_until_it_is_released::<Louhi>(&[(spec::MODE, 1.0)], 2.0);
}

#[test]
fn allocates_nothing_while_it_plays() {
    aeon_testing::allocates_nothing_while_it_plays::<Louhi>(MAX_VOICES + 10);
}

#[test]
fn survives_any_controls_notes_and_tempo() {
    aeon_testing::survives_any_controls_notes_and_tempo::<Louhi>(1.0);
}
