//! Written by `npm run build:rack` from the TypeScript of the studio. Do not edit.

use super::{Look, Plays, Skin};

pub static SKINS: [Skin; 20] = [
    Skin { plate: 0x0d1b3a, ink: 0xeef3ff, quiet: 0xa9b8dc, field: 0x071027, ruler: 0x1a2c55, strip: 0x09142d, line: 0x34497c, control: 0x7d92c8, focus: 0xffd75e, label: 0x16264d, label_ink: 0xffe27a, display: 0x050b1a, display_ink: 0x8fe9ff, display_quiet: 0x6fa7c4, accent: 0xffd75e, cap: 0xdfe6f5, ring: 0x1b2a52, skirt: 0x8da2d4, pointer: 0x0d1b3a },
    Skin { plate: 0x23262b, ink: 0xf4f4ee, quiet: 0xb4b8bf, field: 0x14161a, ruler: 0x33373e, strip: 0x16181c, line: 0x4a4f58, control: 0x9aa0aa, focus: 0xffe14a, label: 0xffd81f, label_ink: 0x15161a, display: 0x0c0d10, display_ink: 0xffe14a, display_quiet: 0xb09a3a, accent: 0xffd81f, cap: 0x15161a, ring: 0x000000, skirt: 0x666c76, pointer: 0xffd81f },
    Skin { plate: 0x191613, ink: 0xf1e9d8, quiet: 0xb9ad97, field: 0x0d0b09, ruler: 0x2a2520, strip: 0x6b4423, line: 0x453c33, control: 0x9a8e7c, focus: 0xffb86b, label: 0x6e1414, label_ink: 0xf6e7cf, display: 0x120303, display_ink: 0xff5a48, display_quiet: 0xd9675a, accent: 0xc2261c, cap: 0x1a1a1a, ring: 0xb9b2a3, skirt: 0x4a443e, pointer: 0xf1e9d8 },
    Skin { plate: 0x262525, ink: 0xf3ece4, quiet: 0xcdc3b8, field: 0x171616, ruler: 0x3a3837, strip: 0x1b1918, line: 0x55504c, control: 0xa39990, focus: 0xffa04d, label: 0xe07a2f, label_ink: 0x1a120c, display: 0x120a05, display_ink: 0xffa04d, display_quiet: 0xc07a3e, accent: 0xff7a1a, cap: 0xc9773c, ring: 0x1a1512, skirt: 0x6b6560, pointer: 0x1a120c },
    Skin { plate: 0x2a1634, ink: 0xf8ecf2, quiet: 0xc9b0cf, field: 0x190b20, ruler: 0x3d2449, strip: 0x1b0d23, line: 0x583766, control: 0xa987b6, focus: 0x5ff0cf, label: 0xff8a6b, label_ink: 0x22070a, display: 0x07161a, display_ink: 0x5ff0cf, display_quiet: 0x45a893, accent: 0xff8a6b, cap: 0xf0a58f, ring: 0x190b20, skirt: 0x75507f, pointer: 0x2a0d18 },
    Skin { plate: 0x431a20, ink: 0xf9ece0, quiet: 0xdcb9ae, field: 0x270c11, ruler: 0x582830, strip: 0x240a0f, line: 0x7a4048, control: 0xc99496, focus: 0xffd27a, label: 0xe9b44c, label_ink: 0x241004, display: 0x14060a, display_ink: 0xffc861, display_quiet: 0xc0903f, accent: 0xffc247, cap: 0xf0e2cc, ring: 0x240a0f, skirt: 0x8f5a58, pointer: 0x431a20 },
    Skin { plate: 0xc9bca3, ink: 0x2a221a, quiet: 0x44392c, field: 0xe4dccb, ruler: 0xb7a98e, strip: 0xa89a7e, line: 0x9b8d72, control: 0x5a4e3d, focus: 0x3a2a9c, label: 0x5c4a37, label_ink: 0xf3ead7, display: 0x3e31a2, display_ink: 0xd5d0ff, display_quiet: 0xb3aaf5, accent: 0x6a5dcf, cap: 0x4a3d30, ring: 0x2a221a, skirt: 0x8a7b63, pointer: 0xf3ead7 },
    Skin { plate: 0xd8d3c4, ink: 0x23262a, quiet: 0x43474d, field: 0xecebe3, ruler: 0xc5c0b0, strip: 0xb9b4a3, line: 0xa29c8b, control: 0x6a665c, focus: 0x1f4fbf, label: 0x3b4a5c, label_ink: 0xeef2f6, display: 0xa8b78a, display_ink: 0x1c2415, display_quiet: 0x33422a, accent: 0xe0552b, cap: 0x3a3d42, ring: 0x1b1c1e, skirt: 0x8e8a7e, pointer: 0xf2f2ee },
    Skin { plate: 0x16291f, ink: 0xf2ecd6, quiet: 0xb4bb9d, field: 0x0c1711, ruler: 0x21392c, strip: 0x0e1b14, line: 0x365443, control: 0x88a08b, focus: 0xf0c75a, label: 0xb8923a, label_ink: 0x17140a, display: 0x0a120d, display_ink: 0xf0c75a, display_quiet: 0xa98f4a, accent: 0xf0c75a, cap: 0xc9a24a, ring: 0x0c1711, skirt: 0x5f6f58, pointer: 0x17140a },
    Skin { plate: 0xd3e2ec, ink: 0x14263a, quiet: 0x34485c, field: 0xeef5f9, ruler: 0xbdd1de, strip: 0x8fb4cb, line: 0x93aebf, control: 0x4c667b, focus: 0x7a2f9c, label: 0x2b4f73, label_ink: 0xffffff, display: 0x12263d, display_ink: 0xffcdb8, display_quiet: 0xc79a90, accent: 0xe8674a, cap: 0xfbf4ee, ring: 0x2b4f73, skirt: 0x9fb6c6, pointer: 0xc2432a },
    Skin { plate: 0xdcdce6, ink: 0x1f1f2b, quiet: 0x4b4b5e, field: 0xf0f0f6, ruler: 0xc7c7d6, strip: 0xb9b9cb, line: 0xa3a3b8, control: 0x66667c, focus: 0x5335ad, label: 0x166868, label_ink: 0xffffff, display: 0xf2a23a, display_ink: 0x2a1600, display_quiet: 0x5c3a08, accent: 0x7a3fb0, cap: 0x50506a, ring: 0x1f1f2b, skirt: 0x9a9ab0, pointer: 0xffffff },
    Skin { plate: 0x1a4449, ink: 0xf1f7f6, quiet: 0xcfe3e2, field: 0x12353a, ruler: 0x2a6067, strip: 0x143a3f, line: 0x3f7a80, control: 0x9cc3c6, focus: 0xffd75e, label: 0xf1f7f6, label_ink: 0x12353a, display: 0x0a1c1f, display_ink: 0x6ff2c0, display_quiet: 0x5bb596, accent: 0xff5a3c, cap: 0xe8eeee, ring: 0x0a1c1f, skirt: 0x7fa9ad, pointer: 0x12353a },
    Skin { plate: 0xc9ccd0, ink: 0x17181a, quiet: 0x43464b, field: 0xe6e8ea, ruler: 0xb4b8bd, strip: 0x2a2c30, line: 0x8f949b, control: 0x5d6168, focus: 0x5335ad, label: 0x2a2c30, label_ink: 0xffe45c, display: 0x1c1d1f, display_ink: 0xffe45c, display_quiet: 0xc7b24a, accent: 0xffd400, cap: 0xeceef0, ring: 0x17181a, skirt: 0xa2a6ad, pointer: 0x17181a },
    Skin { plate: 0xd2d6db, ink: 0x16181b, quiet: 0x42464c, field: 0xeaecef, ruler: 0xbcc1c8, strip: 0x1f4f9c, line: 0x959ba4, control: 0x5c6169, focus: 0x5335ad, label: 0x1f4f9c, label_ink: 0xffffff, display: 0x101820, display_ink: 0xff9d3c, display_quiet: 0xc47a36, accent: 0xff8a1f, cap: 0x2b2e33, ring: 0x101214, skirt: 0x9399a2, pointer: 0xff9d3c },
    Skin { plate: 0x2a2a28, ink: 0xf3efe2, quiet: 0xcfcabb, field: 0x171716, ruler: 0x393936, strip: 0x191918, line: 0x52524d, control: 0xa5a29a, focus: 0xffd75e, label: 0xe8552b, label_ink: 0x140a05, display: 0x100806, display_ink: 0xff8a3c, display_quiet: 0xc2703a, accent: 0xffb300, cap: 0xef7d1a, ring: 0x0f0f0e, skirt: 0x5d5d58, pointer: 0x171716 },
    Skin { plate: 0xdcdad3, ink: 0x1c1c1c, quiet: 0x4a4a48, field: 0xefeee9, ruler: 0xc8c6be, strip: 0x3b3b3a, line: 0xa5a39a, control: 0x686660, focus: 0x5335ad, label: 0xee6a1f, label_ink: 0x1a0d04, display: 0x2b0d08, display_ink: 0xff6a3c, display_quiet: 0xd2664a, accent: 0xee6a1f, cap: 0x5a5a58, ring: 0x1c1c1c, skirt: 0xa09e97, pointer: 0xffffff },
    Skin { plate: 0xe6d7b4, ink: 0x2b1d10, quiet: 0x5a4630, field: 0xf4ead2, ruler: 0xd2c099, strip: 0x6b4423, line: 0xa8946a, control: 0x6f5a3c, focus: 0x5335ad, label: 0x3a2414, label_ink: 0xf4ead2, display: 0x2b1d10, display_ink: 0xffb054, display_quiet: 0xc98a45, accent: 0xe0662a, cap: 0x2b1d10, ring: 0xc9b68a, skirt: 0x7a6548, pointer: 0xf4ead2 },
    Skin { plate: 0xe4e0d4, ink: 0x1e1e20, quiet: 0x4a4a4e, field: 0xf3f1ea, ruler: 0xcfcbbd, strip: 0x3a3a3c, line: 0xaaa698, control: 0x69665d, focus: 0x5335ad, label: 0xa3202a, label_ink: 0xffffff, display: 0x1e1e20, display_ink: 0xff7a7a, display_quiet: 0xcf6a6a, accent: 0xc8202c, cap: 0x3a3a3c, ring: 0x1e1e20, skirt: 0x9c998e, pointer: 0xffffff },
    Skin { plate: 0x16161b, ink: 0xf2f2f7, quiet: 0xb0b0c0, field: 0x0c0c10, ruler: 0x25252d, strip: 0x0e0e12, line: 0x3c3c48, control: 0x8a8aa0, focus: 0xffd75e, label: 0xff2e63, label_ink: 0x14030a, display: 0x0c0c10, display_ink: 0xff5c85, display_quiet: 0xc9567a, accent: 0xff2e63, cap: 0x16161b, ring: 0xff2e63, skirt: 0x4a4a58, pointer: 0xff5c85 },
    Skin { plate: 0x23272e, ink: 0xf1f5f9, quiet: 0xc2cad6, field: 0x12151a, ruler: 0x30363f, strip: 0x14171c, line: 0x4a525e, control: 0x98a3b3, focus: 0xffd75e, label: 0xdfe6ee, label_ink: 0x14171c, display: 0x0b1013, display_ink: 0xd6f3ff, display_quiet: 0x8fb1c0, accent: 0x7fd8f5, cap: 0xdfe6ee, ring: 0x0c0e11, skirt: 0x565f6c, pointer: 0x14171c },
];

/// Every sound in the order of the menus
pub static LOOKS: &[Look] = &[
    Look { id: "tr-808", name: "Tuoni", plays: Plays::Drums, badge: [126, 129, 126, 129, 129, 129, 126, 0], skin: Some(&SKINS[14]) },
    Look { id: "tr-909", name: "Kaleva", plays: Plays::Drums, badge: [126, 129, 126, 129, 129, 129, 126, 0], skin: Some(&SKINS[15]) },
    Look { id: "cr-78", name: "Mielikki", plays: Plays::Drums, badge: [24, 24, 36, 44, 82, 98, 129, 255], skin: Some(&SKINS[16]) },
    Look { id: "tr-606", name: "Sampsa", plays: Plays::Drums, badge: [126, 129, 126, 129, 129, 129, 126, 0], skin: Some(&SKINS[13]) },
    Look { id: "chip", name: "Chip", plays: Plays::Drums, badge: [0, 112, 80, 81, 81, 223, 0, 0], skin: Some(&SKINS[17]) },
    Look { id: "sid", name: "Ahjo Vasara", plays: Plays::Drums, badge: [0, 112, 80, 81, 81, 223, 0, 0], skin: Some(&SKINS[6]) },
    Look { id: "hex", name: "Hex", plays: Plays::Drums, badge: [60, 66, 129, 129, 129, 66, 60, 0], skin: Some(&SKINS[18]) },
    Look { id: "kohina", name: "Kohina", plays: Plays::Drums, badge: [148, 69, 50, 136, 101, 18, 164, 41], skin: Some(&SKINS[19]) },
    Look { id: "gm", name: "GM", plays: Plays::Drums, badge: [0, 4, 4, 36, 36, 165, 173, 173], skin: Some(&SKINS[10]) },
    Look { id: "otava", name: "Otava", plays: Plays::Notes, badge: [128, 32, 16, 9, 0, 0, 9, 0], skin: Some(&SKINS[0]) },
    Look { id: "ukko", name: "Ukko", plays: Plays::Notes, badge: [12, 24, 48, 124, 24, 48, 96, 64], skin: Some(&SKINS[1]) },
    Look { id: "turso", name: "Turso", plays: Plays::Notes, badge: [60, 126, 90, 126, 60, 90, 153, 102], skin: Some(&SKINS[4]) },
    Look { id: "louhi", name: "Louhi", plays: Plays::Notes, badge: [60, 126, 255, 231, 219, 189, 126, 255], skin: Some(&SKINS[5]) },
    Look { id: "kullervo", name: "Kullervo", plays: Plays::Notes, badge: [1, 3, 6, 140, 88, 48, 80, 136], skin: Some(&SKINS[2]) },
    Look { id: "ilmarinen", name: "Ilmarinen", plays: Plays::Notes, badge: [62, 126, 62, 24, 24, 24, 24, 24], skin: Some(&SKINS[3]) },
    Look { id: "c64", name: "Ahjo Kantele", plays: Plays::Notes, badge: [36, 126, 195, 66, 66, 195, 126, 36], skin: Some(&SKINS[6]) },
    Look { id: "sampo", name: "Sampo", plays: Plays::Notes, badge: [152, 89, 38, 216, 27, 100, 154, 25], skin: Some(&SKINS[7]) },
    Look { id: "vipunen", name: "Vipunen", plays: Plays::Notes, badge: [126, 129, 129, 129, 78, 80, 96, 0], skin: Some(&SKINS[8]) },
    Look { id: "ilmatar", name: "Ilmatar", plays: Plays::Notes, badge: [48, 120, 216, 57, 63, 62, 28, 20], skin: Some(&SKINS[9]) },
    Look { id: "general-midi", name: "General MIDI", plays: Plays::Notes, badge: [0, 4, 4, 36, 36, 165, 173, 173], skin: Some(&SKINS[10]) },
    Look { id: "midi", name: "MIDI", plays: Plays::Notes, badge: [60, 66, 129, 165, 129, 90, 60, 0], skin: Some(&SKINS[11]) },
    Look { id: "acid", name: "Hiisi", plays: Plays::Notes, badge: [0, 96, 144, 145, 18, 18, 12, 0], skin: Some(&SKINS[12]) },
    Look { id: "pluck", name: "Glass pluck", plays: Plays::Notes, badge: [0, 4, 4, 36, 36, 165, 173, 173], skin: None },
    Look { id: "audio", name: "Audio", plays: Plays::Audio, badge: [0, 16, 82, 90, 219, 90, 82, 16], skin: None },
];
