//! Written by `npm run build:native` from the TypeScript of the studio. Do not edit.
#![allow(clippy::all, clippy::excessive_precision, clippy::approx_constant)]

use aeon_dsp::{Param, Program};

pub const COUNT: usize = 39;

pub const BAR16: usize = 0;
pub const BAR513: usize = 1;
pub const BAR8: usize = 2;
pub const BAR4: usize = 3;
pub const BAR223: usize = 4;
pub const BAR2: usize = 5;
pub const BAR135: usize = 6;
pub const BAR113: usize = 7;
pub const BAR1: usize = 8;
pub const PERCUSSION: usize = 9;
pub const HARMONIC: usize = 10;
pub const STRIKE: usize = 11;
pub const PERCUSSION_DECAY: usize = 12;
pub const PERCUSSION_MODE: usize = 13;
pub const CLICK: usize = 14;
pub const CLICK_TONE: usize = 15;
pub const ATTACK: usize = 16;
pub const FADE: usize = 17;
pub const HOLD: usize = 18;
pub const RELEASE: usize = 19;
pub const DRIVE: usize = 20;
pub const CUTOFF: usize = 21;
pub const RESONANCE: usize = 22;
pub const ENV_MOD: usize = 23;
pub const ENV_DECAY: usize = 24;
pub const MOVEMENT: usize = 25;
pub const DEPTH: usize = 26;
pub const SPEED: usize = 27;
pub const MODE: usize = 28;
pub const SLIDE: usize = 29;
pub const VELOCITY_PERCUSSION: usize = 30;
pub const VELOCITY_STRIKE: usize = 31;
pub const VELOCITY_FILTER: usize = 32;
pub const VELOCITY_LEVEL: usize = 33;
pub const ARP_MODE: usize = 34;
pub const ARP_RATE: usize = 35;
pub const ARP_OCTAVES: usize = 36;
pub const ARP_GATE: usize = 37;
pub const VOLUME: usize = 38;

pub const PARAMS: [Param; COUNT] = [
    Param { id: "bar16", label: "16′", group: "Drawbars", min: 0.0, max: 1.0, initial: 1.0, options: &[] },
    Param { id: "bar513", label: "5⅓′", group: "Drawbars", min: 0.0, max: 1.0, initial: 0.75, options: &[] },
    Param { id: "bar8", label: "8′", group: "Drawbars", min: 0.0, max: 1.0, initial: 1.0, options: &[] },
    Param { id: "bar4", label: "4′", group: "Drawbars", min: 0.0, max: 1.0, initial: 0.0, options: &[] },
    Param { id: "bar223", label: "2⅔′", group: "Drawbars", min: 0.0, max: 1.0, initial: 0.0, options: &[] },
    Param { id: "bar2", label: "2′", group: "Drawbars", min: 0.0, max: 1.0, initial: 0.0, options: &[] },
    Param { id: "bar135", label: "1⅗′", group: "Drawbars", min: 0.0, max: 1.0, initial: 0.0, options: &[] },
    Param { id: "bar113", label: "1⅓′", group: "Drawbars", min: 0.0, max: 1.0, initial: 0.0, options: &[] },
    Param { id: "bar1", label: "1′", group: "Drawbars", min: 0.0, max: 1.0, initial: 0.0, options: &[] },
    Param { id: "percussion", label: "Level", group: "Percussion", min: 0.0, max: 1.0, initial: 0.5, options: &[] },
    Param { id: "harmonic", label: "Harmonic", group: "Percussion", min: 0.0, max: 3.0, initial: 3.0, options: &["8′", "5⅓′", "4′", "2⅔′"] },
    Param { id: "strike", label: "Strike", group: "Percussion", min: 0.0, max: 1.0, initial: 0.2, options: &[] },
    Param { id: "percussionDecay", label: "Decay", group: "Percussion", min: 0.0, max: 1.0, initial: 0.411954370472, options: &[] },
    Param { id: "percussionMode", label: "Plays on", group: "Percussion", min: 0.0, max: 1.0, initial: 0.0, options: &["Every", "First"] },
    Param { id: "click", label: "Click", group: "Key", min: 0.0, max: 1.0, initial: 0.1, options: &[] },
    Param { id: "clickTone", label: "Click tone", group: "Key", min: 0.0, max: 1.0, initial: 0.580482023722, options: &[] },
    Param { id: "attack", label: "Attack", group: "Key", min: 0.0, max: 1.0, initial: 0.111535139398, options: &[] },
    Param { id: "fade", label: "Fade", group: "Key", min: 0.0, max: 1.0, initial: 0.525461227181, options: &[] },
    Param { id: "hold", label: "Hold", group: "Key", min: 0.0, max: 1.0, initial: 1.0, options: &[] },
    Param { id: "release", label: "Release", group: "Key", min: 0.0, max: 1.0, initial: 0.303763969028, options: &[] },
    Param { id: "drive", label: "Drive", group: "Tone", min: 0.0, max: 1.0, initial: 0.0, options: &[] },
    Param { id: "cutoff", label: "Cutoff", group: "Tone", min: 0.0, max: 1.0, initial: 1.0, options: &[] },
    Param { id: "resonance", label: "Resonance", group: "Tone", min: 0.0, max: 1.0, initial: 0.0, options: &[] },
    Param { id: "envMod", label: "Env", group: "Tone", min: 0.0, max: 1.0, initial: 0.0, options: &[] },
    Param { id: "envDecay", label: "Env decay", group: "Tone", min: 0.0, max: 1.0, initial: 0.408850893747, options: &[] },
    Param { id: "movement", label: "Type", group: "Movement", min: 0.0, max: 2.0, initial: 0.0, options: &["Off", "Chorus", "Rotary"] },
    Param { id: "depth", label: "Depth", group: "Movement", min: 0.0, max: 1.0, initial: 0.7, options: &[] },
    Param { id: "speed", label: "Speed", group: "Movement", min: 0.0, max: 1.0, initial: 0.0, options: &["Slow", "Fast"] },
    Param { id: "mode", label: "Mode", group: "Playing", min: 0.0, max: 1.0, initial: 0.0, options: &["Poly", "Mono"] },
    Param { id: "slide", label: "Slide", group: "Playing", min: 0.0, max: 1.0, initial: 0.48571917069, options: &[] },
    Param { id: "velocityPercussion", label: "Vel percussion", group: "Playing", min: 0.0, max: 1.0, initial: 0.3, options: &[] },
    Param { id: "velocityStrike", label: "Vel strike", group: "Playing", min: 0.0, max: 1.0, initial: 0.0, options: &[] },
    Param { id: "velocityFilter", label: "Vel filter", group: "Playing", min: 0.0, max: 1.0, initial: 0.0, options: &[] },
    Param { id: "velocityLevel", label: "Vel level", group: "Playing", min: 0.0, max: 1.0, initial: 0.3, options: &[] },
    Param { id: "arpMode", label: "Mode", group: "Arp", min: 0.0, max: 4.0, initial: 0.0, options: &["Off", "Up", "Down", "Up-down", "Random"] },
    Param { id: "arpRate", label: "Rate", group: "Arp", min: 0.0, max: 5.0, initial: 3.0, options: &["1/4", "1/8", "1/8T", "1/16", "1/16T", "1/32"] },
    Param { id: "arpOctaves", label: "Octaves", group: "Arp", min: 1.0, max: 4.0, initial: 1.0, options: &["1", "2", "3", "4"] },
    Param { id: "arpGate", label: "Gate", group: "Arp", min: 5.0, max: 100.0, initial: 60.0, options: &[] },
    Param { id: "volume", label: "Volume", group: "Output", min: 0.0, max: 1.0, initial: 0.7, options: &[] },
];

pub const PROGRAMS: &[Program] = &[
    Program { id: "struck-pipes", name: "Struck pipes", category: "Bass", values: &[(0, 1.0), (1, 0.895833333333), (2, 0.770833333333), (3, 0.25), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.76), (10, 1.0), (11, 0.79), (12, 0.49263837159), (14, 0.0), (16, 0.111535139398), (17, 0.525461227181), (18, 1.0), (19, 0.303763969028), (28, 1.0), (30, 0.0), (33, 0.35), (38, 0.58)] },
    Program { id: "round-floor", name: "Round floor", category: "Bass", values: &[(0, 1.0), (1, 0.0), (2, 1.0), (3, 0.0), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.45), (10, 2.0), (11, 0.1), (12, 0.301029995664), (14, 0.05), (15, 0.315758601458), (16, 0.111535139398), (17, 0.525461227181), (18, 1.0), (19, 0.358060843404), (21, 0.62338924922), (28, 1.0), (30, 0.4), (33, 0.2), (38, 0.612)] },
    Program { id: "wooden-barge", name: "Wooden barge", category: "Bass", values: &[(0, 0.875), (1, 0.0), (2, 0.875), (3, 0.0), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.7), (10, 3.0), (11, 0.25), (12, 0.183988392647), (14, 0.3), (15, 0.211999226639), (16, 0.111535139398), (17, 0.408888310959), (18, 0.6), (19, 0.358060843404), (21, 0.563893389001), (22, 0.1), (23, 0.166666666667), (24, 0.239557086148), (28, 1.0), (30, 0.5), (33, 0.3), (31, 0.3), (38, 0.811)] },
    Program { id: "hollow-growl", name: "Hollow growl", category: "Bass", values: &[(0, 1.0), (1, 0.875), (2, 0.625), (3, 0.375), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.6), (10, 3.0), (11, 0.35), (12, 0.363499363968), (14, 0.2), (15, 0.461999226639), (16, 0.111535139398), (17, 0.444066253194), (18, 0.7), (19, 0.303763969028), (20, 0.388888888889), (21, 0.668098445138), (28, 1.0), (30, 0.4), (33, 0.3), (38, 0.62)] },
    Program { id: "hollow-log", name: "Hollow log", category: "Bass", values: &[(0, 1.0), (1, 0.875), (2, 0.0), (3, 0.0), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.5), (10, 1.0), (11, 0.3), (12, 0.349485002168), (14, 0.08), (15, 0.39624062518), (16, 0.111535139398), (17, 0.525461227181), (18, 1.0), (19, 0.358060843404), (21, 0.63049257092), (28, 1.0), (30, 0.4), (33, 0.3), (38, 0.69)] },
    Program { id: "offbeat-pier", name: "Offbeat pier", category: "Bass", values: &[(0, 1.0), (1, 0.375), (2, 1.0), (3, 0.0), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.7), (10, 2.0), (11, 0.5), (12, 0.282135715219), (14, 0.15), (15, 0.534375880937), (16, 0.0), (17, 0.367281636241), (18, 0.55), (19, 0.227236822756), (21, 0.518377459065), (22, 0.2), (23, 0.266666666667), (24, 0.338587615198), (28, 1.0), (30, 0.4), (33, 0.3), (31, 0.0), (32, 0.3), (38, 0.692)] },
    Program { id: "sliding-ice", name: "Sliding ice", category: "Bass", values: &[(0, 1.0), (1, 0.75), (2, 1.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.5), (10, 3.0), (11, 0.3), (12, 0.411954370472), (14, 0.1), (15, 0.5), (16, 0.111535139398), (17, 0.525461227181), (18, 1.0), (19, 0.358060843404), (20, 0.166666666667), (21, 0.61599591707), (28, 1.0), (29, 0.673620995399), (30, 0.4), (33, 0.3), (38, 0.584)] },
    Program { id: "deep-tick", name: "Deep tick", category: "Bass", values: &[(0, 1.0), (1, 0.0), (2, 0.0), (3, 0.0), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.35), (10, 3.0), (11, 0.0), (12, 0.110924374808), (14, 0.35), (15, 0.64624062518), (16, 0.111535139398), (17, 0.525461227181), (18, 1.0), (19, 0.400176771136), (28, 1.0), (30, 0.4), (33, 0.0), (38, 0.83)] },
    Program { id: "offbeat-stab", name: "Offbeat stab", category: "House", values: &[(0, 0.0), (1, 0.0), (2, 0.75), (3, 0.75), (4, 0.0), (5, 0.5), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.75), (10, 2.0), (11, 0.45), (12, 0.432650713051), (14, 0.25), (15, 0.64624062518), (16, 0.0), (17, 0.408888310959), (18, 0.35), (19, 0.400176771136), (20, 0.138888888889), (21, 0.656409777574), (22, 0.1), (23, 0.3), (24, 0.338587615198), (30, 0.35), (33, 0.35), (31, 0.3), (32, 0.3), (38, 0.563)] },
    Program { id: "short-chord", name: "Short chord", category: "House", values: &[(0, 0.0), (1, 0.0), (2, 0.75), (3, 0.625), (4, 0.0), (5, 0.625), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.6), (10, 3.0), (11, 0.4), (12, 0.301029995664), (14, 0.2), (15, 0.64624062518), (16, 0.0), (17, 0.234964207893), (18, 0.1), (19, 0.358060843404), (21, 0.708512305642), (22, 0.1), (23, 0.25), (24, 0.294057519104), (30, 0.35), (33, 0.35), (31, 0.2), (32, 0.2), (38, 0.614)] },
    Program { id: "garage-door", name: "Garage door", category: "House", values: &[(0, 0.0), (1, 0.0), (2, 0.875), (3, 0.5), (4, 0.0), (5, 0.75), (6, 0.0), (7, 0.375), (8, 0.0), (9, 0.85), (10, 3.0), (11, 0.2), (12, 0.460409376976), (14, 0.2), (15, 0.594627905813), (16, 0.0), (17, 0.474538772819), (18, 0.5), (19, 0.400176771136), (21, 0.781946694501), (25, 1.0), (26, 0.4), (27, 0.0), (30, 0.4), (33, 0.35), (38, 0.52)] },
    Program { id: "midnight-stab", name: "Midnight stab", category: "House", values: &[(0, 0.75), (1, 0.0), (2, 0.75), (3, 0.75), (4, 0.0), (5, 0.0), (6, 0.5), (7, 0.0), (8, 0.0), (9, 0.6), (10, 1.0), (11, 0.5), (12, 0.5), (14, 0.15), (15, 0.534375880937), (16, 0.0), (17, 0.525461227181), (18, 0.4), (19, 0.565412010324), (20, 0.222222222222), (21, 0.474700240227), (22, 0.35), (23, 0.4), (24, 0.463351326703), (30, 0.35), (33, 0.35), (31, 0.0), (32, 0.4), (38, 0.67)] },
    Program { id: "slow-lantern", name: "Slow lantern", category: "House", values: &[(0, 1.0), (1, 0.375), (2, 1.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.35), (10, 3.0), (11, 0.0), (12, 0.533473394815), (13, 1.0), (14, 0.12), (15, 0.5), (16, 0.288314152856), (17, 0.525461227181), (18, 1.0), (19, 0.511115135949), (20, 0.0555555555556), (21, 0.809865153423), (25, 2.0), (26, 0.7), (27, 0.0), (30, 0.1), (33, 0.15), (38, 0.522)] },
    Program { id: "all-pipes-open", name: "All pipes open", category: "Organ", values: &[(0, 1.0), (1, 1.0), (2, 1.0), (3, 1.0), (4, 1.0), (5, 1.0), (6, 1.0), (7, 1.0), (8, 1.0), (9, 0.0), (14, 0.25), (15, 0.621356706793), (16, 0.111535139398), (17, 0.525461227181), (18, 1.0), (19, 0.463682260397), (20, 0.25), (21, 0.834049222569), (25, 2.0), (26, 0.8), (27, 1.0), (30, 0.0), (33, 0.0), (38, 0.373)] },
    Program { id: "soft-candle", name: "Soft candle", category: "Organ", values: &[(0, 1.0), (1, 0.0), (2, 0.625), (3, 0.375), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.0), (14, 0.02), (15, 0.39624062518), (16, 0.48204685253), (17, 0.525461227181), (18, 1.0), (19, 0.607527938057), (21, 0.684328236496), (25, 2.0), (26, 0.5), (27, 0.0), (30, 0.0), (33, 0.1), (38, 0.662)] },
    Program { id: "blue-smoke", name: "Blue smoke", category: "Organ", values: &[(0, 1.0), (1, 1.0), (2, 1.0), (3, 0.0), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.55), (10, 3.0), (11, 0.0), (12, 0.460409376976), (13, 1.0), (14, 0.3), (15, 0.565758601458), (16, 0.111535139398), (17, 0.525461227181), (18, 1.0), (19, 0.358060843404), (20, 0.0555555555556), (21, 0.796443348351), (25, 2.0), (26, 0.5), (27, 0.0), (30, 0.0), (33, 0.0), (38, 0.518)] },
    Program { id: "sunday-morning", name: "Sunday morning", category: "Organ", values: &[(0, 1.0), (1, 1.0), (2, 1.0), (3, 1.0), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 1.0), (9, 0.0), (14, 0.25), (15, 0.621356706793), (16, 0.111535139398), (17, 0.525461227181), (18, 1.0), (19, 0.434587989676), (20, 0.138888888889), (21, 0.822360555005), (25, 2.0), (26, 0.8), (27, 1.0), (30, 0.0), (33, 0.0), (38, 0.463)] },
    Program { id: "burning-hull", name: "Burning hull", category: "Organ", values: &[(0, 1.0), (1, 1.0), (2, 1.0), (3, 0.75), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.4), (10, 2.0), (11, 0.0), (12, 0.411954370472), (13, 1.0), (14, 0.35), (15, 0.565758601458), (16, 0.111535139398), (17, 0.525461227181), (18, 1.0), (19, 0.400176771136), (20, 0.555555555556), (21, 0.766187934585), (25, 2.0), (26, 0.7), (27, 1.0), (30, 0.0), (33, 0.0), (38, 0.51)] },
    Program { id: "kitchen-organ", name: "Kitchen organ", category: "Organ", values: &[(0, 0.0), (1, 0.0), (2, 1.0), (3, 0.0), (4, 0.75), (5, 0.0), (6, 0.5), (7, 0.0), (8, 0.0), (9, 0.0), (14, 0.05), (15, 0.5), (16, 0.334605418193), (17, 0.525461227181), (18, 1.0), (19, 0.358060843404), (21, 0.729844166432), (25, 1.0), (26, 0.6), (27, 1.0), (30, 0.0), (33, 0.0), (38, 0.715)] },
    Program { id: "glass-sixteenths", name: "Glass sixteenths", category: "Techno", values: &[(0, 0.0), (1, 0.0), (2, 0.5), (3, 0.0), (4, 0.25), (5, 0.0), (6, 0.375), (7, 0.0), (8, 0.0), (9, 0.8), (10, 3.0), (11, 0.5), (12, 0.23856062736), (14, 0.45), (15, 0.767597331973), (16, 0.0), (17, 0.199786265658), (18, 0.12), (19, 0.434587989676), (25, 1.0), (26, 0.35), (27, 0.0), (30, 0.6), (33, 0.4), (34, 1.0), (35, 3.0), (36, 2.0), (37, 60.0), (38, 0.515)] },
    Program { id: "rusted-engine", name: "Rusted engine", category: "Techno", values: &[(0, 1.0), (1, 0.75), (2, 0.0), (3, 0.0), (4, 0.75), (5, 0.0), (6, 0.0), (7, 0.375), (8, 0.0), (9, 0.7), (10, 1.0), (11, 0.6), (12, 0.334503390479), (14, 0.35), (15, 0.534375880937), (16, 0.0), (17, 0.367281636241), (18, 0.4), (19, 0.303763969028), (20, 0.666666666667), (21, 0.392840542138), (22, 0.5), (23, 0.466666666667), (24, 0.376237274987), (30, 0.5), (33, 0.4), (31, 0.3), (32, 0.5), (38, 0.418)] },
    Program { id: "dry-pulse", name: "Dry pulse", category: "Techno", values: &[(0, 0.0), (1, 0.0), (2, 1.0), (3, 0.0), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.7), (10, 2.0), (11, 0.2), (12, 0.150514997832), (14, 0.3), (15, 0.701838730514), (16, 0.0), (17, 0.0416066747179), (18, 0.0), (19, 0.227236822756), (30, 0.5), (33, 0.5), (31, 0.3), (38, 0.735)] },
    Program { id: "filtered-run", name: "Filtered run", category: "Techno", values: &[(0, 1.0), (1, 0.75), (2, 1.0), (3, 0.75), (4, 0.5), (5, 0.5), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.5), (10, 1.0), (11, 0.6), (12, 0.349485002168), (14, 0.1), (15, 0.580482023722), (16, 0.0), (17, 0.408888310959), (18, 0.6), (19, 0.358060843404), (20, 0.222222222222), (21, 0.239385166289), (22, 0.6), (23, 0.583333333333), (24, 0.437618144247), (30, 0.4), (33, 0.3), (31, 0.0), (32, 0.5), (34, 3.0), (35, 3.0), (36, 2.0), (37, 70.0), (38, 0.527)] },
    Program { id: "dark-drone", name: "Dark drone", category: "Techno", values: &[(0, 1.0), (1, 1.0), (2, 0.75), (3, 0.0), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.0), (16, 0.964093705061), (17, 0.525461227181), (18, 1.0), (19, 0.79264883308), (20, 0.333333333333), (21, 0.300324153566), (22, 0.35), (25, 2.0), (26, 1.0), (27, 0.0), (30, 0.0), (33, 0.2), (31, 0.0), (32, 0.3), (38, 0.542)] },
    Program { id: "metal-strike", name: "Metal strike", category: "Techno", values: &[(0, 0.0), (1, 0.0), (2, 0.0), (3, 0.0), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.5), (8, 0.75), (9, 0.95), (10, 3.0), (11, 1.0), (12, 0.610924374808), (14, 0.6), (15, 0.89624062518), (16, 0.0), (17, 0.31635918188), (18, 0.2), (19, 0.738351958704), (25, 1.0), (26, 0.3), (27, 0.0), (30, 0.6), (33, 0.5), (38, 0.277)] },
];
