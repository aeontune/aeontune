//! The drum machines that the player has, and their sounds at the sample rate that it plays at.
//! Everything here runs away from the audio thread.

use crate::nodes::{Biquad, Shape as Filter};
use crate::resample::resample;
use aeon_drums::{DrumKit, Shape, Sound};
use aeon_dsp::math::{pow, sin};
use aeon_project::Track;
use std::collections::BTreeMap;
use std::f64::consts::TAU;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

/// The kit of drum tracks from before each track had its own
const FIRST: &str = "tr-808";
/// Kits that the web version has and the player does not have yet
const MISSING: [&str; 7] = ["cr-78", "tr-606", "chip", "sid", "hex", "kohina", "gm"];
/// Turned sounds that are kept although nothing plays them any more
const KEPT: usize = 64;

trait AnyKit: Send {
    fn render(&mut self, sound: usize, shape: &Shape) -> Vec<f32>;
}

impl<T: DrumKit + Send> AnyKit for T {
    fn render(&mut self, sound: usize, shape: &Shape) -> Vec<f32> {
        DrumKit::render(self, sound, shape)
    }
}

pub struct Kit {
    /// The preset of the tracks that play it
    pub id: &'static str,
    pub sounds: &'static [Sound],
    create: fn(rate: f64) -> Box<dyn AnyKit>,
}

/// The files of `client/samples`, in the order of the sounds of their kit
macro_rules! recordings {
    ($folder:literal: $($id:literal)*) => {
        &[$(($id, include_bytes!(concat!(
            "../../../../client/samples/", $folder, "/", $id, ".wav"
        )))),*]
    };
}

type Files = &'static [(&'static str, &'static [u8])];

const TUONI: Files = recordings!("808":
    "BD" "SD" "CP" "CH" "OH" "RS" "LT" "MT" "HT" "CY" "CB" "HC" "MC" "LC" "MA" "CL");
const KALEVA: Files = recordings!("909":
    "BD" "SD" "CP" "CH" "OH" "RS" "LT" "MT" "HT" "CY" "RD");

/// The rate and the samples of a file of a kit, which is mono with 16 bits
fn read(file: &[u8]) -> (f64, Vec<f32>) {
    let number = |at: usize| {
        file[at..at + 4]
            .iter()
            .rev()
            .fold(0, |x, y| x << 8 | usize::from(*y))
    };
    let mut at = 12;
    while &file[at..at + 4] != b"data" {
        let size = number(at + 4);
        at += 8 + size + size % 2;
    }
    let samples = file[at + 8..at + 8 + number(at + 4)].as_chunks().0;
    let samples = samples
        .iter()
        .map(|x| f32::from(i16::from_le_bytes(*x)) / 32_768.0);
    (number(24) as f64, samples.collect())
}

fn recorded<T: DrumKit + Send + 'static>(rate: f64, files: Files) -> Box<dyn AnyKit> {
    let mut kit = T::new(rate);
    for (index, sound) in T::SOUNDS.iter().enumerate() {
        if let Some((_, file)) = files.iter().find(|(id, _)| *id == sound.id) {
            let (from, samples) = read(file);
            kit.record(index, &resample(&samples, from, rate));
        }
    }
    Box::new(kit)
}

pub static KITS: &[Kit] = &[
    Kit {
        id: FIRST,
        sounds: tuoni::spec::SOUNDS,
        create: |rate| recorded::<tuoni::Tuoni>(rate, TUONI),
    },
    Kit {
        id: "tr-909",
        sounds: kaleva::spec::SOUNDS,
        create: |rate| recorded::<kaleva::Kaleva>(rate, KALEVA),
    },
];

impl Kit {
    /// The kit of a drum track, or nothing if the player does not have it yet
    pub fn of(preset: Option<&str>) -> Option<&'static Self> {
        let find = |id: &str| KITS.iter().find(|kit| kit.id == id);
        match preset {
            Some(id) if MISSING.contains(&id) => None,
            Some(id) => find(id).or_else(|| find(FIRST)),
            None => find(FIRST),
        }
    }
}

/// The sound of a pitch
#[derive(Clone)]
pub struct Hit {
    pub samples: Arc<[f32]>,
    /// With the level that the track gives the sound
    pub level: f64,
    /// A recording starts at its full level. What is made here for a pitch without one rises.
    pub rises: bool,
    /// Whether the next hi-hat of the track cuts it
    pub hat: bool,
}

/// What names a sound that was rendered: its kit, place, rate and the bits of its shape
type Key = (&'static str, usize, u64, [u64; 5]);

/// The kits and sounds that were rendered. It holds every sound at least as long as a player has
/// it, so the audio thread never frees one.
struct Shelf {
    kits: BTreeMap<(&'static str, u64), Box<dyn AnyKit>>,
    sounds: BTreeMap<Key, Arc<[f32]>>,
}

static SHELF: Mutex<Shelf> = Mutex::new(Shelf {
    kits: BTreeMap::new(),
    sounds: BTreeMap::new(),
});

fn shelf() -> MutexGuard<'static, Shelf> {
    // What is on it is whole also after another thread has failed.
    SHELF.lock().unwrap_or_else(PoisonError::into_inner)
}

fn bits(shape: &Shape) -> [u64; 5] {
    [shape.tune, shape.length, shape.body, shape.fall, shape.tone].map(f64::to_bits)
}

impl Shelf {
    fn sound(&mut self, kit: &'static Kit, sound: usize, rate: f64, shape: &Shape) -> Arc<[f32]> {
        let key = (kit.id, sound, rate.to_bits(), bits(shape));
        if let Some(samples) = self.sounds.get(&key) {
            return samples.clone();
        }
        let plain = bits(&Shape::default());
        let turned = |key: &Key| key.3 != plain;
        if self.sounds.keys().filter(|key| turned(key)).count() >= KEPT {
            self.sounds
                .retain(|key, samples| !turned(key) || Arc::strong_count(samples) > 1);
        }
        let source = self
            .kits
            .entry((kit.id, key.2))
            .or_insert_with(|| (kit.create)(rate));
        let samples: Arc<[f32]> = source.render(sound, shape).into();
        self.sounds.insert(key, samples.clone());
        samples
    }

    /// The sound of a pitch that no sound of the kit has
    fn plain(&mut self, pitch: u8, rate: f64) -> Arc<[f32]> {
        let key = ("", usize::from(pitch), rate.to_bits(), [0; 5]);
        let samples = self.sounds.entry(key);
        samples.or_insert_with(|| plain(pitch, rate).into()).clone()
    }
}

pub fn is_hat(pitch: u8) -> bool {
    matches!(pitch, 42 | 44 | 46)
}

/// A falling tone or a burst of noise, as `drumVoice` in `client/instruments.ts`
fn plain(pitch: u8, rate: f64) -> Vec<f32> {
    if is_tone(pitch) {
        let hz = match pitch {
            0..=36 => 49.0,
            _ => 100.0 + f64::from(pitch - 41) * 11.0,
        };
        let mut phase = 0.0_f64;
        let frames = (TONE_SECONDS * rate) as usize;
        let tone = (0..frames).map(|frame| {
            let sample = sin(TAU * phase);
            let fall = (frame as f64 / rate / 0.05).min(1.0);
            phase = (phase + hz * 3.0 * pow(1.0 / 3.0, fall) / rate).fract();
            sample as f32
        });
        return tone.collect();
    }
    let seconds = match pitch {
        46 | 49 => 0.65,
        _ if is_hat(pitch) => 0.11,
        _ => 0.24,
    };
    let mut state = 0x6e6f_6973_u32;
    let mut random = || {
        state = state.wrapping_add(0x6d2b_79f5);
        let mut mixed = (state ^ state >> 15).wrapping_mul(state | 1);
        mixed ^= mixed.wrapping_add((mixed ^ mixed >> 7).wrapping_mul(mixed | 61));
        f64::from(mixed ^ mixed >> 14) / 4_294_967_296.0
    };
    let mut filter = Biquad::new(Filter::HighPass, rate);
    filter.tune(if is_hat(pitch) { 6500.0 } else { 1100.0 }, 1.0, 0.0);
    let noise =
        (0..(seconds * rate) as usize).map(|_| filter.next(0, (random() * 2.0 - 1.0) as f32));
    noise.collect()
}

const TONE_SECONDS: f64 = 0.48;

fn is_tone(pitch: u8) -> bool {
    matches!(pitch, 35 | 36 | 41 | 43 | 45 | 47 | 48 | 50)
}

fn plain_level(pitch: u8) -> f64 {
    match pitch {
        _ if is_tone(pitch) => 0.55,
        _ if is_hat(pitch) => 0.18,
        _ => 0.29,
    }
}

/// The sounds of a track, by their pitch. Only those that it plays are made.
pub fn hits(
    kit: &'static Kit,
    track: &Track,
    pitches: impl Iterator<Item = u8>,
    rate: f64,
) -> BTreeMap<u8, Hit> {
    let mut shelf = shelf();
    let mut hits = BTreeMap::new();
    for pitch in pitches {
        if hits.contains_key(&pitch) {
            continue;
        }
        let place = kit.sounds.iter().position(|x| x.pitches.contains(&pitch));
        // The first pitch of a sound names it in a project.
        let name = drum_sound(pitch);
        let volume = track.drum_levels.as_ref().and_then(|x| x.get(&name));
        let volume = volume.copied().unwrap_or(1.0);
        let turned = track.drum_shapes.get(&name);
        let value = |control: &str, initial: f64| {
            turned
                .and_then(|x| x.get(control))
                .copied()
                .unwrap_or(initial)
        };
        let (samples, level) = match place {
            Some(place) => {
                let shape = Shape {
                    tune: value("tune", 0.0),
                    length: value("length", 1.0),
                    body: value("body", 0.0),
                    fall: value("fall", 1.0),
                    tone: value("tone", 0.0),
                };
                (
                    shelf.sound(kit, place, rate, &shape),
                    kit.sounds[place].level,
                )
            }
            None => (shelf.plain(pitch, rate), plain_level(pitch)),
        };
        hits.insert(
            pitch,
            Hit {
                samples,
                level: level * volume,
                rises: place.is_none(),
                hat: is_hat(pitch),
            },
        );
    }
    hits
}

/// The pitch that names the sound of a pitch in every kit
pub fn drum_sound(pitch: u8) -> u8 {
    match pitch {
        35 => 36,
        40 => 38,
        44 => 42,
        43 => 41,
        47 => 45,
        50 => 48,
        57 => 49,
        53 | 59 => 51,
        _ => pitch,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_sound_has_its_recording() {
        for (kit, files) in KITS.iter().zip([TUONI, KALEVA]) {
            let ids: Vec<_> = kit.sounds.iter().map(|sound| sound.id).collect();
            let known: Vec<_> = files.iter().map(|(id, _)| *id).collect();
            assert_eq!(ids, known, "{}", kit.id);
            for (id, file) in files {
                let (rate, samples) = read(file);
                assert_eq!(rate, 44_100.0, "{id}");
                assert!(samples.iter().any(|x| x.abs() > 0.05), "{id}");
            }
        }
    }

    #[test]
    fn a_track_without_a_known_kit_plays_the_first_one() {
        let id = |preset| Kit::of(preset).map(|kit| kit.id);
        assert_eq!(id(None), Some("tr-808"));
        assert_eq!(id(Some("pluck")), Some("tr-808"));
        assert_eq!(id(Some("tr-909")), Some("tr-909"));
        assert_eq!(id(Some("cr-78")), None);
    }

    #[test]
    fn a_sound_is_made_once_and_kept() {
        let mut shelf = shelf();
        let turned = Shape {
            tune: 3.25,
            ..Shape::default()
        };
        let first = shelf.sound(&KITS[1], 0, 48_000.0, &turned);
        let again = shelf.sound(&KITS[1], 0, 48_000.0, &turned);
        assert!(Arc::ptr_eq(&first, &again));
        let other = shelf.sound(&KITS[1], 0, 48_000.0, &Shape::default());
        assert_ne!(first, other);
        assert!(!shelf.plain(37, 48_000.0).is_empty());
    }
}
