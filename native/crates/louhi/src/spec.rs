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
    Param { id: "percussionDecay", label: "Decay", group: "Percussion", min: 0.0, max: 1.0, initial: 0.4119543704721593, options: &[] },
    Param { id: "percussionMode", label: "Plays on", group: "Percussion", min: 0.0, max: 1.0, initial: 0.0, options: &["Every", "First"] },
    Param { id: "click", label: "Click", group: "Key", min: 0.0, max: 1.0, initial: 0.1, options: &[] },
    Param { id: "clickTone", label: "Click tone", group: "Key", min: 0.0, max: 1.0, initial: 0.5804820237218405, options: &[] },
    Param { id: "attack", label: "Attack", group: "Key", min: 0.0, max: 1.0, initial: 0.11153513939775646, options: &[] },
    Param { id: "fade", label: "Fade", group: "Key", min: 0.0, max: 1.0, initial: 0.5254612271806532, options: &[] },
    Param { id: "hold", label: "Hold", group: "Key", min: 0.0, max: 1.0, initial: 1.0, options: &[] },
    Param { id: "release", label: "Release", group: "Key", min: 0.0, max: 1.0, initial: 0.30376396902828084, options: &[] },
    Param { id: "drive", label: "Drive", group: "Tone", min: 0.0, max: 1.0, initial: 0.0, options: &[] },
    Param { id: "cutoff", label: "Cutoff", group: "Tone", min: 0.0, max: 1.0, initial: 1.0, options: &[] },
    Param { id: "resonance", label: "Resonance", group: "Tone", min: 0.0, max: 1.0, initial: 0.0, options: &[] },
    Param { id: "envMod", label: "Env", group: "Tone", min: 0.0, max: 1.0, initial: 0.0, options: &[] },
    Param { id: "envDecay", label: "Env decay", group: "Tone", min: 0.0, max: 1.0, initial: 0.4088508937467549, options: &[] },
    Param { id: "movement", label: "Type", group: "Movement", min: 0.0, max: 2.0, initial: 0.0, options: &["Off", "Chorus", "Rotary"] },
    Param { id: "depth", label: "Depth", group: "Movement", min: 0.0, max: 1.0, initial: 0.7, options: &[] },
    Param { id: "speed", label: "Speed", group: "Movement", min: 0.0, max: 1.0, initial: 0.0, options: &["Slow", "Fast"] },
    Param { id: "mode", label: "Mode", group: "Playing", min: 0.0, max: 1.0, initial: 0.0, options: &["Poly", "Mono"] },
    Param { id: "slide", label: "Slide", group: "Playing", min: 0.0, max: 1.0, initial: 0.48571917069012305, options: &[] },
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
    Program { id: "struck-pipes", name: "Struck pipes", category: "Bass", values: &[(0, 1.0), (1, 0.8958333333333334), (2, 0.7708333333333334), (3, 0.25), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.76), (10, 1.0), (11, 0.79), (12, 0.49263837158964674), (14, 0.0), (16, 0.11153513939775646), (17, 0.5254612271806532), (18, 1.0), (19, 0.30376396902828084), (28, 1.0), (30, 0.0), (33, 0.35), (38, 0.58)] },
    Program { id: "round-floor", name: "Round floor", category: "Bass", values: &[(0, 1.0), (1, 0.0), (2, 1.0), (3, 0.0), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.45), (10, 2.0), (11, 0.1), (12, 0.30102999566398114), (14, 0.05), (15, 0.3157586014584484), (16, 0.11153513939775646), (17, 0.5254612271806532), (18, 1.0), (19, 0.35806084340355293), (21, 0.6233892492197634), (28, 1.0), (30, 0.4), (33, 0.2), (38, 0.612)] },
    Program { id: "wooden-barge", name: "Wooden barge", category: "Bass", values: &[(0, 0.875), (1, 0.0), (2, 0.875), (3, 0.0), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.7), (10, 3.0), (11, 0.25), (12, 0.1839883926472972), (14, 0.3), (15, 0.21199922663873752), (16, 0.11153513939775646), (17, 0.40888831095874917), (18, 0.6), (19, 0.35806084340355293), (21, 0.5638933890010833), (22, 0.1), (23, 0.16666666666666666), (24, 0.23955708614797347), (28, 1.0), (30, 0.5), (33, 0.3), (31, 0.3), (38, 0.811)] },
    Program { id: "hollow-growl", name: "Hollow growl", category: "Bass", values: &[(0, 1.0), (1, 0.875), (2, 0.625), (3, 0.375), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.6), (10, 3.0), (11, 0.35), (12, 0.36349936396813115), (14, 0.2), (15, 0.46199922663873755), (16, 0.11153513939775646), (17, 0.4440662531938562), (18, 0.7), (19, 0.30376396902828084), (20, 0.3888888888888889), (21, 0.6680984451379883), (28, 1.0), (30, 0.4), (33, 0.3), (38, 0.62)] },
    Program { id: "hollow-log", name: "Hollow log", category: "Bass", values: &[(0, 1.0), (1, 0.875), (2, 0.0), (3, 0.0), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.5), (10, 1.0), (11, 0.3), (12, 0.3494850021680094), (14, 0.08), (15, 0.396240625180289), (16, 0.11153513939775646), (17, 0.5254612271806532), (18, 1.0), (19, 0.35806084340355293), (21, 0.6304925709197141), (28, 1.0), (30, 0.4), (33, 0.3), (38, 0.69)] },
    Program { id: "offbeat-pier", name: "Offbeat pier", category: "Bass", values: &[(0, 1.0), (1, 0.375), (2, 1.0), (3, 0.0), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.7), (10, 2.0), (11, 0.5), (12, 0.28213571521928127), (14, 0.15), (15, 0.5343758809374838), (16, 0.0), (17, 0.36728163624087096), (18, 0.55), (19, 0.22723682275574017), (21, 0.5183774590652418), (22, 0.2), (23, 0.26666666666666666), (24, 0.33858761519756286), (28, 1.0), (30, 0.4), (33, 0.3), (31, 0.0), (32, 0.3), (38, 0.692)] },
    Program { id: "sliding-ice", name: "Sliding ice", category: "Bass", values: &[(0, 1.0), (1, 0.75), (2, 1.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.5), (10, 3.0), (11, 0.3), (12, 0.4119543704721593), (14, 0.1), (15, 0.5), (16, 0.11153513939775646), (17, 0.5254612271806532), (18, 1.0), (19, 0.35806084340355293), (20, 0.16666666666666666), (21, 0.6159959170695358), (28, 1.0), (29, 0.6736209953992307), (30, 0.4), (33, 0.3), (38, 0.584)] },
    Program { id: "deep-tick", name: "Deep tick", category: "Bass", values: &[(0, 1.0), (1, 0.0), (2, 0.0), (3, 0.0), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.35), (10, 3.0), (11, 0.0), (12, 0.11092437480817818), (14, 0.35), (15, 0.646240625180289), (16, 0.11153513939775646), (17, 0.5254612271806532), (18, 1.0), (19, 0.40017677113620825), (28, 1.0), (30, 0.4), (33, 0.0), (38, 0.83)] },
    Program { id: "offbeat-stab", name: "Offbeat stab", category: "House", values: &[(0, 0.0), (1, 0.0), (2, 0.75), (3, 0.75), (4, 0.0), (5, 0.5), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.75), (10, 2.0), (11, 0.45), (12, 0.4326507130512719), (14, 0.25), (15, 0.646240625180289), (16, 0.0), (17, 0.40888831095874917), (18, 0.35), (19, 0.40017677113620825), (20, 0.1388888888888889), (21, 0.6564097775737961), (22, 0.1), (23, 0.3), (24, 0.33858761519756286), (30, 0.35), (33, 0.35), (31, 0.3), (32, 0.3), (38, 0.563)] },
    Program { id: "short-chord", name: "Short chord", category: "House", values: &[(0, 0.0), (1, 0.0), (2, 0.75), (3, 0.625), (4, 0.0), (5, 0.625), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.6), (10, 3.0), (11, 0.4), (12, 0.30102999566398114), (14, 0.2), (15, 0.646240625180289), (16, 0.0), (17, 0.23496420789276753), (18, 0.1), (19, 0.35806084340355293), (21, 0.7085123056422485), (22, 0.1), (23, 0.25), (24, 0.2940575191044768), (30, 0.35), (33, 0.35), (31, 0.2), (32, 0.2), (38, 0.614)] },
    Program { id: "garage-door", name: "Garage door", category: "House", values: &[(0, 0.0), (1, 0.0), (2, 0.875), (3, 0.5), (4, 0.0), (5, 0.75), (6, 0.0), (7, 0.375), (8, 0.0), (9, 0.85), (10, 3.0), (11, 0.2), (12, 0.46040937697618756), (14, 0.2), (15, 0.5946279058134325), (16, 0.0), (17, 0.4745387728193468), (18, 0.5), (19, 0.40017677113620825), (21, 0.7819466945005417), (25, 1.0), (26, 0.4), (27, 0.0), (30, 0.4), (33, 0.35), (38, 0.52)] },
    Program { id: "midnight-stab", name: "Midnight stab", category: "House", values: &[(0, 0.75), (1, 0.0), (2, 0.75), (3, 0.75), (4, 0.0), (5, 0.0), (6, 0.5), (7, 0.0), (8, 0.0), (9, 0.6), (10, 1.0), (11, 0.5), (12, 0.5), (14, 0.15), (15, 0.5343758809374838), (16, 0.0), (17, 0.5254612271806532), (18, 0.4), (19, 0.5654120103239064), (20, 0.2222222222222222), (21, 0.4747002402268878), (22, 0.35), (23, 0.39999999999999997), (24, 0.46335132670325824), (30, 0.35), (33, 0.35), (31, 0.0), (32, 0.4), (38, 0.67)] },
    Program { id: "slow-lantern", name: "Slow lantern", category: "House", values: &[(0, 1.0), (1, 0.375), (2, 1.0), (3, 0.5), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.35), (10, 3.0), (11, 0.0), (12, 0.5334733948153065), (13, 1.0), (14, 0.12), (15, 0.5), (16, 0.2883141528559073), (17, 0.5254612271806532), (18, 1.0), (19, 0.5111151359486343), (20, 0.05555555555555555), (21, 0.8098651534229933), (25, 2.0), (26, 0.7), (27, 0.0), (30, 0.1), (33, 0.15), (38, 0.522)] },
    Program { id: "all-pipes-open", name: "All pipes open", category: "Organ", values: &[(0, 1.0), (1, 1.0), (2, 1.0), (3, 1.0), (4, 1.0), (5, 1.0), (6, 1.0), (7, 1.0), (8, 1.0), (9, 0.0), (14, 0.25), (15, 0.6213567067925605), (16, 0.11153513939775646), (17, 0.5254612271806532), (18, 1.0), (19, 0.46368226039693017), (20, 0.25), (21, 0.8340492225689943), (25, 2.0), (26, 0.8), (27, 1.0), (30, 0.0), (33, 0.0), (38, 0.373)] },
    Program { id: "soft-candle", name: "Soft candle", category: "Organ", values: &[(0, 1.0), (1, 0.0), (2, 0.625), (3, 0.375), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.0), (14, 0.02), (15, 0.396240625180289), (16, 0.48204685253034196), (17, 0.5254612271806532), (18, 1.0), (19, 0.6075279380565617), (21, 0.6843282364962476), (25, 2.0), (26, 0.5), (27, 0.0), (30, 0.0), (33, 0.1), (38, 0.662)] },
    Program { id: "blue-smoke", name: "Blue smoke", category: "Organ", values: &[(0, 1.0), (1, 1.0), (2, 1.0), (3, 0.0), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.55), (10, 3.0), (11, 0.0), (12, 0.46040937697618756), (13, 1.0), (14, 0.3), (15, 0.5657586014584485), (16, 0.11153513939775646), (17, 0.5254612271806532), (18, 1.0), (19, 0.35806084340355293), (20, 0.05555555555555555), (21, 0.79644334835072), (25, 2.0), (26, 0.5), (27, 0.0), (30, 0.0), (33, 0.0), (38, 0.518)] },
    Program { id: "sunday-morning", name: "Sunday morning", category: "Organ", values: &[(0, 1.0), (1, 1.0), (2, 1.0), (3, 1.0), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 1.0), (9, 0.0), (14, 0.25), (15, 0.6213567067925605), (16, 0.11153513939775646), (17, 0.5254612271806532), (18, 1.0), (19, 0.4345879896760937), (20, 0.1388888888888889), (21, 0.822360555004802), (25, 2.0), (26, 0.8), (27, 1.0), (30, 0.0), (33, 0.0), (38, 0.463)] },
    Program { id: "burning-hull", name: "Burning hull", category: "Organ", values: &[(0, 1.0), (1, 1.0), (2, 1.0), (3, 0.75), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.4), (10, 2.0), (11, 0.0), (12, 0.4119543704721593), (13, 1.0), (14, 0.35), (15, 0.5657586014584485), (16, 0.11153513939775646), (17, 0.5254612271806532), (18, 1.0), (19, 0.40017677113620825), (20, 0.5555555555555556), (21, 0.7661879345846393), (25, 2.0), (26, 0.7), (27, 1.0), (30, 0.0), (33, 0.0), (38, 0.51)] },
    Program { id: "kitchen-organ", name: "Kitchen organ", category: "Organ", values: &[(0, 0.0), (1, 0.0), (2, 1.0), (3, 0.0), (4, 0.75), (5, 0.0), (6, 0.5), (7, 0.0), (8, 0.0), (9, 0.0), (14, 0.05), (15, 0.5), (16, 0.33460541819326933), (17, 0.5254612271806532), (18, 1.0), (19, 0.35806084340355293), (21, 0.7298441664320893), (25, 1.0), (26, 0.6), (27, 1.0), (30, 0.0), (33, 0.0), (38, 0.715)] },
    Program { id: "glass-sixteenths", name: "Glass sixteenths", category: "Techno", values: &[(0, 0.0), (1, 0.0), (2, 0.5), (3, 0.0), (4, 0.25), (5, 0.0), (6, 0.375), (7, 0.0), (8, 0.0), (9, 0.8), (10, 3.0), (11, 0.5), (12, 0.23856062735983116), (14, 0.45), (15, 0.7675973319728495), (16, 0.0), (17, 0.19978626565766044), (18, 0.12), (19, 0.4345879896760937), (25, 1.0), (26, 0.35), (27, 0.0), (30, 0.6), (33, 0.4), (34, 1.0), (35, 3.0), (36, 2.0), (37, 60.0), (38, 0.515)] },
    Program { id: "rusted-engine", name: "Rusted engine", category: "Techno", values: &[(0, 1.0), (1, 0.75), (2, 0.0), (3, 0.0), (4, 0.75), (5, 0.0), (6, 0.0), (7, 0.375), (8, 0.0), (9, 0.7), (10, 1.0), (11, 0.6), (12, 0.3345033904792878), (14, 0.35), (15, 0.5343758809374838), (16, 0.0), (17, 0.36728163624087096), (18, 0.4), (19, 0.30376396902828084), (20, 0.6666666666666666), (21, 0.3928405421384961), (22, 0.5), (23, 0.4666666666666666), (24, 0.37623727498672266), (30, 0.5), (33, 0.4), (31, 0.3), (32, 0.5), (38, 0.418)] },
    Program { id: "dry-pulse", name: "Dry pulse", category: "Techno", values: &[(0, 0.0), (1, 0.0), (2, 1.0), (3, 0.0), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.7), (10, 2.0), (11, 0.2), (12, 0.15051499783199057), (14, 0.3), (15, 0.701838730514401), (16, 0.0), (17, 0.041606674717878184), (18, 0.0), (19, 0.22723682275574017), (30, 0.5), (33, 0.5), (31, 0.3), (38, 0.735)] },
    Program { id: "filtered-run", name: "Filtered run", category: "Techno", values: &[(0, 1.0), (1, 0.75), (2, 1.0), (3, 0.75), (4, 0.5), (5, 0.5), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.5), (10, 1.0), (11, 0.6), (12, 0.3494850021680094), (14, 0.1), (15, 0.5804820237218405), (16, 0.0), (17, 0.40888831095874917), (18, 0.6), (19, 0.35806084340355293), (20, 0.2222222222222222), (21, 0.23938516628929904), (22, 0.6), (23, 0.5833333333333334), (24, 0.43761814424715234), (30, 0.4), (33, 0.3), (31, 0.0), (32, 0.5), (34, 3.0), (35, 3.0), (36, 2.0), (37, 70.0), (38, 0.527)] },
    Program { id: "dark-drone", name: "Dark drone", category: "Techno", values: &[(0, 1.0), (1, 1.0), (2, 0.75), (3, 0.0), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.0), (8, 0.0), (9, 0.0), (16, 0.9640937050606839), (17, 0.5254612271806532), (18, 1.0), (19, 0.7926488330796466), (20, 0.3333333333333333), (21, 0.3003241535657834), (22, 0.35), (25, 2.0), (26, 1.0), (27, 0.0), (30, 0.0), (33, 0.2), (31, 0.0), (32, 0.3), (38, 0.542)] },
    Program { id: "metal-strike", name: "Metal strike", category: "Techno", values: &[(0, 0.0), (1, 0.0), (2, 0.0), (3, 0.0), (4, 0.0), (5, 0.0), (6, 0.0), (7, 0.5), (8, 0.75), (9, 0.95), (10, 3.0), (11, 1.0), (12, 0.6109243748081782), (14, 0.6), (15, 0.8962406251802891), (16, 0.0), (17, 0.3163591818795646), (18, 0.2), (19, 0.7383519587043745), (25, 1.0), (26, 0.3), (27, 0.0), (30, 0.6), (33, 0.5), (38, 0.277)] },
];
