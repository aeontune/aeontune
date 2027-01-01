//! Written by `npm run build:native` from the TypeScript of the studio. Do not edit.
#![allow(clippy::all, clippy::excessive_precision, clippy::approx_constant)]

use crate::tables::{TableStep, WaveTable};
use aeon_dsp::{Param, Program};

pub const COUNT: usize = 69;

pub const O1_WAVE: usize = 0;
pub const O1_TUNE: usize = 1;
pub const O1_FINE: usize = 2;
pub const O1_PW: usize = 3;
pub const O1_SYNC: usize = 4;
pub const O1_RING: usize = 5;
pub const O1_FILTER: usize = 6;
pub const O1_ATTACK: usize = 7;
pub const O1_DECAY: usize = 8;
pub const O1_SUSTAIN: usize = 9;
pub const O1_RELEASE: usize = 10;
pub const O1_DELAY: usize = 11;
pub const O2_WAVE: usize = 12;
pub const O2_TUNE: usize = 13;
pub const O2_FINE: usize = 14;
pub const O2_PW: usize = 15;
pub const O2_SYNC: usize = 16;
pub const O2_RING: usize = 17;
pub const O2_FILTER: usize = 18;
pub const O2_ATTACK: usize = 19;
pub const O2_DECAY: usize = 20;
pub const O2_SUSTAIN: usize = 21;
pub const O2_RELEASE: usize = 22;
pub const O2_DELAY: usize = 23;
pub const O3_WAVE: usize = 24;
pub const O3_TUNE: usize = 25;
pub const O3_FINE: usize = 26;
pub const O3_PW: usize = 27;
pub const O3_SYNC: usize = 28;
pub const O3_RING: usize = 29;
pub const O3_FILTER: usize = 30;
pub const O3_ATTACK: usize = 31;
pub const O3_DECAY: usize = 32;
pub const O3_SUSTAIN: usize = 33;
pub const O3_RELEASE: usize = 34;
pub const O3_DELAY: usize = 35;
pub const FILTER_MODE: usize = 36;
pub const CUTOFF: usize = 37;
pub const RESONANCE: usize = 38;
pub const KEY_TRACK: usize = 39;
pub const F_ENV: usize = 40;
pub const F_ATTACK: usize = 41;
pub const F_DECAY: usize = 42;
pub const F_SUSTAIN: usize = 43;
pub const VIB_RATE: usize = 44;
pub const VIB_DEPTH: usize = 45;
pub const VIB_DELAY: usize = 46;
pub const PWM_RATE: usize = 47;
pub const PWM_DEPTH: usize = 48;
pub const LFO_WAVE: usize = 49;
pub const LFO_SYNC: usize = 50;
pub const LFO_RATE: usize = 51;
pub const LFO_PITCH: usize = 52;
pub const LFO_CUTOFF: usize = 53;
pub const PITCH_ENV: usize = 54;
pub const PITCH_TIME: usize = 55;
pub const PITCH_TARGET: usize = 56;
pub const GLIDE: usize = 57;
pub const TABLE: usize = 58;
pub const TABLE_SPEED: usize = 59;
pub const MODE: usize = 60;
pub const ARP_SPEED: usize = 61;
pub const ARP_OCTAVES: usize = 62;
pub const OCTAVE: usize = 63;
pub const MODEL: usize = 64;
pub const SPEED: usize = 65;
pub const HARD_RESTART: usize = 66;
pub const VELOCITY: usize = 67;
pub const LEVEL: usize = 68;

pub const PARAMS: [Param; COUNT] = [
    Param { id: "o1Wave", label: "Wave", group: "Osc 1", min: 0.0, max: 8.0, initial: 3.0, options: &["Off", "Triangle", "Saw", "Pulse", "Noise", "Tri+Saw", "Tri+Pulse", "Saw+Pulse", "Tri+Saw+Pulse"] },
    Param { id: "o1Tune", label: "Tune", group: "Osc 1", min: -24.0, max: 24.0, initial: 0.0, options: &[] },
    Param { id: "o1Fine", label: "Fine", group: "Osc 1", min: -50.0, max: 50.0, initial: 0.0, options: &[] },
    Param { id: "o1Pw", label: "PW", group: "Osc 1", min: 0.0, max: 1.0, initial: 0.5, options: &[] },
    Param { id: "o1Sync", label: "Sync", group: "Osc 1", min: 0.0, max: 1.0, initial: 0.0, options: &["Off", "On"] },
    Param { id: "o1Ring", label: "Ring", group: "Osc 1", min: 0.0, max: 1.0, initial: 0.0, options: &["Off", "On"] },
    Param { id: "o1Filter", label: "Filter", group: "Osc 1", min: 0.0, max: 1.0, initial: 1.0, options: &["Off", "On"] },
    Param { id: "o1Attack", label: "Attack", group: "Env 1", min: 0.0, max: 15.0, initial: 0.0, options: &[] },
    Param { id: "o1Decay", label: "Decay", group: "Env 1", min: 0.0, max: 15.0, initial: 9.0, options: &[] },
    Param { id: "o1Sustain", label: "Sustain", group: "Env 1", min: 0.0, max: 15.0, initial: 10.0, options: &[] },
    Param { id: "o1Release", label: "Release", group: "Env 1", min: 0.0, max: 15.0, initial: 4.0, options: &[] },
    Param { id: "o1Delay", label: "Delay", group: "Env 1", min: 0.0, max: 32.0, initial: 0.0, options: &[] },
    Param { id: "o2Wave", label: "Wave", group: "Osc 2", min: 0.0, max: 8.0, initial: 0.0, options: &["Off", "Triangle", "Saw", "Pulse", "Noise", "Tri+Saw", "Tri+Pulse", "Saw+Pulse", "Tri+Saw+Pulse"] },
    Param { id: "o2Tune", label: "Tune", group: "Osc 2", min: -24.0, max: 24.0, initial: 0.0, options: &[] },
    Param { id: "o2Fine", label: "Fine", group: "Osc 2", min: -50.0, max: 50.0, initial: 0.0, options: &[] },
    Param { id: "o2Pw", label: "PW", group: "Osc 2", min: 0.0, max: 1.0, initial: 0.5, options: &[] },
    Param { id: "o2Sync", label: "Sync", group: "Osc 2", min: 0.0, max: 1.0, initial: 0.0, options: &["Off", "On"] },
    Param { id: "o2Ring", label: "Ring", group: "Osc 2", min: 0.0, max: 1.0, initial: 0.0, options: &["Off", "On"] },
    Param { id: "o2Filter", label: "Filter", group: "Osc 2", min: 0.0, max: 1.0, initial: 1.0, options: &["Off", "On"] },
    Param { id: "o2Attack", label: "Attack", group: "Env 2", min: 0.0, max: 15.0, initial: 0.0, options: &[] },
    Param { id: "o2Decay", label: "Decay", group: "Env 2", min: 0.0, max: 15.0, initial: 9.0, options: &[] },
    Param { id: "o2Sustain", label: "Sustain", group: "Env 2", min: 0.0, max: 15.0, initial: 10.0, options: &[] },
    Param { id: "o2Release", label: "Release", group: "Env 2", min: 0.0, max: 15.0, initial: 4.0, options: &[] },
    Param { id: "o2Delay", label: "Delay", group: "Env 2", min: 0.0, max: 32.0, initial: 0.0, options: &[] },
    Param { id: "o3Wave", label: "Wave", group: "Osc 3", min: 0.0, max: 8.0, initial: 0.0, options: &["Off", "Triangle", "Saw", "Pulse", "Noise", "Tri+Saw", "Tri+Pulse", "Saw+Pulse", "Tri+Saw+Pulse"] },
    Param { id: "o3Tune", label: "Tune", group: "Osc 3", min: -24.0, max: 24.0, initial: 0.0, options: &[] },
    Param { id: "o3Fine", label: "Fine", group: "Osc 3", min: -50.0, max: 50.0, initial: 0.0, options: &[] },
    Param { id: "o3Pw", label: "PW", group: "Osc 3", min: 0.0, max: 1.0, initial: 0.5, options: &[] },
    Param { id: "o3Sync", label: "Sync", group: "Osc 3", min: 0.0, max: 1.0, initial: 0.0, options: &["Off", "On"] },
    Param { id: "o3Ring", label: "Ring", group: "Osc 3", min: 0.0, max: 1.0, initial: 0.0, options: &["Off", "On"] },
    Param { id: "o3Filter", label: "Filter", group: "Osc 3", min: 0.0, max: 1.0, initial: 1.0, options: &["Off", "On"] },
    Param { id: "o3Attack", label: "Attack", group: "Env 3", min: 0.0, max: 15.0, initial: 0.0, options: &[] },
    Param { id: "o3Decay", label: "Decay", group: "Env 3", min: 0.0, max: 15.0, initial: 9.0, options: &[] },
    Param { id: "o3Sustain", label: "Sustain", group: "Env 3", min: 0.0, max: 15.0, initial: 10.0, options: &[] },
    Param { id: "o3Release", label: "Release", group: "Env 3", min: 0.0, max: 15.0, initial: 4.0, options: &[] },
    Param { id: "o3Delay", label: "Delay", group: "Env 3", min: 0.0, max: 32.0, initial: 0.0, options: &[] },
    Param { id: "filterMode", label: "Mode", group: "Filter", min: 0.0, max: 7.0, initial: 0.0, options: &["Off", "LP", "BP", "HP", "Notch", "LP+BP", "BP+HP", "All"] },
    Param { id: "cutoff", label: "Cutoff", group: "Filter", min: 0.0, max: 2047.0, initial: 1024.0, options: &[] },
    Param { id: "resonance", label: "Resonance", group: "Filter", min: 0.0, max: 15.0, initial: 0.0, options: &[] },
    Param { id: "keyTrack", label: "Key track", group: "Filter", min: 0.0, max: 1.0, initial: 0.0, options: &[] },
    Param { id: "fEnv", label: "Env", group: "Filter", min: -1.0, max: 1.0, initial: 0.0, options: &[] },
    Param { id: "fAttack", label: "Attack", group: "Filter", min: 0.0, max: 1.0, initial: 0.0, options: &[] },
    Param { id: "fDecay", label: "Decay", group: "Filter", min: 0.0, max: 1.0, initial: 0.5, options: &[] },
    Param { id: "fSustain", label: "Sustain", group: "Filter", min: 0.0, max: 1.0, initial: 0.0, options: &[] },
    Param { id: "vibRate", label: "Rate", group: "Vibrato", min: 0.0, max: 1.0, initial: 0.64624062518, options: &[] },
    Param { id: "vibDepth", label: "Depth", group: "Vibrato", min: 0.0, max: 1.0, initial: 0.0, options: &[] },
    Param { id: "vibDelay", label: "Delay", group: "Vibrato", min: 0.0, max: 1.0, initial: 0.0, options: &[] },
    Param { id: "pwmRate", label: "Rate", group: "PWM", min: 0.0, max: 1.0, initial: 0.38431089342, options: &[] },
    Param { id: "pwmDepth", label: "Depth", group: "PWM", min: 0.0, max: 1.0, initial: 0.0, options: &[] },
    Param { id: "lfoWave", label: "Wave", group: "LFO", min: 0.0, max: 3.0, initial: 0.0, options: &["Triangle", "Saw", "Square", "Random"] },
    Param { id: "lfoSync", label: "Sync", group: "LFO", min: 0.0, max: 8.0, initial: 0.0, options: &["Free", "1/1", "1/2", "1/4", "1/8", "1/8T", "1/16", "1/16T", "1/32"] },
    Param { id: "lfoRate", label: "Rate", group: "LFO", min: 0.0, max: 1.0, initial: 0.73137821316, options: &[] },
    Param { id: "lfoPitch", label: "Pitch", group: "LFO", min: 0.0, max: 1.0, initial: 0.0, options: &[] },
    Param { id: "lfoCutoff", label: "Cutoff", group: "LFO", min: 0.0, max: 1.0, initial: 0.0, options: &[] },
    Param { id: "pitchEnv", label: "Env", group: "Pitch", min: -48.0, max: 48.0, initial: 0.0, options: &[] },
    Param { id: "pitchTime", label: "Time", group: "Pitch", min: 0.0, max: 1.0, initial: 0.474781465306, options: &[] },
    Param { id: "pitchTarget", label: "To", group: "Pitch", min: 0.0, max: 3.0, initial: 0.0, options: &["All", "Osc 1", "Osc 2", "Osc 3"] },
    Param { id: "glide", label: "Glide", group: "Pitch", min: 0.0, max: 1.0, initial: 0.0, options: &[] },
    Param { id: "table", label: "Table", group: "Table", min: 0.0, max: 16.0, initial: 0.0, options: &["Off", "Octave blip", "Fifth blip", "Noise click", "Pulse start", "Saw start", "Major", "Minor", "Sus 4", "Diminished", "Seventh", "Minor 7th", "Octaves", "Fifths", "Kick", "Snare", "Tom"] },
    Param { id: "tableSpeed", label: "Speed", group: "Table", min: 1.0, max: 8.0, initial: 1.0, options: &[] },
    Param { id: "mode", label: "Mode", group: "Voice", min: 0.0, max: 5.0, initial: 0.0, options: &["Mono", "Legato", "Poly", "Arp up", "Arp down", "Arp up-down"] },
    Param { id: "arpSpeed", label: "Arp speed", group: "Voice", min: 1.0, max: 8.0, initial: 1.0, options: &[] },
    Param { id: "arpOctaves", label: "Arp oct", group: "Voice", min: 1.0, max: 3.0, initial: 1.0, options: &["1", "2", "3"] },
    Param { id: "octave", label: "Octave", group: "Voice", min: -2.0, max: 2.0, initial: 0.0, options: &["-2", "-1", "0", "+1", "+2"] },
    Param { id: "model", label: "Model", group: "Chip", min: 0.0, max: 1.0, initial: 0.0, options: &["Early", "Late"] },
    Param { id: "speed", label: "Speed", group: "Chip", min: 0.0, max: 3.0, initial: 0.0, options: &["1×", "2×", "4×", "8×"] },
    Param { id: "hardRestart", label: "Restart", group: "Chip", min: 0.0, max: 1.0, initial: 1.0, options: &["Off", "On"] },
    Param { id: "velocity", label: "Velocity", group: "Chip", min: 0.0, max: 1.0, initial: 0.5, options: &[] },
    Param { id: "level", label: "Level", group: "Chip", min: -24.0, max: 12.0, initial: 0.0, options: &[] },
];

pub const PROGRAMS: &[Program] = &[
    Program { id: "pwm-lead", name: "PWM Lead", category: "Lead", values: &[(68, -3.5), (0, 3.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 9.0), (9, 10.0), (10, 5.0), (11, 0.0), (47, 0.366725791342), (48, 0.72), (44, 0.64624062518), (45, 0.374165738677), (46, 0.418330013267)] },
    Program { id: "loader-lead", name: "Loader Lead", category: "Lead", values: &[(68, -3.0), (0, 2.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 1.0), (12, 3.0), (13, 0.0), (14, 9.0), (15, 0.35), (16, 0.0), (17, 0.0), (18, 1.0), (7, 0.0), (8, 9.0), (9, 11.0), (10, 6.0), (11, 0.0), (19, 0.0), (20, 9.0), (21, 11.0), (22, 6.0), (23, 0.0), (31, 0.0), (32, 9.0), (33, 11.0), (34, 6.0), (35, 0.0), (36, 1.0), (37, 900.0), (38, 9.0), (39, 0.5), (40, 0.244259892526), (41, 0.0), (42, 0.53724357368), (43, 0.3), (47, 0.46275642632), (48, 0.3), (44, 0.614857904659), (45, 0.331662479036), (46, 0.4472135955)] },
    Program { id: "twin-pulse", name: "Twin Pulse", category: "Lead", values: &[(68, -9.0), (0, 3.0), (1, 0.0), (2, 0.0), (3, 0.28), (4, 0.0), (5, 0.0), (6, 0.0), (12, 3.0), (13, 0.0), (14, 13.0), (15, 0.62), (16, 0.0), (17, 0.0), (18, 0.0), (7, 0.0), (8, 8.0), (9, 11.0), (10, 5.0), (11, 0.0), (19, 0.0), (20, 8.0), (21, 11.0), (22, 5.0), (23, 0.0), (31, 0.0), (32, 8.0), (33, 11.0), (34, 5.0), (35, 0.0), (47, 0.299052002251), (48, 0.35), (44, 0.675109929535), (45, 0.3), (46, 0.387298334621), (57, 0.501807509955), (60, 1.0)] },
    Program { id: "sync-lead", name: "Sync Lead", category: "Lead", values: &[(68, -3.0), (0, 2.0), (1, 12.0), (2, 0.0), (3, 0.5), (4, 1.0), (5, 0.0), (6, 0.0), (24, 0.0), (25, 0.0), (26, 0.0), (27, 0.5), (28, 0.0), (29, 0.0), (30, 1.0), (7, 0.0), (8, 9.0), (9, 12.0), (10, 5.0), (11, 0.0), (49, 0.0), (50, 0.0), (51, 0.324780382785), (52, 0.612372435696), (53, 0.0), (54, 0.0), (55, 0.525218534694), (56, 1.0), (44, 0.64624062518), (45, 0.244948974278), (46, 0.5)] },
    Program { id: "sync-sweep", name: "Sync Sweep", category: "Lead", values: &[(68, -3.5), (0, 3.0), (1, 7.0), (2, 0.0), (3, 0.4), (4, 1.0), (5, 0.0), (6, 0.0), (24, 0.0), (25, 0.0), (26, 0.0), (27, 0.5), (28, 0.0), (29, 0.0), (30, 1.0), (7, 0.0), (8, 10.0), (9, 9.0), (10, 6.0), (11, 0.0), (54, 24.0), (55, 0.717829717458), (56, 1.0)] },
    Program { id: "ring-lead", name: "Ring Lead", category: "Lead", values: &[(68, -3.0), (0, 1.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 1.0), (6, 0.0), (24, 0.0), (25, 19.0), (26, 0.0), (27, 0.5), (28, 0.0), (29, 0.0), (30, 1.0), (7, 0.0), (8, 10.0), (9, 10.0), (10, 7.0), (11, 0.0), (44, 0.580482023722), (45, 0.316227766017), (46, 0.474341649025)] },
    Program { id: "triangle-flute", name: "Triangle Flute", category: "Lead", values: &[(68, -0.5), (0, 1.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 0.0), (7, 4.0), (8, 8.0), (9, 13.0), (10, 6.0), (11, 0.0), (44, 0.594627905813), (45, 0.346410161514), (46, 0.353553390593), (58, 1.0), (59, 1.0), (63, 1.0)] },
    Program { id: "hollow-lead", name: "Hollow Lead", category: "Lead", values: &[(68, -3.0), (0, 6.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 9.0), (9, 12.0), (10, 5.0), (11, 0.0), (47, 0.414741108831), (48, 0.5), (44, 0.64624062518), (45, 0.316227766017), (46, 0.387298334621), (64, 1.0)] },
    Program { id: "octave-lead", name: "Octave Lead", category: "Lead", values: &[(68, -3.0), (0, 3.0), (1, 0.0), (2, 0.0), (3, 0.4), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 9.0), (9, 10.0), (10, 5.0), (11, 0.0), (58, 12.0), (59, 2.0), (47, 0.38431089342), (48, 0.4)] },
    Program { id: "glide-lead", name: "Glide Lead", category: "Lead", values: &[(68, -2.5), (0, 2.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 1.0), (12, 2.0), (13, 0.0), (14, -8.0), (15, 0.5), (16, 0.0), (17, 0.0), (18, 1.0), (7, 0.0), (8, 9.0), (9, 12.0), (10, 5.0), (11, 0.0), (19, 0.0), (20, 9.0), (21, 12.0), (22, 5.0), (23, 0.0), (31, 0.0), (32, 9.0), (33, 12.0), (34, 5.0), (35, 0.0), (36, 1.0), (37, 1000.0), (38, 6.0), (39, 0.8), (40, 0.170981924768), (41, 0.0), (42, 0.451984682511), (43, 0.4), (57, 0.596305591382), (44, 0.614857904659), (45, 0.316227766017), (46, 0.5), (60, 1.0)] },
    Program { id: "wah-lead", name: "Wah Lead", category: "Lead", values: &[(68, -2.5), (0, 2.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 1.0), (12, 3.0), (13, -12.0), (14, 0.0), (15, 0.3), (16, 0.0), (17, 0.0), (18, 1.0), (7, 0.0), (8, 9.0), (9, 12.0), (10, 5.0), (11, 0.0), (19, 0.0), (20, 9.0), (21, 12.0), (22, 5.0), (23, 0.0), (31, 0.0), (32, 9.0), (33, 12.0), (34, 5.0), (35, 0.0), (36, 2.0), (37, 900.0), (38, 12.0), (39, 0.0), (49, 0.0), (50, 3.0), (52, 0.0), (53, 0.215053763441)] },
    Program { id: "lazy-lead", name: "Lazy Lead", category: "Lead", values: &[(68, -3.5), (0, 2.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 1.0), (12, 2.0), (13, 0.0), (14, 10.0), (15, 0.5), (16, 0.0), (17, 0.0), (18, 1.0), (24, 2.0), (25, -12.0), (26, -7.0), (27, 0.5), (28, 0.0), (29, 0.0), (30, 1.0), (7, 8.0), (8, 9.0), (9, 13.0), (10, 8.0), (11, 0.0), (19, 8.0), (20, 9.0), (21, 13.0), (22, 8.0), (23, 0.0), (31, 8.0), (32, 9.0), (33, 13.0), (34, 8.0), (35, 0.0), (36, 1.0), (37, 1000.0), (38, 4.0), (39, 0.5), (44, 0.542481250361), (45, 0.474341649025), (46, 0.547722557505), (57, 0.685864691161), (60, 1.0)] },
    Program { id: "filter-bass", name: "Filter Bass", category: "Bass", values: &[(68, 0.5), (0, 2.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 1.0), (7, 0.0), (8, 8.0), (9, 9.0), (10, 3.0), (11, 0.0), (36, 1.0), (37, 620.0), (38, 13.0), (39, 0.0), (40, 0.205178309722), (41, 0.0), (42, 0.34706731974), (43, 0.1)] },
    Program { id: "pulse-bass", name: "Pulse Bass", category: "Bass", values: &[(68, -3.0), (0, 3.0), (1, 0.0), (2, 0.0), (3, 0.22), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 8.0), (9, 8.0), (10, 3.0), (11, 0.0), (58, 1.0), (59, 1.0), (47, 0.530430215411), (48, 0.2)] },
    Program { id: "click-bass", name: "Click Bass", category: "Bass", values: &[(68, -3.0), (0, 3.0), (1, 0.0), (2, 0.0), (3, 0.35), (4, 0.0), (5, 0.0), (6, 1.0), (12, 1.0), (13, -12.0), (14, 0.0), (15, 0.5), (16, 0.0), (17, 0.0), (18, 0.0), (7, 0.0), (8, 8.0), (9, 7.0), (10, 3.0), (11, 0.0), (19, 0.0), (20, 8.0), (21, 7.0), (22, 3.0), (23, 0.0), (31, 0.0), (32, 8.0), (33, 7.0), (34, 3.0), (35, 0.0), (36, 1.0), (37, 800.0), (38, 6.0), (39, 0.0), (40, 0.146555935515), (41, 0.0), (42, 0.299052002251), (43, 0.0), (58, 3.0), (59, 1.0)] },
    Program { id: "triangle-sub", name: "Triangle Sub", category: "Bass", values: &[(68, -2.0), (0, 1.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 9.0), (9, 13.0), (10, 4.0), (11, 0.0), (66, 0.0)] },
    Program { id: "acid-64", name: "Acid Bass", category: "Bass", values: &[(68, -5.5), (0, 2.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 1.0), (7, 0.0), (8, 8.0), (9, 10.0), (10, 2.0), (11, 0.0), (36, 1.0), (37, 60.0), (38, 14.0), (39, 0.0), (40, 0.254030288227), (41, 0.0), (42, 0.324780382785), (43, 0.0), (57, 0.442816439009), (60, 1.0), (66, 0.0), (64, 1.0)] },
    Program { id: "buzz-bass", name: "Buzz Bass", category: "Bass", values: &[(68, -4.5), (0, 2.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 1.0), (12, 3.0), (13, -12.0), (14, 0.0), (15, 0.3), (16, 0.0), (17, 0.0), (18, 1.0), (24, 2.0), (25, 0.0), (26, 11.0), (27, 0.5), (28, 0.0), (29, 0.0), (30, 1.0), (7, 0.0), (8, 9.0), (9, 10.0), (10, 3.0), (11, 0.0), (19, 0.0), (20, 9.0), (21, 10.0), (22, 3.0), (23, 0.0), (31, 0.0), (32, 9.0), (33, 10.0), (34, 3.0), (35, 0.0), (36, 1.0), (37, 700.0), (38, 10.0), (39, 0.0), (40, 0.122129946263), (41, 0.0), (42, 0.451984682511), (43, 0.3)] },
    Program { id: "hard-bass", name: "Hard Bass", category: "Bass", values: &[(68, -6.0), (0, 3.0), (1, 0.0), (2, 0.0), (3, 0.1), (4, 0.0), (5, 0.0), (6, 0.0), (12, 3.0), (13, 12.0), (14, 0.0), (15, 0.16), (16, 0.0), (17, 0.0), (18, 0.0), (7, 0.0), (8, 8.0), (9, 9.0), (10, 2.0), (11, 0.0), (19, 0.0), (20, 6.0), (21, 3.0), (22, 2.0), (23, 0.0), (58, 5.0), (59, 1.0)] },
    Program { id: "rubber-bass", name: "Rubber Bass", category: "Bass", values: &[(68, -4.0), (0, 6.0), (1, 0.0), (2, 0.0), (3, 0.45), (4, 0.0), (5, 0.0), (6, 1.0), (12, 1.0), (13, -12.0), (14, 0.0), (15, 0.5), (16, 0.0), (17, 0.0), (18, 0.0), (7, 0.0), (8, 8.0), (9, 8.0), (10, 4.0), (11, 0.0), (19, 0.0), (20, 8.0), (21, 8.0), (22, 4.0), (23, 0.0), (31, 0.0), (32, 8.0), (33, 8.0), (34, 4.0), (35, 0.0), (36, 1.0), (37, 1000.0), (38, 5.0), (39, 0.0), (54, 7.0), (55, 0.314135308839), (56, 0.0), (64, 1.0)] },
    Program { id: "wobble-64", name: "Wobble Bass", category: "Bass", values: &[(68, -11.5), (0, 2.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 1.0), (12, 3.0), (13, -12.0), (14, 0.0), (15, 0.4), (16, 0.0), (17, 0.0), (18, 1.0), (7, 0.0), (8, 9.0), (9, 13.0), (10, 3.0), (11, 0.0), (19, 0.0), (20, 9.0), (21, 13.0), (22, 3.0), (23, 0.0), (31, 0.0), (32, 9.0), (33, 13.0), (34, 3.0), (35, 0.0), (36, 1.0), (37, 240.0), (38, 12.0), (39, 0.0), (49, 0.0), (50, 4.0), (52, 0.0), (53, 0.19550342131), (64, 1.0)] },
    Program { id: "chord-arp", name: "Chord Arp", category: "Arp", values: &[(68, -3.5), (0, 3.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 9.0), (9, 11.0), (10, 6.0), (11, 0.0), (47, 0.38431089342), (48, 0.5), (60, 3.0), (61, 1.0), (62, 1.0)] },
    Program { id: "slow-chord", name: "Slow Chord", category: "Arp", values: &[(68, -7.5), (0, 1.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 0.0), (12, 3.0), (13, 12.0), (14, 0.0), (15, 0.3), (16, 0.0), (17, 0.0), (18, 0.0), (7, 0.0), (8, 9.0), (9, 12.0), (10, 7.0), (11, 0.0), (19, 0.0), (20, 8.0), (21, 6.0), (22, 7.0), (23, 0.0), (60, 3.0), (61, 3.0), (62, 1.0)] },
    Program { id: "ladder-chord", name: "Ladder Chord", category: "Arp", values: &[(68, 0.5), (0, 2.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 1.0), (7, 0.0), (8, 9.0), (9, 11.0), (10, 6.0), (11, 0.0), (36, 1.0), (37, 1000.0), (38, 8.0), (39, 0.0), (40, 0.170981924768), (41, 0.0), (42, 0.61568910658), (43, 0.3), (60, 5.0), (61, 2.0), (62, 2.0)] },
    Program { id: "arp-pluck", name: "Arp Pluck", category: "Arp", values: &[(68, -3.5), (0, 3.0), (1, 0.0), (2, 0.0), (3, 0.3), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 9.0), (9, 0.0), (10, 9.0), (11, 0.0), (47, 0.61568910658), (48, 0.3), (60, 4.0), (61, 2.0), (62, 2.0)] },
    Program { id: "wide-chord", name: "Wide Chord", category: "Arp", values: &[(68, -9.5), (0, 3.0), (1, 0.0), (2, 0.0), (3, 0.4), (4, 0.0), (5, 0.0), (6, 0.0), (12, 3.0), (13, 12.0), (14, 8.0), (15, 0.6), (16, 0.0), (17, 0.0), (18, 0.0), (7, 1.0), (8, 9.0), (9, 11.0), (10, 7.0), (11, 0.0), (19, 1.0), (20, 9.0), (21, 11.0), (22, 7.0), (23, 0.0), (31, 1.0), (32, 9.0), (33, 11.0), (34, 7.0), (35, 0.0), (47, 0.324780382785), (48, 0.7), (60, 3.0), (61, 2.0), (62, 1.0)] },
    Program { id: "major-shimmer", name: "Major Shimmer", category: "Arp", values: &[(68, -3.5), (0, 3.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 9.0), (9, 11.0), (10, 6.0), (11, 0.0), (58, 6.0), (59, 1.0), (47, 0.414741108831), (48, 0.5)] },
    Program { id: "minor-shimmer", name: "Minor Shimmer", category: "Arp", values: &[(68, -3.0), (0, 3.0), (1, 0.0), (2, 0.0), (3, 0.35), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 9.0), (9, 11.0), (10, 6.0), (11, 0.0), (58, 7.0), (59, 1.0), (47, 0.34706731974), (48, 0.4)] },
    Program { id: "seventh-shimmer", name: "Seventh Shimmer", category: "Arp", values: &[(68, 1.5), (0, 2.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 1.0), (7, 0.0), (8, 9.0), (9, 11.0), (10, 6.0), (11, 0.0), (36, 1.0), (37, 1040.0), (38, 6.0), (39, 0.0), (58, 10.0), (59, 2.0)] },
    Program { id: "octave-bubble", name: "Octave Bubble", category: "Arp", values: &[(68, -3.5), (0, 3.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 8.0), (9, 6.0), (10, 6.0), (11, 0.0), (58, 12.0), (59, 1.0)] },
    Program { id: "fifth-bubble", name: "Fifth Bubble", category: "Arp", values: &[(68, -3.0), (0, 1.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 9.0), (9, 9.0), (10, 7.0), (11, 0.0), (58, 13.0), (59, 2.0), (63, 1.0)] },
    Program { id: "pulse-pluck", name: "Pulse Pluck", category: "Keys", values: &[(68, -3.5), (0, 3.0), (1, 0.0), (2, 0.0), (3, 0.3), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 9.0), (9, 0.0), (10, 9.0), (11, 0.0), (47, 0.567673789091), (48, 0.25), (60, 2.0)] },
    Program { id: "clavi-64", name: "Clav", category: "Keys", values: &[(68, -3.0), (0, 3.0), (1, 0.0), (2, 0.0), (3, 0.08), (4, 0.0), (5, 0.0), (6, 1.0), (7, 0.0), (8, 8.0), (9, 0.0), (10, 6.0), (11, 0.0), (36, 3.0), (37, 500.0), (38, 8.0), (39, 0.0), (60, 2.0), (64, 1.0)] },
    Program { id: "harpsichord", name: "Harpsichord", category: "Keys", values: &[(68, -3.5), (0, 7.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 9.0), (9, 0.0), (10, 8.0), (11, 0.0), (58, 1.0), (59, 1.0), (60, 2.0), (64, 1.0)] },
    Program { id: "ring-bell", name: "Ring Bell", category: "Keys", values: &[(68, -3.0), (0, 1.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 1.0), (6, 0.0), (24, 0.0), (25, 17.0), (26, 20.0), (27, 0.5), (28, 0.0), (29, 0.0), (30, 1.0), (7, 0.0), (8, 11.0), (9, 0.0), (10, 11.0), (11, 0.0), (63, 1.0)] },
    Program { id: "marimba", name: "Marimba", category: "Keys", values: &[(68, -2.5), (0, 1.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 7.0), (9, 0.0), (10, 7.0), (11, 0.0), (58, 2.0), (59, 1.0), (60, 2.0)] },
    Program { id: "soft-keys", name: "Soft Keys", category: "Keys", values: &[(68, -2.0), (0, 1.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 0.0), (7, 1.0), (8, 10.0), (9, 5.0), (10, 8.0), (11, 0.0), (44, 0.580482023722), (45, 0.22360679775), (46, 0.547722557505), (60, 2.0)] },
    Program { id: "chip-organ", name: "Chip Organ", category: "Keys", values: &[(68, -3.0), (0, 6.0), (1, 0.0), (2, 0.0), (3, 0.55), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 6.0), (9, 14.0), (10, 3.0), (11, 0.0), (44, 0.675109929535), (45, 0.212132034356), (46, 0.0), (60, 2.0), (66, 0.0), (64, 1.0)] },
    Program { id: "pwm-strings", name: "PWM Strings", category: "Pad", values: &[(68, -4.5), (0, 3.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 1.0), (7, 9.0), (8, 10.0), (9, 12.0), (10, 10.0), (11, 0.0), (36, 1.0), (37, 1300.0), (38, 3.0), (39, 0.0), (47, 0.440469489365), (48, 0.8), (44, 0.580482023722), (45, 0.22360679775), (46, 0.632455532034), (60, 2.0), (66, 0.0), (64, 1.0)] },
    Program { id: "fat-strings", name: "Fat Strings", category: "Pad", values: &[(68, -4.0), (0, 3.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 1.0), (12, 3.0), (13, 0.0), (14, 9.0), (15, 0.4), (16, 0.0), (17, 0.0), (18, 1.0), (24, 2.0), (25, 0.0), (26, -9.0), (27, 0.5), (28, 0.0), (29, 0.0), (30, 1.0), (7, 9.0), (8, 10.0), (9, 12.0), (10, 10.0), (11, 0.0), (19, 9.0), (20, 10.0), (21, 12.0), (22, 10.0), (23, 0.0), (31, 9.0), (32, 10.0), (33, 12.0), (34, 10.0), (35, 0.0), (36, 1.0), (37, 1050.0), (38, 4.0), (39, 0.4), (47, 0.400218553234), (48, 0.7), (60, 1.0), (66, 0.0)] },
    Program { id: "glass-pad", name: "Glass Pad", category: "Pad", values: &[(68, 0.5), (0, 1.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 0.0), (7, 10.0), (8, 10.0), (9, 12.0), (10, 11.0), (11, 0.0), (44, 0.542481250361), (45, 0.264575131106), (46, 0.67082039325), (60, 2.0), (66, 0.0), (63, 1.0)] },
    Program { id: "notch-pad", name: "Notch Pad", category: "Pad", values: &[(68, -5.5), (0, 2.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 1.0), (12, 2.0), (13, 0.0), (14, 11.0), (15, 0.5), (16, 0.0), (17, 0.0), (18, 1.0), (24, 3.0), (25, -12.0), (26, 0.0), (27, 0.45), (28, 0.0), (29, 0.0), (30, 1.0), (7, 9.0), (8, 10.0), (9, 12.0), (10, 10.0), (11, 0.0), (19, 9.0), (20, 10.0), (21, 12.0), (22, 10.0), (23, 0.0), (31, 9.0), (32, 10.0), (33, 12.0), (34, 10.0), (35, 0.0), (36, 4.0), (37, 950.0), (38, 6.0), (39, 0.0), (49, 0.0), (50, 0.0), (51, 0.146119321991), (52, 0.0), (53, 0.156402737048), (47, 0.34706731974), (48, 0.5), (60, 1.0), (66, 0.0)] },
    Program { id: "sweep-pad", name: "Sweep Pad", category: "Pad", values: &[(68, -4.5), (0, 2.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 1.0), (12, 3.0), (13, 0.0), (14, 8.0), (15, 0.35), (16, 0.0), (17, 0.0), (18, 1.0), (24, 2.0), (25, 12.0), (26, -6.0), (27, 0.5), (28, 0.0), (29, 0.0), (30, 1.0), (7, 8.0), (8, 10.0), (9, 13.0), (10, 10.0), (11, 0.0), (19, 8.0), (20, 10.0), (21, 13.0), (22, 10.0), (23, 0.0), (31, 8.0), (32, 10.0), (33, 13.0), (34, 10.0), (35, 0.0), (36, 1.0), (37, 560.0), (38, 11.0), (39, 0.0), (40, 0.254030288227), (41, 1.0), (42, 0.836295575931), (43, 0.5), (60, 1.0), (66, 0.0)] },
    Program { id: "kick", name: "Kick", category: "Drums", values: &[(68, -2.5), (0, 3.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 6.0), (9, 0.0), (10, 6.0), (11, 0.0), (58, 14.0), (59, 1.0), (63, -2.0), (67, 0.7)] },
    Program { id: "snare", name: "Snare", category: "Drums", values: &[(68, -2.5), (0, 3.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 7.0), (9, 0.0), (10, 7.0), (11, 0.0), (58, 15.0), (59, 1.0), (67, 0.7)] },
    Program { id: "tom", name: "Tom", category: "Drums", values: &[(68, -3.0), (0, 1.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 8.0), (9, 0.0), (10, 8.0), (11, 0.0), (58, 16.0), (59, 2.0), (63, -1.0), (67, 0.7)] },
    Program { id: "hi-hat", name: "Hi-hat", category: "Drums", values: &[(68, 5.5), (0, 4.0), (1, 24.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 1.0), (7, 0.0), (8, 3.0), (9, 0.0), (10, 3.0), (11, 0.0), (36, 3.0), (37, 1200.0), (38, 0.0), (39, 0.0), (63, 2.0), (67, 0.8), (64, 1.0)] },
    Program { id: "open-hat", name: "Open Hat", category: "Drums", values: &[(68, 2.5), (0, 4.0), (1, 24.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 1.0), (7, 0.0), (8, 9.0), (9, 0.0), (10, 8.0), (11, 0.0), (36, 3.0), (37, 1300.0), (38, 4.0), (39, 0.0), (63, 2.0), (67, 0.8), (64, 1.0)] },
    Program { id: "cowbell", name: "Cowbell", category: "Drums", values: &[(68, -0.5), (0, 3.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 1.0), (12, 3.0), (13, 7.0), (14, -40.0), (15, 0.5), (16, 0.0), (17, 0.0), (18, 1.0), (7, 0.0), (8, 7.0), (9, 0.0), (10, 7.0), (11, 0.0), (19, 0.0), (20, 7.0), (21, 0.0), (22, 7.0), (23, 0.0), (31, 0.0), (32, 7.0), (33, 0.0), (34, 7.0), (35, 0.0), (36, 2.0), (37, 1150.0), (38, 6.0), (39, 0.0), (63, 1.0), (67, 0.7)] },
    Program { id: "laser", name: "Laser", category: "FX", values: &[(68, -3.5), (0, 3.0), (1, 0.0), (2, 0.0), (3, 0.3), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 8.0), (9, 0.0), (10, 8.0), (11, 0.0), (54, 36.0), (55, 0.564340565085), (56, 0.0), (63, 1.0)] },
    Program { id: "falling-bomb", name: "Falling Bomb", category: "FX", values: &[(68, -2.5), (0, 1.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 12.0), (9, 0.0), (10, 10.0), (11, 0.0), (54, 40.0), (55, 0.96087796961), (56, 0.0), (44, 0.792481250361), (45, 0.4472135955), (46, 0.0)] },
    Program { id: "explosion", name: "Explosion", category: "FX", values: &[(68, 4.5), (0, 4.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 1.0), (7, 0.0), (8, 12.0), (9, 0.0), (10, 11.0), (11, 0.0), (36, 1.0), (37, 1100.0), (38, 4.0), (39, 0.0), (40, -0.244259892526), (41, 0.0), (42, 0.720606469352), (43, 0.0), (54, 30.0), (55, 0.839353843534), (56, 0.0)] },
    Program { id: "pickup", name: "Pickup", category: "FX", values: &[(68, -3.5), (0, 3.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 9.0), (9, 0.0), (10, 9.0), (11, 0.0), (58, 8.0), (59, 3.0), (63, 2.0)] },
    Program { id: "siren", name: "Siren", category: "FX", values: &[(68, -2.0), (0, 3.0), (1, 0.0), (2, 0.0), (3, 0.4), (4, 0.0), (5, 0.0), (6, 0.0), (7, 2.0), (8, 9.0), (9, 13.0), (10, 6.0), (11, 0.0), (49, 0.0), (50, 0.0), (51, 0.414741108831), (52, 0.540061724867), (53, 0.0), (66, 0.0)] },
    Program { id: "alarm", name: "Alarm", category: "FX", values: &[(68, -3.5), (0, 2.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 9.0), (9, 13.0), (10, 3.0), (11, 0.0), (49, 2.0), (50, 0.0), (51, 0.76862178684), (52, 0.456435464588), (53, 0.0), (66, 0.0), (63, 1.0)] },
    Program { id: "mainframe", name: "Mainframe", category: "FX", values: &[(68, -3.5), (0, 3.0), (1, 0.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 6.0), (9, 10.0), (10, 2.0), (11, 0.0), (49, 3.0), (50, 0.0), (51, 0.914741108831), (52, 0.763762615826), (53, 0.0), (66, 0.0), (63, 1.0)] },
    Program { id: "wind", name: "Wind", category: "FX", values: &[(68, 2.5), (0, 4.0), (1, 12.0), (2, 0.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 1.0), (7, 11.0), (8, 10.0), (9, 12.0), (10, 11.0), (11, 0.0), (36, 2.0), (37, 1000.0), (38, 13.0), (39, 0.0), (49, 3.0), (50, 0.0), (51, 0.440469489365), (52, 0.0), (53, 0.117302052786), (66, 0.0), (63, 1.0)] },
];

pub(crate) const WAVE_TABLES: [WaveTable; 17] = [
    WaveTable { turn: None, steps: &[
        TableStep { wave: None, semi: 0.0, fixed: None },
    ] },
    WaveTable { turn: None, steps: &[
        TableStep { wave: None, semi: 12.0, fixed: None },
        TableStep { wave: None, semi: 0.0, fixed: None },
    ] },
    WaveTable { turn: None, steps: &[
        TableStep { wave: None, semi: 7.0, fixed: None },
        TableStep { wave: None, semi: 0.0, fixed: None },
    ] },
    WaveTable { turn: None, steps: &[
        TableStep { wave: Some(128), semi: 0.0, fixed: Some(108.0) },
        TableStep { wave: None, semi: 0.0, fixed: None },
    ] },
    WaveTable { turn: None, steps: &[
        TableStep { wave: Some(64), semi: 0.0, fixed: None },
        TableStep { wave: Some(64), semi: 0.0, fixed: None },
        TableStep { wave: None, semi: 0.0, fixed: None },
    ] },
    WaveTable { turn: None, steps: &[
        TableStep { wave: Some(32), semi: 0.0, fixed: None },
        TableStep { wave: Some(32), semi: 0.0, fixed: None },
        TableStep { wave: None, semi: 0.0, fixed: None },
    ] },
    WaveTable { turn: Some(0), steps: &[
        TableStep { wave: None, semi: 0.0, fixed: None },
        TableStep { wave: None, semi: 4.0, fixed: None },
        TableStep { wave: None, semi: 7.0, fixed: None },
    ] },
    WaveTable { turn: Some(0), steps: &[
        TableStep { wave: None, semi: 0.0, fixed: None },
        TableStep { wave: None, semi: 3.0, fixed: None },
        TableStep { wave: None, semi: 7.0, fixed: None },
    ] },
    WaveTable { turn: Some(0), steps: &[
        TableStep { wave: None, semi: 0.0, fixed: None },
        TableStep { wave: None, semi: 5.0, fixed: None },
        TableStep { wave: None, semi: 7.0, fixed: None },
    ] },
    WaveTable { turn: Some(0), steps: &[
        TableStep { wave: None, semi: 0.0, fixed: None },
        TableStep { wave: None, semi: 3.0, fixed: None },
        TableStep { wave: None, semi: 6.0, fixed: None },
    ] },
    WaveTable { turn: Some(0), steps: &[
        TableStep { wave: None, semi: 0.0, fixed: None },
        TableStep { wave: None, semi: 4.0, fixed: None },
        TableStep { wave: None, semi: 7.0, fixed: None },
        TableStep { wave: None, semi: 10.0, fixed: None },
    ] },
    WaveTable { turn: Some(0), steps: &[
        TableStep { wave: None, semi: 0.0, fixed: None },
        TableStep { wave: None, semi: 3.0, fixed: None },
        TableStep { wave: None, semi: 7.0, fixed: None },
        TableStep { wave: None, semi: 10.0, fixed: None },
    ] },
    WaveTable { turn: Some(0), steps: &[
        TableStep { wave: None, semi: 0.0, fixed: None },
        TableStep { wave: None, semi: 12.0, fixed: None },
    ] },
    WaveTable { turn: Some(0), steps: &[
        TableStep { wave: None, semi: 0.0, fixed: None },
        TableStep { wave: None, semi: 7.0, fixed: None },
        TableStep { wave: None, semi: 12.0, fixed: None },
    ] },
    WaveTable { turn: None, steps: &[
        TableStep { wave: Some(128), semi: 0.0, fixed: Some(104.0) },
        TableStep { wave: Some(64), semi: 14.0, fixed: None },
        TableStep { wave: Some(64), semi: 8.0, fixed: None },
        TableStep { wave: Some(64), semi: 3.0, fixed: None },
        TableStep { wave: Some(16), semi: 0.0, fixed: None },
        TableStep { wave: Some(16), semi: -3.0, fixed: None },
        TableStep { wave: Some(16), semi: -5.0, fixed: None },
    ] },
    WaveTable { turn: None, steps: &[
        TableStep { wave: Some(128), semi: 0.0, fixed: Some(106.0) },
        TableStep { wave: Some(64), semi: 7.0, fixed: None },
        TableStep { wave: Some(64), semi: 2.0, fixed: None },
        TableStep { wave: Some(128), semi: 0.0, fixed: Some(100.0) },
        TableStep { wave: Some(128), semi: 0.0, fixed: Some(96.0) },
        TableStep { wave: Some(128), semi: 0.0, fixed: Some(92.0) },
    ] },
    WaveTable { turn: None, steps: &[
        TableStep { wave: Some(128), semi: 0.0, fixed: Some(96.0) },
        TableStep { wave: Some(16), semi: 5.0, fixed: None },
        TableStep { wave: Some(16), semi: 3.0, fixed: None },
        TableStep { wave: Some(16), semi: 1.0, fixed: None },
        TableStep { wave: Some(16), semi: 0.0, fixed: None },
    ] },
];
