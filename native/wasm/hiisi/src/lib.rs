//! Hiisi for the studio. `npm run build:native` turns it into `client/engines/hiisi/hiisi-wasm.ts`.

aeon_web::export_instrument!(hiisi::Hiisi);

/// Add a note with what the step sequencer of the studio says about it.
///
/// # Safety
/// `player` comes from `aeon_new` and was not freed.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn hiisi_add(
    player: *mut Player,
    start: f64,
    end: f64,
    pitch: f64,
    accent: bool,
    slide: bool,
    level: f64,
) {
    unsafe { &mut *player }.instrument.play(hiisi::Line {
        id: 0,
        start,
        end,
        pitch,
        accent,
        slide,
        level,
    });
}
