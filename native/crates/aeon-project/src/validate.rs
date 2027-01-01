//! Checks a project from outside and keeps only what this version knows. The checks stand in the
//! order of `validateProject` in `shared/project.ts`, and refuse with the same words.

use crate::Invalid;
use crate::compile::repetitions;
use crate::groups::{sidechain_circle, sidechains_resolve, stand_together};
use crate::model::*;
use crate::text::{is_blank, is_control_lane, is_id, is_unprintable, units};
use serde::Deserialize;
use serde_json::{Map, Value};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::Arc;

type Checked<T> = Result<T, Invalid>;
type Object = Map<String, Value>;

/// The largest whole number that JavaScript counts up to without a gap
pub const LAST_REVISION: u64 = 9_007_199_254_740_991;
const MAX_EFFECTS: usize = 6;
const MAX_GROUPS: usize = 64;
const MAX_CONTROL_LANES: usize = 64;
const MAX_PATCH_VALUES: usize = 128;
const MAX_LOOPS: usize = 32;
const MAX_SLICES: usize = 92;
const MAX_LOOP_TICKS: f64 = 64.0 * 15_360.0;
const MAX_RECORDINGS: usize = 256;
const MAX_AUDIO_CLIPS: usize = 4096;
const MAX_PEAKS: usize = 512;
const MAX_FRAMES: f64 = 3.0 * 60.0 * 60.0 * 192_000.0;
const MAX_LYRIC_LINES: usize = 1000;
/// In the words of a note and of a line
const MAX_WORDS: usize = 200;

/// Lanes of a track that have no dot in their name
const TRACK_LANES: [&str; 9] = [
    "cutoff",
    "resonance",
    "velocity",
    "envMod",
    "decay",
    "accent",
    "volume",
    "pan",
    "lowCut",
];
const GROUP_LANES: [&str; 5] = ["volume", "pan", "lowCut", "cutoff", "resonance"];

/// A control of a drum: its name, its range and the value that changes nothing
type DrumControl = (&'static str, f64, f64, f64);
const TUNE: DrumControl = ("tune", -12.0, 12.0, 0.0);
const LENGTH: DrumControl = ("length", 0.25, 4.0, 1.0);
const BODY: DrumControl = ("body", -12.0, 12.0, 0.0);
const FALL: DrumControl = ("fall", 0.25, 4.0, 1.0);
const TONE: DrumControl = ("tone", -12.0, 12.0, 0.0);

/// The controls of the drums that have some
fn drum_controls(pitch: &str) -> Option<&'static [DrumControl]> {
    match pitch {
        "36" => Some(&[TUNE, LENGTH, BODY, FALL]),
        "38" => Some(&[TUNE, LENGTH]),
        "42" | "46" => Some(&[TUNE, LENGTH, TONE]),
        _ => None,
    }
}

fn invalid<T>(field: impl Into<String>) -> Checked<T> {
    Err(Invalid(field.into()))
}

fn record<'a>(value: Option<&'a Value>, field: &str) -> Checked<&'a Object> {
    match value {
        Some(Value::Object(object)) => Ok(object),
        _ => invalid(field),
    }
}

fn list<'a>(value: Option<&'a Value>, field: &str, most: usize) -> Checked<&'a [Value]> {
    match value {
        Some(Value::Array(items)) if items.len() <= most => Ok(items),
        _ => invalid(field),
    }
}

fn text(value: Option<&Value>, field: &str) -> Checked<String> {
    match value {
        Some(Value::String(text)) if units(text) <= 100 && !is_blank(text) => Ok(text.clone()),
        _ => invalid(field),
    }
}

fn words(value: Option<&Value>, field: &str) -> Checked<String> {
    match value {
        Some(Value::String(text))
            if units(text) <= MAX_WORDS && !is_blank(text) && !text.contains(is_unprintable) =>
        {
            Ok(text.clone())
        }
        _ => invalid(field),
    }
}

fn id(value: Option<&Value>) -> Checked<String> {
    match value {
        Some(Value::String(id)) if is_id(id) => Ok(id.clone()),
        _ => invalid("ID"),
    }
}

fn number(value: Option<&Value>, min: f64, max: f64, field: &str) -> Checked<f64> {
    match value.and_then(Value::as_f64) {
        Some(x) if x >= min && x <= max => Ok(x),
        _ => invalid(field),
    }
}

fn int(value: Option<&Value>, min: f64, max: f64, field: &str) -> Checked<f64> {
    let x = number(value, min, max, field)?;
    if x.fract() == 0.0 {
        Ok(x)
    } else {
        invalid(field)
    }
}

fn flag(value: Option<&Value>, field: &str) -> Checked<bool> {
    value
        .and_then(Value::as_bool)
        .map_or_else(|| invalid(field), Ok)
}

fn choice<T>(value: Option<&Value>, from: fn(&str) -> Option<T>, field: &str) -> Checked<T> {
    value
        .and_then(Value::as_str)
        .and_then(from)
        .map_or_else(|| invalid(field), Ok)
}

/// Check a part that a project can leave out. `null` is not left out.
fn optional<'a, T>(
    value: Option<&'a Value>,
    check: impl FnOnce(Option<&'a Value>) -> Checked<T>,
) -> Checked<Option<T>> {
    value.map(|value| check(Some(value))).transpose()
}

fn is_number(value: Option<&Value>, number: f64) -> bool {
    value.and_then(Value::as_f64) == Some(number)
}

fn span(object: &Object, end: u32, field: &str) -> Checked<(u32, u32)> {
    let end = f64::from(end);
    let start = int(
        object.get("startTick"),
        0.0,
        end - 1.0,
        &format!("{field} start"),
    )?;
    let duration = int(
        object.get("durationTicks"),
        1.0,
        end - start,
        &format!("{field} duration"),
    )?;
    Ok((start as u32, duration as u32))
}

/// Every ID of a project is there once.
struct Ids(HashSet<String>);

impl Ids {
    fn take(&mut self, value: Option<&Value>) -> Checked<String> {
        let id = id(value)?;
        if self.0.insert(id.clone()) {
            Ok(id)
        } else {
            invalid("duplicate ID")
        }
    }
}

fn effects(value: Option<&Value>, ids: &mut Ids) -> Checked<Vec<Effect>> {
    let effect = |value: &Value| {
        let effect = record(Some(value), "channel effect")?;
        let setting =
            |key: &str, min: f64, max: f64, label: &str| int(effect.get(key), min, max, label);
        let kind = effect.get("type").and_then(Value::as_str).unwrap_or("");
        if !["delay", "overdrive", "reverb", "compressor", "vocal"].contains(&kind) {
            return invalid("effect type");
        }
        let id = ids.take(effect.get("id"))?;
        let bypass = flag(effect.get("bypass"), "effect bypass")?;
        let mix = setting("mix", 0.0, 100.0, "Wet mix")?;
        let kind = match kind {
            "delay" => EffectKind::Delay {
                time_ms: setting("timeMs", 20.0, 1000.0, "Time")?,
                feedback: setting("feedback", 0.0, 70.0, "Feedback")?,
            },
            "overdrive" => EffectKind::Overdrive {
                drive_db: setting("driveDb", 0.0, 24.0, "Drive")?,
            },
            "reverb" => EffectKind::Reverb {
                decay_ms: setting("decayMs", 200.0, 8000.0, "Decay")?,
                damping: setting("damping", 0.0, 100.0, "Damping")?,
                pre_delay_ms: setting("preDelayMs", 0.0, 200.0, "Pre-delay")?,
            },
            "compressor" => EffectKind::Compressor {
                threshold_db: setting("thresholdDb", -60.0, 0.0, "Threshold")?,
                ratio: setting("ratio", 1.0, 20.0, "Ratio")?,
                attack_ms: setting("attackMs", 1.0, 200.0, "Attack")?,
                release_ms: setting("releaseMs", 10.0, 1000.0, "Release")?,
                makeup_db: setting("makeupDb", 0.0, 24.0, "Make-up")?,
                sidechain_track_id: optional(effect.get("sidechainTrackId"), self::id)?,
            },
            _ => EffectKind::Vocal {
                root: int(effect.get("root"), 0.0, 11.0, "vocal key")? as u8,
                scale: choice(effect.get("scale"), VocalScale::from_word, "vocal scale")?,
                tune: setting("tune", 0.0, 100.0, "Tune")?,
                speed_ms: setting("speedMs", 0.0, 400.0, "Speed")?,
                de_ess: setting("deEss", 0.0, 100.0, "De-ess")?,
                compress: setting("compress", 0.0, 100.0, "Compress")?,
                double: setting("double", 0.0, 100.0, "Double")?,
            },
        };
        Ok(Effect {
            id,
            bypass,
            mix,
            kind,
        })
    };
    list(value, "channel effects", MAX_EFFECTS)?
        .iter()
        .map(effect)
        .collect()
}

fn drum_levels(value: Option<&Value>) -> Checked<BTreeMap<u8, f64>> {
    record(value, "drum volumes")?
        .iter()
        .map(|(name, level)| {
            // Only as JavaScript writes a number: no sign and no zero in front
            let pitch = name.parse().ok().filter(|x: &u8| *x <= 127);
            let Some(pitch) = pitch.filter(|x| x.to_string() == *name) else {
                return invalid("drum volume pitch");
            };
            Ok((pitch, number(Some(level), 0.0, 2.0, "drum volume")?))
        })
        .collect()
}

type Shapes = BTreeMap<u8, BTreeMap<&'static str, f64>>;

fn drum_shapes(value: Option<&Value>) -> Checked<Shapes> {
    let mut shapes = Shapes::new();
    for (pitch, entry) in record(value, "drum shapes")? {
        let (Some(controls), Ok(key)) = (drum_controls(pitch), pitch.parse()) else {
            return invalid("drum shape pitch");
        };
        let mut shape = BTreeMap::new();
        for (name, amount) in record(Some(entry), "drum shape")? {
            let Some(&(name, min, max, initial)) = controls.iter().find(|x| x.0 == name) else {
                return invalid("drum control");
            };
            let amount = number(Some(amount), min, max, &format!("drum {name}"))?;
            // A control that changes nothing is left out.
            if amount != initial {
                shape.insert(name, amount);
            }
        }
        if !shape.is_empty() {
            shapes.insert(key, shape);
        }
    }
    Ok(shapes)
}

/// The shapes of a track that an edit brings
pub fn read_shapes<'de, D: serde::Deserializer<'de>>(from: D) -> Result<Shapes, D::Error> {
    let value = Value::deserialize(from)?;
    drum_shapes(Some(&value)).map_err(serde::de::Error::custom)
}

fn hiisi(value: Option<&Value>) -> Checked<HiisiPanel> {
    let panel = record(value, "Hiisi settings")?;
    let knob = |name: &str| number(panel.get(name), 0.0, 1.0, &format!("Hiisi {name}"));
    Ok(HiisiPanel {
        wave: choice(panel.get("wave"), Wave::from_word, "Hiisi wave")?,
        tuning: number(panel.get("tuning"), -1.0, 1.0, "Hiisi tuning")?,
        cutoff: knob("cutoff")?,
        resonance: knob("resonance")?,
        env_mod: knob("envMod")?,
        decay: knob("decay")?,
        accent: knob("accent")?,
    })
}

fn patch(value: Option<&Value>) -> Checked<Patch> {
    let patch = record(value, "instrument patch")?;
    let values = record(patch.get("values"), "instrument controls")?;
    if values.len() > MAX_PATCH_VALUES {
        return invalid("instrument controls");
    }
    let program = id(patch.get("program"))?;
    let values = values
        .iter()
        .map(|(name, value)| {
            if !is_id(name) {
                return invalid("ID");
            }
            let value = number(Some(value), -1e6, 1e6, "instrument control")?;
            Ok((name.clone(), value))
        })
        .collect::<Checked<_>>()?;
    Ok(Patch { program, values })
}

/// The program of an engine that took the place of a sound of the first sound set
fn replaced_sound(preset: Option<&str>, role: Option<&Value>) -> Option<(&'static str, Patch)> {
    let sound = match (preset, role.and_then(Value::as_str)) {
        (Some("sub"), _) | (None, Some("bass")) => ("ukko", "sub-bass"),
        (Some("deep"), _) => ("ukko", "sub-sine"),
        (Some("arp"), _) => ("otava", "bright-arp"),
        (Some("pad"), _) | (None, Some("chords")) => ("otava", "warm-pad"),
        _ => return None,
    };
    let patch = Patch {
        program: sound.1.into(),
        values: BTreeMap::new(),
    };
    Some((sound.0, patch))
}

fn sampler_loop(value: Option<&Value>) -> Checked<SamplerLoop> {
    let sampler = record(value, "sampler loop")?;
    let length = int(
        sampler.get("lengthTicks"),
        1.0,
        MAX_LOOP_TICKS,
        "loop length",
    )?;
    let slices = list(sampler.get("slices"), "slices", MAX_SLICES)?
        .iter()
        .map(|value| {
            let slice = record(Some(value), "slice")?;
            Ok(Slice {
                start: int(slice.get("start"), 0.0, MAX_FRAMES, "slice start")? as u32,
                frames: int(slice.get("frames"), 1.0, MAX_FRAMES, "slice length")? as u32,
                tick: int(slice.get("tick"), 0.0, length - 1.0, "slice place")? as u32,
                pitch: optional(slice.get("pitch"), |x| int(x, -24.0, 24.0, "slice pitch"))?
                    .map(|x| x as i8),
                level: optional(slice.get("level"), |x| number(x, 0.0, 2.0, "slice level"))?,
                pan: optional(slice.get("pan"), |x| number(x, -1.0, 1.0, "slice pan"))?,
            })
        })
        .collect::<Checked<Vec<_>>>()?;
    if slices.is_empty() {
        return invalid("slices");
    }
    Ok(SamplerLoop {
        name: optional(sampler.get("name"), |x| text(x, "loop name"))?,
        audio_id: id(sampler.get("audioId"))?,
        start: int(sampler.get("start"), 0.0, MAX_FRAMES, "loop start")? as u32,
        frames: int(sampler.get("frames"), 1.0, MAX_FRAMES, "loop frames")? as u32,
        length_ticks: length as u32,
        source: choice(
            sampler.get("source"),
            SliceSource::from_word,
            "slice source",
        )?,
        sensitivity: number(sampler.get("sensitivity"), 0.0, 1.0, "slice sensitivity")?,
        slices,
    })
}

fn sound_file(value: Option<&Value>) -> Checked<SoundFile> {
    let file = record(value, "recording file")?;
    let format = choice(
        file.get("format"),
        SoundFormat::from_word,
        "recording format",
    )?;
    let hash = file.get("sha256").and_then(Value::as_str).unwrap_or("");
    let digit = |c: u8| c.is_ascii_digit() || (b'a'..=b'f').contains(&c);
    if hash.len() != 64 || !hash.bytes().all(digit) {
        return invalid("recording hash");
    }
    Ok(SoundFile {
        sha256: hash.into(),
        bytes: int(file.get("bytes"), 1.0, format.max_bytes(), "recording size")? as u32,
        format,
    })
}

fn tone(value: Option<&Value>) -> Checked<Option<Tone>> {
    let tone = record(value, "channel tone")?;
    let percent = |key: &str, max: f64| {
        optional(tone.get(key), |x| {
            number(x, 0.0, max, &format!("channel {key}"))
        })
    };
    let low_cut = optional(tone.get("lowCut"), |x| record(x, "low cut"))?;
    let bands = optional(tone.get("eq"), |x| record(x, "equalizer"))?;
    let mut eq = Eq::default();
    if let Some(bands) = bands {
        if bands
            .keys()
            .any(|name| !["low", "lowMid", "highMid", "high"].contains(&name.as_str()))
        {
            return invalid("equalizer band");
        }
        let band = |name: &str, bell: bool| {
            optional(bands.get(name), |value| {
                let band = record(value, "equalizer band")?;
                Ok(EqBand {
                    hz: number(band.get("hz"), 20.0, 20_000.0, "channel hz")?,
                    gain_db: number(band.get("gainDb"), -18.0, 18.0, "channel gainDb")?,
                    q: bell
                        .then(|| number(band.get("q"), 0.3, 10.0, "channel q"))
                        .transpose()?,
                })
            })
        };
        eq = Eq {
            low: band("low", false)?,
            low_mid: band("lowMid", true)?,
            high_mid: band("highMid", true)?,
            high: band("high", false)?,
        };
    }
    let tone = Tone {
        bypass: optional(tone.get("bypass"), |x| flag(x, "tone bypass"))? == Some(true),
        low_cut: low_cut
            .map(|cut| {
                let cutoff = number(cut.get("cutoff"), 0.0, 1.0, "low cut")?;
                let slope = [12, 24, 48]
                    .into_iter()
                    .find(|x| is_number(cut.get("slope"), f64::from(*x)));
                slope.map_or_else(
                    || invalid("low cut slope"),
                    |slope| Ok(LowCut { cutoff, slope }),
                )
            })
            .transpose()?,
        eq: (eq != Eq::default()).then_some(eq),
        width: percent("width", 200.0)?,
        spread: percent("spread", 100.0)?,
    };
    Ok((tone != Tone::default()).then_some(tone))
}

fn filter(value: Option<&Value>) -> Checked<Filter> {
    let filter = record(value, "channel filter")?;
    Ok(Filter {
        enabled: flag(filter.get("enabled"), "filter enabled")?,
        mode: choice(filter.get("mode"), FilterMode::from_word, "filter mode")?,
        cutoff: number(filter.get("cutoff"), 0.0, 1.0, "filter cutoff")?,
        resonance: number(filter.get("resonance"), 0.0, 1.0, "filter resonance")?,
    })
}

fn lane(value: &Value, name: &str, duration: u32, owner: Option<&Value>) -> Checked<Vec<Point>> {
    let of_channel = ["channel.cutoff", "channel.resonance"].contains(&name);
    let of_engine = is_control_lane(name) && !of_channel;
    let (least, most) = if of_engine { (-1e6, 1e6) } else { (0.0, 1.0) };
    if let Value::Array(points) = value
        && points.len() > MAX_LANE_POINTS
    {
        // The name is not checked yet, so it can be anything.
        let owner = match owner {
            Some(Value::String(name)) => name.clone(),
            Some(other) => other.to_string(),
            None => "undefined".into(),
        };
        return invalid(format!(
            "automation: the lane {name} of {owner} has {} points, and a lane takes up to \
             {MAX_LANE_POINTS}",
            points.len()
        ));
    }
    let mut first = 0.0;
    list(Some(value), name, MAX_EVENTS)?
        .iter()
        .map(|value| {
            let point = record(Some(value), "automation point")?;
            let last = f64::from(duration) - 1.0;
            let tick = int(point.get("tick"), first, last, "automation tick")?;
            first = tick + 1.0;
            Ok(Point {
                tick: tick as u32,
                value: number(point.get("value"), least, most, "automation value")?,
                hold: optional(point.get("hold"), |x| flag(x, "automation hold"))? == Some(true),
            })
        })
        .collect()
}

/// A trim that changes nothing is left out.
fn trim(value: Option<&Value>, field: &str) -> Checked<Option<f64>> {
    Ok(optional(value, |x| number(x, -24.0, 24.0, field))?.filter(|db| *db != 0.0))
}

fn group(value: &Value, ids: &mut Ids, duration: u32) -> Checked<Group> {
    let group = record(Some(value), "group")?;
    let mut automation = Automation::new();
    if let Some(lanes) = optional(group.get("automation"), |x| record(x, "group automation"))? {
        for (name, points) in lanes {
            // A group has no notes and no instrument, so other lanes would do nothing.
            if !GROUP_LANES.contains(&name.as_str()) {
                return invalid("group lane");
            }
            automation.insert(
                name.clone(),
                lane(points, name, duration, group.get("name"))?,
            );
        }
    }
    let tone = optional(group.get("tone"), tone)?.flatten();
    let effects = optional(group.get("effects"), |x| effects(x, ids))?.unwrap_or_default();
    Ok(Group {
        id: ids.take(group.get("id"))?,
        name: text(group.get("name"), "group name")?,
        muted: flag(group.get("muted"), "group mute")?,
        solo: flag(group.get("solo"), "group solo")?,
        gain: number(group.get("gain"), 0.0, 1.0, "group gain")?,
        trim_db: trim(group.get("trimDb"), "group trim")?,
        pan: number(group.get("pan"), -1.0, 1.0, "group pan")?,
        automation,
        filter: optional(group.get("filter"), filter)?,
        tone,
        effects,
    })
}

fn track(value: &Value, ids: &mut Ids, duration: u32) -> Checked<Track> {
    let track = record(Some(value), "track")?;
    let preset = match track.get("presetId") {
        Some(Value::Null) => None,
        preset => Some(id(preset)?),
    };
    let kind = choice(track.get("kind"), TrackKind::from_word, "track kind")?;
    let audio = kind == TrackKind::Audio;
    let drums = is_number(track.get("channel"), f64::from(DRUM_CHANNEL));
    let replaced = if drums || audio {
        None
    } else {
        replaced_sound(preset.as_deref(), track.get("role"))
    };
    // An audio track names no instrument, and only an audio track names none.
    if audio != (preset.as_deref() == Some(AUDIO_PRESET)) {
        return invalid("audio track");
    }
    let in_patterns = track.get("workflow").and_then(Value::as_str) == Some("pattern");
    if audio && (drums || in_patterns || track.contains_key("editor")) {
        return invalid("audio track");
    }
    // A loop belongs to the slice sampler. The sampler may still wait for its loop.
    if track.contains_key("sampler") && (preset.as_deref() != Some(SAMPLER_PRESET) || drums) {
        return invalid("sampler track");
    }
    let more_loops = optional(track.get("moreLoops"), |value| {
        list(value, "sampler loops", MAX_LOOPS - 1)?
            .iter()
            .map(|value| {
                let id = ids.take(record(Some(value), "sampler loop")?.get("id"))?;
                let sampler = sampler_loop(Some(value))?;
                Ok(FurtherLoop { id, sampler })
            })
            .collect::<Checked<Vec<_>>>()
    })?
    .unwrap_or_default();
    if !more_loops.is_empty() && !track.contains_key("sampler") {
        return invalid("sampler loops");
    }
    let drum_shapes = optional(track.get("drumShapes"), drum_shapes)?.unwrap_or_default();
    let filter = optional(track.get("filter"), filter)?;
    let tone = optional(track.get("tone"), tone)?.flatten();
    let effects = optional(track.get("effects"), |x| effects(x, ids))?.unwrap_or_default();
    let mut automation = Automation::new();
    if let Some(lanes) = optional(track.get("automation"), |x| record(x, "track automation"))? {
        let controls: Vec<&str> = lanes
            .keys()
            .map(String::as_str)
            .filter(|name| is_control_lane(name))
            .collect();
        if controls.len() > MAX_CONTROL_LANES {
            return invalid("automation lanes");
        }
        // A lane that this version does not know is left out.
        for name in TRACK_LANES.into_iter().chain(controls) {
            if let Some(points) = lanes.get(name) {
                automation.insert(
                    name.into(),
                    lane(points, name, duration, track.get("name"))?,
                );
            }
        }
    }
    let (replaced_preset, replaced_patch) = replaced.unzip();
    Ok(Track {
        id: ids.take(track.get("id"))?,
        name: text(track.get("name"), "track name")?,
        kind,
        role: text(track.get("role"), "track role")?,
        editor: optional(track.get("editor"), |x| {
            choice(x, Editor::from_word, "track editor")
        })?,
        workflow: optional(track.get("workflow"), |x| {
            choice(x, Workflow::from_word, "track workflow")
        })?,
        color: optional(track.get("color"), |x| {
            int(x, 0.0, (COLORS - 1) as f64, "track color")
        })?
        .map(|x| x as u8),
        preset_id: replaced_preset.map(str::to_owned).or(preset),
        channel: int(track.get("channel"), 0.0, 15.0, "MIDI channel")? as u8,
        muted: flag(track.get("muted"), "track mute")?,
        solo: flag(track.get("solo"), "track solo")?,
        gain: number(track.get("gain"), 0.0, 1.0, "track gain")?,
        trim_db: trim(track.get("trimDb"), "track trim")?,
        pan: number(track.get("pan"), -1.0, 1.0, "track pan")?,
        locked: flag(track.get("locked"), "track lock")?,
        automation,
        effects,
        hiisi: optional(track.get("tb303"), hiisi)?,
        patch: optional(track.get("patch"), patch)?.or(replaced_patch),
        sampler: optional(track.get("sampler"), sampler_loop)?,
        more_loops,
        drum_levels: optional(track.get("drumLevels"), drum_levels)?,
        drum_shapes,
        tone,
        filter,
        group_id: optional(track.get("groupId"), id)?,
    })
}

fn note(value: &Value, ids: &mut Ids, length: u32) -> Checked<Note> {
    let note = record(Some(value), "note")?;
    let id = ids.take(note.get("id"))?;
    let (start_tick, duration_ticks) = span(note, length, "note")?;
    Ok(Note {
        id,
        start_tick,
        duration_ticks,
        pitch: int(note.get("pitch"), 0.0, 127.0, "note pitch")? as u8,
        velocity: int(note.get("velocity"), 1.0, 127.0, "note velocity")? as u8,
        slide: optional(note.get("slide"), |x| flag(x, "note slide"))?,
        accent: optional(note.get("accent"), |x| flag(x, "note accent"))?,
        lyric: optional(note.get("lyric"), |x| words(x, "note lyric"))?,
        origin: choice(note.get("origin"), Origin::from_word, "note origin")?,
        locked: flag(note.get("locked"), "note lock")?,
    })
}

fn patterns(input: &Object, ids: &mut Ids, tracks: &[Track]) -> Checked<Vec<Arc<Pattern>>> {
    let loops: HashSet<&str> = tracks
        .iter()
        .flat_map(|track| track.more_loops.iter().map(|x| x.id.as_str()))
        .collect();
    let mut stored = 0;
    list(input.get("patterns"), "patterns", MAX_EVENTS)?
        .iter()
        .map(|value| {
            let pattern = record(Some(value), "pattern")?;
            let length = int(pattern.get("lengthTicks"), 1.0, MAX_TICK, "pattern length")? as u32;
            let notes = list(pattern.get("notes"), "notes", MAX_EVENTS - stored)?;
            stored += notes.len();
            let loop_id = optional(pattern.get("loopId"), id)?;
            if loop_id.as_deref().is_some_and(|id| !loops.contains(id)) {
                return invalid("pattern loop");
            }
            Ok(Arc::new(Pattern {
                id: ids.take(pattern.get("id"))?,
                length_ticks: length,
                number: optional(pattern.get("number"), |x| {
                    int(x, 1.0, MAX_EVENTS as f64, "pattern number")
                })?
                .map(|x| x as u32),
                kind: optional(pattern.get("type"), |x| {
                    choice(x, PatternType::from_word, "pattern type")
                })?,
                track_id: optional(pattern.get("trackId"), id)?,
                loop_id,
                notes: notes
                    .iter()
                    .map(|value| note(value, ids, length))
                    .collect::<Checked<_>>()?,
            }))
        })
        .collect()
}

/// Whether a drum pattern meets a drum track, and another pattern another track
fn fits(pattern: &Pattern, track: &Track) -> bool {
    pattern
        .kind
        .is_none_or(|kind| (kind == PatternType::Drums) == track.is_drums())
}

fn clips(
    input: &Object,
    ids: &mut Ids,
    tracks: &HashMap<&str, &Track>,
    patterns: &[Arc<Pattern>],
    duration: u32,
) -> Checked<Vec<Clip>> {
    let patterns: HashMap<&str, &Pattern> = patterns
        .iter()
        .map(|pattern| (pattern.id.as_str(), &**pattern))
        .collect();
    let mut played = 0;
    list(input.get("clips"), "clips", MAX_EVENTS)?
        .iter()
        .map(|value| {
            let clip = record(Some(value), "clip")?;
            let track_id = id(clip.get("trackId"))?;
            let pattern_id = id(clip.get("patternId"))?;
            let (Some(pattern), Some(track)) = (
                patterns.get(pattern_id.as_str()),
                tracks.get(track_id.as_str()),
            ) else {
                return invalid("clip reference");
            };
            if track.kind == TrackKind::Audio {
                return invalid("pattern on an audio track");
            }
            if !fits(pattern, track) {
                return invalid("pattern and track type");
            }
            let (start_tick, duration_ticks) = span(clip, duration, "clip")?;
            let repeat = flag(clip.get("repeat"), "clip repeat")?;
            let transpose = int(clip.get("transpose"), -127.0, 127.0, "clip transpose")? as i16;
            played += pattern.notes.len() * repetitions(duration_ticks, repeat, pattern) as usize;
            if played > MAX_EVENTS {
                return invalid("compiled note count");
            }
            let off_scale = |note: &Note| !(0..=127).contains(&(i16::from(note.pitch) + transpose));
            if pattern.notes.iter().any(off_scale) {
                return invalid("transposed pitch");
            }
            Ok(Clip {
                id: ids.take(clip.get("id"))?,
                track_id,
                pattern_id,
                start_tick,
                duration_ticks,
                repeat,
                transpose,
            })
        })
        .collect()
}

fn harmony(input: &Object, ids: &mut Ids, duration: u32) -> Checked<Vec<Chord>> {
    list(input.get("harmony"), "harmony", MAX_EVENTS)?
        .iter()
        .map(|value| {
            let chord = record(Some(value), "chord")?;
            let id = ids.take(chord.get("id"))?;
            let (start_tick, duration_ticks) = span(chord, duration, "chord")?;
            Ok(Chord {
                id,
                start_tick,
                duration_ticks,
                root: int(chord.get("root"), 0.0, 11.0, "chord root")? as u8,
                quality: text(chord.get("quality"), "chord quality")?,
                extensions: list(chord.get("extensions"), "chord extensions", 12)?
                    .iter()
                    .map(|x| Ok(int(Some(x), 1.0, 127.0, "chord extension")? as u8))
                    .collect::<Checked<_>>()?,
                inversion: int(chord.get("inversion"), 0.0, 11.0, "chord inversion")? as u8,
            })
        })
        .collect()
}

fn recordings(value: Option<&Value>, ids: &mut Ids) -> Checked<Vec<Recording>> {
    list(value, "audio", MAX_RECORDINGS)?
        .iter()
        .map(|value| {
            let asset = record(Some(value), "recording")?;
            let whole =
                |key: &str, min: f64, max: f64, field: &str| int(asset.get(key), min, max, field);
            Ok(Recording {
                id: ids.take(asset.get("id"))?,
                name: text(asset.get("name"), "recording name")?,
                file: sound_file(asset.get("file"))?,
                frames: whole("frames", 1.0, MAX_FRAMES, "recording length")? as u32,
                sample_rate: whole("sampleRate", 3000.0, 768_000.0, "recording sample rate")?
                    as u32,
                channels: whole("channels", 1.0, 32.0, "recording channels")? as u8,
                peaks: list(asset.get("peaks"), "recording outline", MAX_PEAKS)?
                    .iter()
                    .map(|x| Ok(int(Some(x), 0.0, 255.0, "recording outline")? as u8))
                    .collect::<Checked<_>>()?,
            })
        })
        .collect()
}

/// Every loop lies inside a recording of the project.
fn loops_resolve(tracks: &[Track], recordings: &HashMap<&str, &Recording>) -> Checked<()> {
    for track in tracks {
        let more = track.more_loops.iter().map(|x| &x.sampler);
        for sampler in track.sampler.iter().chain(more) {
            let Some(recording) = recordings.get(sampler.audio_id.as_str()) else {
                return invalid("sampler recording");
            };
            let slices = sampler.slices.iter().map(|x| (x.start, x.frames));
            if slices
                .chain([(sampler.start, sampler.frames)])
                .any(|(start, frames)| {
                    u64::from(start) + u64::from(frames) > recording.frames.into()
                })
            {
                return invalid("slice outside its recording");
            }
        }
    }
    Ok(())
}

fn audio_clips(
    value: Option<&Value>,
    ids: &mut Ids,
    tracks: &HashMap<&str, &Track>,
    recordings: &HashMap<&str, &Recording>,
    duration: u32,
) -> Checked<Vec<AudioClip>> {
    list(value, "audio clips", MAX_AUDIO_CLIPS)?
        .iter()
        .map(|value| {
            let clip = record(Some(value), "audio clip")?;
            let track_id = id(clip.get("trackId"))?;
            let audio_id = id(clip.get("audioId"))?;
            let track = tracks.get(track_id.as_str());
            let recording = recordings.get(audio_id.as_str());
            let Some(recording) =
                recording.filter(|_| track.is_some_and(|x| x.kind == TrackKind::Audio))
            else {
                return invalid("audio clip reference");
            };
            let (start_tick, duration_ticks) = span(clip, duration, "audio clip")?;
            let id = ids.take(clip.get("id"))?;
            let last = f64::from(recording.frames) - 1.0;
            let offset = int(clip.get("offsetFrames"), 0.0, last, "audio clip offset")?;
            let gain_db = optional(clip.get("gainDb"), |x| {
                number(x, -48.0, 12.0, "audio clip gain")
            })?
            .filter(|db| *db != 0.0);
            let fade = |key: &str| -> Checked<u32> {
                let most = f64::from(duration_ticks);
                let ticks = optional(clip.get(key), |x| int(x, 0.0, most, "audio clip fade"))?;
                Ok(ticks.unwrap_or(0.0) as u32)
            };
            let (fade_in, fade_out) = (fade("fadeInTicks")?, fade("fadeOutTicks")?);
            if fade_in + fade_out > duration_ticks {
                return invalid("audio clip fades");
            }
            Ok(AudioClip {
                id,
                track_id,
                audio_id,
                start_tick,
                duration_ticks,
                offset_frames: offset as u32,
                gain_db,
                fade_in_ticks: (fade_in > 0).then_some(fade_in),
                fade_out_ticks: (fade_out > 0).then_some(fade_out),
            })
        })
        .collect()
}

fn sections(
    input: &Object,
    ids: &mut Ids,
    harmony: &[Chord],
    duration: u32,
) -> Checked<Vec<Section>> {
    let chords: HashMap<&str, &Chord> = harmony
        .iter()
        .map(|chord| (chord.id.as_str(), chord))
        .collect();
    list(input.get("sections"), "sections", MAX_EVENTS)?
        .iter()
        .map(|value| {
            let section = record(Some(value), "section")?;
            let (start_tick, duration_ticks) = span(section, duration, "section")?;
            let chord_ids = list(
                section.get("chordIds"),
                "section chord references",
                MAX_EVENTS,
            )?
            .iter()
            .map(|x| id(Some(x)))
            .collect::<Checked<Vec<_>>>()?;
            if chord_ids.iter().collect::<HashSet<_>>().len() != chord_ids.len() {
                return invalid("duplicate section chord reference");
            }
            let inside = |id: &String| {
                chords.get(id.as_str()).is_some_and(|chord| {
                    chord.start_tick >= start_tick
                        && chord.start_tick + chord.duration_ticks <= start_tick + duration_ticks
                })
            };
            if !chord_ids.iter().all(inside) {
                return invalid("section chord reference");
            }
            Ok(Section {
                id: ids.take(section.get("id"))?,
                label: text(section.get("label"), "section label")?,
                manual_duration: optional(section.get("manualDuration"), |x| {
                    flag(x, "section duration mode")
                })?,
                role: choice(section.get("role"), SectionRole::from_word, "section role")?,
                start_tick,
                duration_ticks,
                energy: number(section.get("energy"), 0.0, 1.0, "section energy")?,
                chord_ids,
            })
        })
        .collect()
}

fn lyrics(value: Option<&Value>, ids: &mut Ids, duration: u32) -> Checked<Vec<LyricLine>> {
    let mut lines = list(value, "lyrics", MAX_LYRIC_LINES)?
        .iter()
        .map(|value| {
            // The web version takes a list here for an object without the fields.
            let none = Object::new();
            let line = match value {
                Value::Object(line) => line,
                Value::Array(_) => &none,
                _ => return invalid("lyric line"),
            };
            let text = words(line.get("text"), "lyric text")?;
            let end = f64::from(duration);
            let start = int(line.get("startTick"), 0.0, end, "lyric time")?;
            let length = int(line.get("durationTicks"), 1.0, end - start, "lyric time")?;
            Ok(LyricLine {
                id: ids.take(line.get("id"))?,
                text,
                start_tick: start as u32,
                duration_ticks: length as u32,
            })
        })
        .collect::<Checked<Vec<_>>>()?;
    lines.sort_by_key(|line| line.start_tick);
    if lines
        .windows(2)
        .any(|x| x[0].start_tick + x[0].duration_ticks > x[1].start_tick)
    {
        return invalid("lyric overlap");
    }
    Ok(lines)
}

/// Read a project from the text of a `project.json`.
pub fn parse(json: &str) -> Checked<Project> {
    match serde_json::from_str(json) {
        Ok(value) => validate(&value),
        Err(_) => invalid("JSON"),
    }
}

/// Check a project from outside and keep only what this version knows.
pub fn validate(value: &Value) -> Checked<Project> {
    let input = record(Some(value), "snapshot")?;
    if !is_number(input.get("schemaVersion"), f64::from(SCHEMA_VERSION)) {
        return invalid("schema version");
    }
    let project_id = id(input.get("projectId"))?;
    let mut ids = Ids(HashSet::from([project_id.clone()]));
    let duration = int(input.get("durationTicks"), 1.0, MAX_TICK, "duration")? as u32;
    let tempo = record(
        list(input.get("tempoMap"), "tempo map", 1)?.first(),
        "tempo",
    )?;
    let meter = record(
        list(input.get("meterMap"), "meter map", 1)?.first(),
        "meter",
    )?;
    if !(is_number(tempo.get("startTick"), 0.0)
        && is_number(meter.get("startTick"), 0.0)
        && is_number(meter.get("numerator"), 4.0)
        && is_number(meter.get("denominator"), 4.0))
    {
        return invalid("tempo and meter");
    }
    let key = record(input.get("key"), "key")?;
    let tracks = list(input.get("tracks"), "tracks", 65_534)?
        .iter()
        .map(|value| track(value, &mut ids, duration))
        .collect::<Checked<Vec<_>>>()?;
    let groups = optional(input.get("groups"), |value| {
        list(value, "groups", MAX_GROUPS)?
            .iter()
            .map(|value| group(value, &mut ids, duration))
            .collect::<Checked<Vec<_>>>()
    })?
    .unwrap_or_default();
    let known: HashSet<&str> = groups.iter().map(|group| group.id.as_str()).collect();
    if tracks
        .iter()
        .filter_map(|track| track.group_id.as_deref())
        .any(|id| !known.contains(id))
    {
        return invalid("track group");
    }
    if !stand_together(&tracks) {
        return invalid("order of the tracks of a group");
    }
    if !sidechains_resolve(&tracks, &groups) {
        return invalid("sidechain track");
    }
    if sidechain_circle(&tracks, &groups) {
        return invalid("sidechain circle through groups");
    }
    let patterns = patterns(input, &mut ids, &tracks)?;
    let by_id: HashMap<&str, &Track> = tracks
        .iter()
        .map(|track| (track.id.as_str(), track))
        .collect();
    for pattern in &patterns {
        let Some(id) = pattern.track_id.as_deref() else {
            continue;
        };
        let Some(track) = by_id.get(id) else {
            return invalid("pattern track");
        };
        if track.kind == TrackKind::Audio {
            return invalid("pattern on an audio track");
        }
        if !fits(pattern, track) {
            return invalid("pattern and track type");
        }
    }
    let clips = clips(input, &mut ids, &by_id, &patterns, duration)?;
    let harmony = harmony(input, &mut ids, duration)?;
    let recordings = optional(input.get("audio"), |x| recordings(x, &mut ids))?.unwrap_or_default();
    let sounds: HashMap<&str, &Recording> = recordings
        .iter()
        .map(|recording| (recording.id.as_str(), recording))
        .collect();
    loops_resolve(&tracks, &sounds)?;
    let audio_clips = optional(input.get("audioClips"), |value| {
        audio_clips(value, &mut ids, &by_id, &sounds, duration)
    })?
    .unwrap_or_default();
    let sections = sections(input, &mut ids, &harmony, duration)?;
    let lyrics =
        optional(input.get("lyrics"), |x| lyrics(x, &mut ids, duration))?.unwrap_or_default();
    let whole = |key: &str, min: f64, max: f64, field: &str| int(input.get(key), min, max, field);
    Ok(Project {
        schema_version: SCHEMA_VERSION,
        project_id,
        title: text(input.get("title"), "title")?,
        revision_id: whole("revisionId", 0.0, LAST_REVISION as f64, "revision")? as u64,
        ppq: match input.get("ppq") {
            ppq if is_number(ppq, 480.0) => 480,
            ppq if is_number(ppq, 960.0) => 960,
            _ => return invalid("PPQ"),
        },
        duration_ticks: duration,
        song_end_tick: optional(input.get("songEndTick"), |x| {
            int(x, 1.0, f64::from(duration), "song end")
        })?
        .map(|x| x as u32),
        master_gain: optional(input.get("masterGain"), |x| {
            number(x, 0.0, 1.0, "master gain")
        })?,
        tempo_map: [Tempo {
            start_tick: 0,
            bpm: number(tempo.get("bpm"), 20.0, 300.0, "tempo BPM")?,
        }],
        meter_map: [Meter {
            start_tick: 0,
            numerator: 4,
            denominator: 4,
        }],
        key: Key {
            root: int(key.get("root"), 0.0, 11.0, "key root")? as u8,
            mode: choice(key.get("mode"), Mode::from_word, "key mode")?,
        },
        tracks,
        groups,
        patterns,
        clips,
        sections,
        harmony,
        recordings,
        audio_clips,
        lyrics,
    })
}
