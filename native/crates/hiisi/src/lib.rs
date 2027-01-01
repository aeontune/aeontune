//! Signal model of Hiisi (`acid`), a monophonic bass synthesizer after the Roland TB-303. It is a
//! port of `client/hiisi.ts` with the same order of operations. While both exist,
//! `client/engines/hiisi/parity.test.ts` compares them, so a change of the sound has to be made in
//! both.
//!
//! The diode ladder update, its coefficient fits, the measured cutoff and envelope modulation
//! mapping and the corner frequencies of the coupling filters come from Open303:
//!
//! Copyright (c) 2009 Robin Schmidt (www.rs-met.com)
//!
//! Permission is hereby granted, free of charge, to any person obtaining a copy of this software
//! and associated documentation files (the "Software"), to deal in the Software without
//! restriction, including without limitation the rights to use, copy, modify, merge, publish,
//! distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
//! Software is furnished to do so, subject to the following conditions:
//!
//! The above copyright notice and this permission notice shall be included in all copies or
//! substantial portions of the Software.
//!
//! THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING
//! BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
//! NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
//! DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
//! OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

mod filters;
#[rustfmt::skip]
pub mod spec;
mod voice;

pub use voice::{Hiisi, Line};
