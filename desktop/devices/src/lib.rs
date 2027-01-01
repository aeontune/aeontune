//! Live sound: it plays songs through an audio device, and tells the screen what is heard.
//!
//! ```text
//! Sound (the screen) ──requests──▶ Control (its own thread) ──desks, commands──▶ Callback
//!   ▲                                                       ◀──used desks──────  (audio thread)
//!   └──────────────── Shared: position, meters, load, without locks ─────────────────┘
//! ```

mod callback;
mod control;
mod device;
mod shared;
mod sound;
#[cfg(test)]
mod tests;

pub use device::DeviceInfo;
pub use shared::Load;
pub use sound::{Notice, Sound, Status};
