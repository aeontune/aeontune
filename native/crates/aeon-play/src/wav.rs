//! WAV files, the same bytes as `client/audio-track/wav.ts` writes

use crate::offline::Sound;
use aeon_dsp::math::js_round;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Format {
    Pcm24,
    /// Keeps what is louder than full scale
    Float32,
}

pub fn encode(sound: &Sound, rate: u32, format: Format) -> Vec<u8> {
    let float = format == Format::Float32;
    let bytes: u32 = if float { 4 } else { 3 };
    let frames = sound[0].len() as u32;
    let size = frames * 2 * bytes;
    // A format other than integer PCM has a longer format chunk and a chunk with the frame count.
    let head: u32 = if float { 58 } else { 44 };
    let mut file = Vec::with_capacity((head + size) as usize);
    let mut words = |parts: &[&[u8]]| parts.iter().for_each(|part| file.extend_from_slice(part));
    words(&[b"RIFF", &(head - 8 + size).to_le_bytes(), b"WAVEfmt "]);
    words(&[&(if float { 18_u32 } else { 16 }).to_le_bytes()]);
    words(&[
        &(if float { 3_u16 } else { 1 }).to_le_bytes(),
        &2_u16.to_le_bytes(),
    ]);
    words(&[&rate.to_le_bytes(), &(rate * 2 * bytes).to_le_bytes()]);
    let (frame, bits) = (2 * bytes as u16, 8 * bytes as u16);
    words(&[&frame.to_le_bytes(), &bits.to_le_bytes()]);
    if float {
        words(&[
            &[0, 0],
            b"fact",
            &4_u32.to_le_bytes(),
            &frames.to_le_bytes(),
        ]);
    }
    words(&[b"data", &size.to_le_bytes()]);
    for (left, right) in sound[0].iter().zip(&sound[1]) {
        for sample in [*left, *right] {
            if float {
                words(&[&sample.to_le_bytes()]);
            } else {
                let limited = f64::from(sample).clamp(-1.0, 1.0);
                let full = if limited < 0.0 {
                    8_388_608.0
                } else {
                    8_388_607.0
                };
                let value = js_round(limited * full) as i32;
                words(&[&value.to_le_bytes()[..3]]);
            }
        }
    }
    file
}

/// A name that every system takes as a file
pub fn file_name(name: &str, fallback: &str) -> String {
    let mut safe = String::new();
    let mut replaced = false;
    for letter in name.chars() {
        let bad =
            matches!(letter, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || letter < ' ';
        if !bad {
            safe.push(letter);
        } else if !replaced {
            safe.push('-');
        }
        replaced = bad;
    }
    let ends = |letter: char| letter == '.' || letter == '-' || letter.is_whitespace();
    let safe = safe.trim_matches(ends);
    if safe.is_empty() { fallback } else { safe }.into()
}
