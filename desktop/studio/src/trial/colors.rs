//! The colours of the surface in light and in dark mode. The plates of the instruments have skins
//! of their own, which are the same in both.

pub struct Colors {
    pub page: u32,
    pub text: u32,
    pub edge: u32,
    pub header: u32,
    pub timeline: u32,
    pub bar: u32,
    pub line: u32,
    pub white_key: u32,
    pub black_key: u32,
    pub selected: u32,
    /// How much of its colour a clip has behind its notes
    pub clip: f32,
}

pub const LIGHT: Colors = Colors {
    page: 0xffffff,
    text: 0x14161a,
    edge: 0x1d2025,
    header: 0xe9ebf1,
    timeline: 0xf5f6fa,
    bar: 0xb4b8c6,
    line: 0xdfe2ea,
    white_key: 0xf9fafc,
    black_key: 0xe2e5ee,
    selected: 0x000000,
    clip: 0.25,
};

pub const DARK: Colors = Colors {
    page: 0x14161a,
    text: 0xeceef4,
    edge: 0x050608,
    header: 0x262a32,
    timeline: 0x1b1e24,
    bar: 0x474d5b,
    line: 0x2a2e37,
    white_key: 0x2a2e37,
    black_key: 0x1e2128,
    selected: 0xffffff,
    clip: 0.3,
};
