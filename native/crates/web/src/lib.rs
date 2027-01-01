//! Plays an instrument from JavaScript. The functions are plain C functions on numbers, because an
//! audio worklet lacks the globals that generated bindings expect.

pub use aeon_dsp::Instrument;
use aeon_dsp::Note;

/// Frames that one call of `aeon_render` can take. A multiple of every chunk of the instruments.
pub const MAX_FRAMES: usize = 4096;

/// An instrument and the place where JavaScript reads its sound
pub struct Player<T> {
    pub instrument: T,
    /// The left channel and then the right one
    pub output: Box<[f32]>,
}

impl<T: Instrument> Player<T> {
    pub fn new(rate: f64, bpm: f64) -> Self {
        Self {
            instrument: T::new(rate, bpm),
            output: vec![0.0; 2 * MAX_FRAMES].into_boxed_slice(),
        }
    }

    pub fn render(&mut self, frames: usize, time: f64) {
        let frames = frames.min(MAX_FRAMES);
        let (left, right) = self.output.split_at_mut(MAX_FRAMES);
        self.instrument
            .render(&mut left[..frames], &mut right[..frames], time);
    }
}

/// A note as JavaScript sends it, with NaN for what it does not say
pub fn note(start: f64, end: f64, pitch: f64, velocity: f64, slide_from: f64, beat: f64) -> Note {
    let said = |x: f64| (!x.is_nan()).then_some(x);
    Note {
        id: 0,
        start,
        end,
        pitch,
        velocity,
        slide_from: said(slide_from),
        beat: said(beat),
    }
}

/// Export the functions for one instrument. `client/engines/wasm-synth.ts` calls them.
#[macro_export]
macro_rules! export_instrument {
    ($instrument:ty) => {
        type Player = $crate::Player<$instrument>;

        /// Compute what all players share. Call it once, before anything plays.
        #[unsafe(no_mangle)]
        pub extern "C" fn aeon_prepare() {
            <$instrument as $crate::Instrument>::prepare();
        }

        #[unsafe(no_mangle)]
        pub extern "C" fn aeon_max_frames() -> usize {
            $crate::MAX_FRAMES
        }

        #[unsafe(no_mangle)]
        pub extern "C" fn aeon_new(rate: f64, bpm: f64) -> *mut Player {
            Box::into_raw(Box::new(Player::new(rate, bpm)))
        }

        /// # Safety
        /// `player` comes from `aeon_new` and is not used after this.
        #[unsafe(no_mangle)]
        pub unsafe extern "C" fn aeon_free(player: *mut Player) {
            drop(unsafe { Box::from_raw(player) });
        }

        /// # Safety
        /// `player` comes from `aeon_new` and was not freed. So for every function below.
        #[unsafe(no_mangle)]
        pub unsafe extern "C" fn aeon_output(player: *mut Player) -> *const f32 {
            unsafe { &*player }.output.as_ptr()
        }

        /// # Safety
        /// See `aeon_output`.
        #[unsafe(no_mangle)]
        pub unsafe extern "C" fn aeon_set(player: *mut Player, index: usize, value: f64) {
            $crate::Instrument::set_param(&mut unsafe { &mut *player }.instrument, index, value);
        }

        /// # Safety
        /// See `aeon_output`.
        #[unsafe(no_mangle)]
        pub unsafe extern "C" fn aeon_add(
            player: *mut Player,
            start: f64,
            end: f64,
            pitch: f64,
            velocity: f64,
            slide_from: f64,
            beat: f64,
        ) {
            $crate::Instrument::add(
                &mut unsafe { &mut *player }.instrument,
                $crate::note(start, end, pitch, velocity, slide_from, beat),
            );
        }

        /// # Safety
        /// See `aeon_output`.
        #[unsafe(no_mangle)]
        pub unsafe extern "C" fn aeon_clear(player: *mut Player) {
            $crate::Instrument::clear(&mut unsafe { &mut *player }.instrument);
        }

        /// # Safety
        /// See `aeon_output`.
        #[unsafe(no_mangle)]
        pub unsafe extern "C" fn aeon_silence(player: *mut Player) {
            $crate::Instrument::silence(&mut unsafe { &mut *player }.instrument);
        }

        /// # Safety
        /// See `aeon_output`.
        #[unsafe(no_mangle)]
        pub unsafe extern "C" fn aeon_render(player: *mut Player, frames: usize, time: f64) {
            unsafe { &mut *player }.render(frames, time);
        }

        /// # Safety
        /// See `aeon_output`.
        #[unsafe(no_mangle)]
        pub unsafe extern "C" fn aeon_finished(player: *const Player) -> bool {
            $crate::Instrument::finished(&unsafe { &*player }.instrument)
        }

        /// # Safety
        /// See `aeon_output`.
        #[unsafe(no_mangle)]
        pub unsafe extern "C" fn aeon_sounding(player: *const Player) -> usize {
            $crate::Instrument::sounding(&unsafe { &*player }.instrument)
        }
    };
}
