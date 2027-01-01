//! Written by `npm run build:native` from the TypeScript of the studio. Do not edit.
#![allow(clippy::all, clippy::excessive_precision, clippy::approx_constant)]

use aeon_dsp::{Param, Program};

pub const COUNT: usize = 35;

pub const PICK: usize = 0;
pub const PICK_TONE: usize = 1;
pub const PICK_POSITION: usize = 2;
pub const VOICES: usize = 3;
pub const CHORD: usize = 4;
pub const SUSTAIN: usize = 5;
pub const DAMP: usize = 6;
pub const GLIDE: usize = 7;
pub const MUTE_MODE: usize = 8;
pub const MUTE_TIME: usize = 9;
pub const MUTE_TONE: usize = 10;
pub const TIGHT: usize = 11;
pub const DRIVE: usize = 12;
pub const LOW_CUT: usize = 13;
pub const VOICE: usize = 14;
pub const PRESENCE: usize = 15;
pub const TONE: usize = 16;
pub const CABINET: usize = 17;
pub const FLANGER: usize = 18;
pub const FLANGER_RATE: usize = 19;
pub const FLANGER_DEPTH: usize = 20;
pub const FLANGER_FEEDBACK: usize = 21;
pub const FLANGER_MIX: usize = 22;
pub const WAH: usize = 23;
pub const WAH_PEDAL: usize = 24;
pub const WAH_ENVELOPE: usize = 25;
pub const WAH_RATE: usize = 26;
pub const WAH_SWEEP: usize = 27;
pub const WAH_PEAK: usize = 28;
pub const WIDTH: usize = 29;
pub const DETUNE: usize = 30;
pub const LOOSE: usize = 31;
pub const ACCENT: usize = 32;
pub const VELOCITY: usize = 33;
pub const VOLUME: usize = 34;

pub const PARAMS: [Param; COUNT] = [
    Param { id: "pick", label: "Pick", group: "Pick", min: 0.0, max: 1.0, initial: 0.6, options: &[] },
    Param { id: "pickTone", label: "Tone", group: "Pick", min: 0.0, max: 1.0, initial: 0.6, options: &[] },
    Param { id: "pickPosition", label: "Position", group: "Pick", min: 0.0, max: 1.0, initial: 0.35, options: &[] },
    Param { id: "voices", label: "Voices", group: "Strings", min: 0.0, max: 1.0, initial: 0.0, options: &["Mono", "Chords"] },
    Param { id: "chord", label: "Chord", group: "Strings", min: 0.0, max: 4.0, initial: 0.0, options: &["Single", "Fifth", "Fourth", "Octave", "Fifth + octave"] },
    Param { id: "sustain", label: "Sustain", group: "Strings", min: 0.0, max: 1.0, initial: 0.75, options: &[] },
    Param { id: "damp", label: "Damp", group: "Strings", min: 0.0, max: 1.0, initial: 0.6, options: &[] },
    Param { id: "glide", label: "Slide", group: "Strings", min: 0.0, max: 1.0, initial: 0.5670679018985314, options: &[] },
    Param { id: "muteMode", label: "Mute", group: "Mute", min: 0.0, max: 4.0, initial: 2.0, options: &["Off", "Under 1/32", "Under 1/16", "Under 1/8", "All"] },
    Param { id: "muteTime", label: "Length", group: "Mute", min: 0.0, max: 1.0, initial: 0.5113915944693856, options: &[] },
    Param { id: "muteTone", label: "Tone", group: "Mute", min: 0.0, max: 1.0, initial: 0.45, options: &[] },
    Param { id: "tight", label: "Tight", group: "Amp", min: 0.0, max: 1.0, initial: 0.5, options: &[] },
    Param { id: "drive", label: "Drive", group: "Amp", min: 0.0, max: 1.0, initial: 0.5, options: &[] },
    Param { id: "lowCut", label: "Low cut", group: "Cabinet", min: 0.0, max: 1.0, initial: 0.5, options: &[] },
    Param { id: "voice", label: "Voice", group: "Cabinet", min: 0.0, max: 1.0, initial: 0.5, options: &[] },
    Param { id: "presence", label: "Presence", group: "Cabinet", min: 0.0, max: 1.0, initial: 0.5, options: &[] },
    Param { id: "tone", label: "Tone", group: "Cabinet", min: 0.0, max: 1.0, initial: 0.6769924925288455, options: &[] },
    Param { id: "cabinet", label: "Cabinet", group: "Cabinet", min: 0.0, max: 1.0, initial: 0.5959220203575702, options: &[] },
    Param { id: "flanger", label: "Flanger", group: "Flanger", min: 0.0, max: 2.0, initial: 0.0, options: &["Off", "Before drive", "After drive"] },
    Param { id: "flangerRate", label: "Rate", group: "Flanger", min: 0.0, max: 1.0, initial: 0.6730747100311667, options: &[] },
    Param { id: "flangerDepth", label: "Depth", group: "Flanger", min: 0.0, max: 1.0, initial: 0.6, options: &[] },
    Param { id: "flangerFeedback", label: "Feedback", group: "Flanger", min: 0.0, max: 1.0, initial: 0.6, options: &[] },
    Param { id: "flangerMix", label: "Mix", group: "Flanger", min: 0.0, max: 1.0, initial: 1.0, options: &[] },
    Param { id: "wah", label: "Wah", group: "Wah", min: 0.0, max: 2.0, initial: 0.0, options: &["Off", "Before drive", "After drive"] },
    Param { id: "wahPedal", label: "Pedal", group: "Wah", min: 0.0, max: 1.0, initial: 0.2, options: &[] },
    Param { id: "wahEnvelope", label: "Envelope", group: "Wah", min: 0.0, max: 1.0, initial: 0.6, options: &[] },
    Param { id: "wahRate", label: "Rate", group: "Wah", min: 0.0, max: 1.0, initial: 0.7705244525331133, options: &[] },
    Param { id: "wahSweep", label: "Sweep", group: "Wah", min: 0.0, max: 1.0, initial: 0.0, options: &[] },
    Param { id: "wahPeak", label: "Peak", group: "Wah", min: 0.0, max: 1.0, initial: 0.6, options: &[] },
    Param { id: "width", label: "Width", group: "Double", min: 0.0, max: 1.0, initial: 0.0, options: &[] },
    Param { id: "detune", label: "Detune", group: "Double", min: 0.0, max: 1.0, initial: 0.3, options: &[] },
    Param { id: "loose", label: "Loose", group: "Double", min: 0.0, max: 1.0, initial: 0.35, options: &[] },
    Param { id: "accent", label: "Accent", group: "Output", min: 0.0, max: 1.0, initial: 0.4166666666666667, options: &[] },
    Param { id: "velocity", label: "Velocity", group: "Output", min: 0.0, max: 1.0, initial: 0.35, options: &[] },
    Param { id: "volume", label: "Volume", group: "Output", min: 0.0, max: 1.0, initial: 0.7, options: &[] },
];

pub const PROGRAMS: &[Program] = &[
    Program { id: "tight-riff", name: "Tight riff", category: "Riff", values: &[(5, 0.95), (6, 0.75), (12, 0.25), (0, 0.9), (14, 0.2), (15, 0.7), (29, 0.5)] },
    Program { id: "dark-chug", name: "Dark chug", category: "Riff", values: &[(5, 0.95), (6, 0.75), (12, 0.25), (0, 0.9), (14, 0.2), (15, 0.7), (16, 0.5721250285404937), (10, 0.3), (29, 0.0)] },
    Program { id: "heavy-double", name: "Heavy double", category: "Riff", values: &[(5, 0.95), (6, 0.45), (12, 0.7916666666666666), (0, 0.6), (16, 0.915417413290142), (14, 0.65), (15, 0.7), (17, 0.6933545152254854), (29, 1.0), (34, 0.66)] },
    Program { id: "machine-chug", name: "Machine chug", category: "Riff", values: &[(5, 0.95), (6, 0.45), (12, 0.7916666666666666), (0, 0.8), (16, 0.915417413290142), (14, 0.65), (15, 0.7), (17, 0.6933545152254854), (8, 4.0), (9, 0.22629438553091683), (10, 0.6), (11, 0.6248229167291296), (32, 0.5833333333333334), (29, 0.7), (31, 0.1), (34, 0.78)] },
    Program { id: "bright-crunch", name: "Bright crunch", category: "Riff", values: &[(5, 0.85), (6, 0.35), (12, 0.16666666666666666), (0, 0.8), (1, 0.8), (2, 0.15), (16, 0.8807875396193516), (14, 0.75), (15, 0.6), (17, 0.8214854316157565), (33, 0.6), (29, 0.4), (34, 0.8)] },
    Program { id: "narrow-band", name: "Narrow band", category: "Riff", values: &[(5, 0.95), (6, 0.75), (12, 0.5833333333333334), (0, 0.9), (14, 0.45), (15, 1.0), (13, 0.9), (16, 0.5924099058189876), (17, 0.15674799454802746), (29, 0.0), (34, 0.6)] },
    Program { id: "power-fifths", name: "Power fifths", category: "Power chord", values: &[(5, 0.95), (6, 0.75), (12, 0.4166666666666667), (0, 0.9), (14, 0.2), (15, 0.7), (4, 1.0), (29, 0.5), (34, 0.63)] },
    Program { id: "heavy-fifths", name: "Heavy fifths", category: "Power chord", values: &[(5, 0.95), (6, 0.45), (12, 0.7916666666666666), (0, 0.6), (16, 0.915417413290142), (14, 0.65), (15, 0.7), (17, 0.6933545152254854), (4, 4.0), (11, 0.5838972561904183), (29, 1.0), (31, 0.5), (34, 0.62)] },
    Program { id: "low-fourths", name: "Low fourths", category: "Power chord", values: &[(5, 0.95), (6, 0.75), (12, 0.5), (0, 0.9), (14, 0.2), (15, 0.7), (4, 2.0), (16, 0.6113851412715186), (11, 0.5981040045018439), (29, 0.6), (34, 0.58)] },
    Program { id: "octave-riff", name: "Octave riff", category: "Power chord", values: &[(5, 0.95), (6, 0.45), (12, 0.625), (0, 0.6), (16, 0.915417413290142), (14, 0.65), (15, 0.7), (17, 0.6933545152254854), (4, 3.0), (29, 0.8), (34, 0.6)] },
    Program { id: "singing-lead", name: "Singing lead", category: "Lead", values: &[(5, 1.0), (6, 0.4), (12, 0.875), (0, 0.6), (16, 0.915417413290142), (14, 0.65), (15, 0.7), (17, 0.6933545152254854), (8, 0.0), (2, 0.6), (7, 0.6327183637591292), (29, 0.3), (30, 0.2)] },
    Program { id: "slow-bends", name: "Slow bends", category: "Lead", values: &[(5, 1.0), (6, 0.75), (12, 0.6666666666666666), (0, 0.9), (14, 0.2), (15, 0.7), (8, 0.0), (16, 0.7425998437861725), (7, 0.8635706601997611), (29, 0.4)] },
    Program { id: "octave-lead", name: "Octave lead", category: "Lead", values: &[(5, 1.0), (6, 0.45), (12, 0.7916666666666666), (0, 0.6), (16, 0.915417413290142), (14, 0.65), (15, 0.7), (17, 0.6933545152254854), (8, 0.0), (4, 3.0), (7, 0.5254612271806532), (29, 0.6), (34, 0.6)] },
    Program { id: "wah-lead", name: "Wah lead", category: "Lead", values: &[(5, 1.0), (6, 0.45), (12, 0.7083333333333334), (0, 0.6), (16, 0.915417413290142), (14, 0.65), (15, 0.7), (17, 0.6933545152254854), (8, 0.0), (23, 1.0), (24, 0.25), (25, 0.8), (28, 0.7), (7, 0.6327183637591292), (29, 0.3), (34, 0.64)] },
    Program { id: "open-chords", name: "Open chords", category: "Chords", values: &[(3, 1.0), (8, 0.0), (5, 0.95), (6, 0.45), (0, 0.5), (15, 0.6), (12, 0.8333333333333334), (29, 0.5), (34, 0.65)] },
    Program { id: "crunch-chords", name: "Crunch chords", category: "Chords", values: &[(3, 1.0), (8, 0.0), (5, 0.95), (6, 0.35), (0, 0.7), (15, 0.6), (12, 0.20833333333333334), (16, 0.8415274268883269), (17, 0.7526700149055977), (33, 0.6), (29, 0.6)] },
    Program { id: "dark-wall", name: "Dark wall", category: "Chords", values: &[(3, 1.0), (8, 0.0), (5, 0.95), (6, 0.6), (0, 0.5), (15, 0.6), (12, 0.9583333333333334), (16, 0.5503362395236371), (14, 0.25), (29, 1.0), (31, 0.6), (34, 0.65)] },
    Program { id: "flanger-wall", name: "Flanger wall", category: "Flanger and wah", values: &[(3, 1.0), (8, 0.0), (5, 0.95), (6, 0.45), (0, 0.5), (15, 0.6), (12, 0.8333333333333334), (18, 2.0), (19, 0.7751824744292234), (20, 0.7), (21, 0.7), (29, 0.5)] },
    Program { id: "jet-wall", name: "Jet wall", category: "Flanger and wah", values: &[(3, 1.0), (8, 0.0), (5, 0.95), (6, 0.45), (0, 0.5), (15, 0.6), (12, 0.8333333333333334), (18, 2.0), (19, 0.25294393236081936), (20, 1.0), (21, 0.85), (29, 0.7), (34, 0.63)] },
    Program { id: "swirling-drive", name: "Swirling drive", category: "Flanger and wah", values: &[(3, 1.0), (8, 0.0), (5, 0.95), (6, 0.45), (0, 0.5), (15, 0.6), (12, 0.7083333333333334), (18, 1.0), (19, 0.5798692223296527), (20, 0.8), (21, 0.5), (29, 0.5), (34, 0.64)] },
    Program { id: "wah-wall", name: "Auto-wah wall", category: "Flanger and wah", values: &[(3, 1.0), (8, 0.0), (5, 0.95), (6, 0.45), (0, 0.5), (15, 0.6), (12, 0.8333333333333334), (23, 2.0), (26, 0.7705244525331133), (27, 0.6), (24, 0.15), (25, 0.25), (29, 0.5)] },
    Program { id: "talking-chords", name: "Talking chords", category: "Flanger and wah", values: &[(3, 1.0), (8, 0.0), (5, 0.95), (6, 0.45), (0, 0.5), (15, 0.6), (12, 0.75), (23, 1.0), (26, 0.6257415019191551), (27, 0.7), (24, 0.1), (25, 0.3), (28, 0.75), (29, 0.5), (34, 0.63)] },
    Program { id: "wah-riff", name: "Wah riff", category: "Flanger and wah", values: &[(5, 0.95), (6, 0.75), (12, 0.5), (0, 0.9), (14, 0.2), (15, 0.7), (23, 1.0), (24, 0.2), (25, 0.9), (28, 0.7), (29, 0.4)] },
];
