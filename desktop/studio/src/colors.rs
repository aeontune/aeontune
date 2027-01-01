//! The colours of the surface. Light mode is that of the web studio (`client/style.css`), and dark
//! mode is its counterpart. Clips, meters and the display are the same in both.

use gpui_kit::{Hsla, hsla};

pub struct Colors {
    /// Text, edges and switches that are on
    pub ink: u32,
    /// Less important text
    pub quiet: u32,
    /// Behind everything, and where the song has ended
    pub page: u32,
    pub surface: u32,
    /// Empty bars
    pub inset: u32,
    /// Plates: the ruler, buttons and the wells of the faders
    pub ruler: u32,
    pub button: u32,
    pub edge: u32,
    pub line: u32,
    pub grid: u32,
    pub control: u32,
    /// The lit edge of a plate
    pub light: u32,
    pub focus: u32,
    /// The marker of the place that plays
    pub play: u32,
    /// Bars of the loop in the ruler
    pub band: u32,
    /// Something that the user has to know
    pub alert: u32,
    /// The veil over what the overview shows
    pub veil: u32,
}

pub const LIGHT: Colors = Colors {
    ink: 0x141414,
    quiet: 0x55554f,
    page: 0xcfcfca,
    surface: 0xf3f3ef,
    inset: 0xe9e9e4,
    ruler: 0xdfdfd9,
    button: 0xe4e4de,
    edge: 0x141414,
    line: 0xb2b2ab,
    grid: 0xcdcdc6,
    control: 0x6e6e69,
    light: 0xffffff,
    focus: 0x5335ad,
    play: 0x0a7a33,
    band: 0xf8dda8,
    alert: 0xa31510,
    veil: 0xffffff61,
};

pub const DARK: Colors = Colors {
    ink: 0xefefe9,
    quiet: 0xb4b4aa,
    page: 0x131312,
    surface: 0x242422,
    inset: 0x1b1b1a,
    ruler: 0x2e2e2b,
    button: 0x383835,
    edge: 0x000000,
    line: 0x4a4a44,
    grid: 0x2c2c29,
    control: 0x85857d,
    light: 0x46463f,
    focus: 0xb9a5ff,
    play: 0x3fdc6d,
    band: 0x5e4718,
    alert: 0xff8d84,
    veil: 0xffffff24,
};

pub const AMBER: u32 = 0xffb238;
pub const GREEN: u32 = 0x3fdc6d;
/// Of the display of the transport
pub const WELL: u32 = 0x0b0b0b;

/// The hues of the colour numbers that a project stores, as in `client/track-controls.tsx`
const HUES: [f32; 12] = [
    28.0, 210.0, 135.0, 268.0, 50.0, 355.0, 178.0, 322.0, 85.0, 194.0, 238.0, 295.0,
];

/// The colour of a track, or of its pattern with a number: four shades tell neighbours apart.
pub fn track_color(color: Option<u8>, track: usize, number: u32) -> Hsla {
    let color = color.map_or(track, usize::from) % HUES.len();
    let step = (number.max(1) - 1) % 4;
    hsla(HUES[color] / 360.0, 0.68, 0.76 - step as f32 * 0.06, 1.0)
}
