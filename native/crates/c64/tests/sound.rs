use c64::{C64, spec};

#[test]
fn plays_every_program_as_webassembly_does() {
    aeon_testing::plays_as_webassembly_does::<C64>(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/tests/hashes.txt"
    ));
}

#[test]
fn holds_a_key_until_it_is_released() {
    for mode in 0..6 {
        let values = [(spec::MODE, f64::from(mode))];
        aeon_testing::holds_a_key_until_it_is_released::<C64>(&values, 4.0);
    }
}

#[test]
fn allocates_nothing_while_it_plays() {
    aeon_testing::allocates_nothing_while_it_plays::<C64>(200);
}

#[test]
fn survives_any_controls_notes_and_tempo() {
    aeon_testing::survives_any_controls_notes_and_tempo::<C64>(1.0);
}
