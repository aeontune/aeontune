//! Renders a drum machine for JavaScript, with plain C functions as `crates/web` has them. It is a
//! crate of its own, so that a change here leaves the WebAssembly of the instruments as it is.

pub use aeon_drums::{DrumKit, Shape};

/// A drum machine, and the samples that go in and come out of it
pub struct Kit<T> {
    pub kit: T,
    pub samples: Vec<f32>,
}

/// Export the functions for one drum machine. `client/engines/wasm-kit.ts` calls them.
#[macro_export]
macro_rules! export_drum_kit {
    ($kit:ty) => {
        type Kit = $crate::Kit<$kit>;

        #[unsafe(no_mangle)]
        pub extern "C" fn kit_new(rate: f64) -> *mut Kit {
            Box::into_raw(Box::new(Kit {
                kit: <$kit as $crate::DrumKit>::new(rate),
                samples: vec![],
            }))
        }

        /// Make room for a recording, and say where JavaScript writes it.
        ///
        /// # Safety
        /// `kit` comes from `kit_new`. So for every function below.
        #[unsafe(no_mangle)]
        pub unsafe extern "C" fn kit_input(kit: *mut Kit, count: usize) -> *mut f32 {
            let samples = &mut unsafe { &mut *kit }.samples;
            samples.clear();
            samples.resize(count, 0.0);
            samples.as_mut_ptr()
        }

        /// Keep what was written as the recording of a sound.
        ///
        /// # Safety
        /// See `kit_input`.
        #[unsafe(no_mangle)]
        pub unsafe extern "C" fn kit_record(kit: *mut Kit, sound: usize) {
            let Kit { kit, samples } = unsafe { &mut *kit };
            $crate::DrumKit::record(kit, sound, samples);
        }

        /// Render a sound, and say how many samples it has. They are at `kit_output`.
        ///
        /// # Safety
        /// See `kit_input`.
        #[unsafe(no_mangle)]
        pub unsafe extern "C" fn kit_render(
            kit: *mut Kit,
            sound: usize,
            tune: f64,
            length: f64,
            body: f64,
            fall: f64,
            tone: f64,
        ) -> usize {
            let Kit { kit, samples } = unsafe { &mut *kit };
            let shape = $crate::Shape {
                tune,
                length,
                body,
                fall,
                tone,
            };
            *samples = $crate::DrumKit::render(kit, sound, &shape);
            samples.len()
        }

        /// # Safety
        /// See `kit_input`.
        #[unsafe(no_mangle)]
        pub unsafe extern "C" fn kit_output(kit: *const Kit) -> *const f32 {
            unsafe { &*kit }.samples.as_ptr()
        }
    };
}
