//! The marks of the skins: what is drawn on the faceplate, on the strip of the program and along
//! the model plate. The shapes are those of the skin section of `client/style.css`.

use super::Skin;
use gpui_kit::*;

const WHITE: u32 = 0xffffff;
const BLACK: u32 = 0x000000;
/// The thickness of the vents, and of what a skin has in their place
pub const VENTS: f32 = 16.0;

fn tint(color: u32, alpha: f32) -> Hsla {
    Hsla::from(rgb(color)).opacity(alpha)
}

/// Draws in an area. Positions are from its corner.
struct Brush<'a> {
    area: Bounds<Pixels>,
    window: &'a mut Window,
    /// The sides change places, for what runs along a plate that stands
    turned: bool,
}

/// A part of every period of a pattern, with its color
type Band = (f32, f32, Hsla);

impl Brush<'_> {
    fn width(&self) -> f32 {
        f32::from(if self.turned {
            self.area.size.height
        } else {
            self.area.size.width
        })
    }
    fn height(&self) -> f32 {
        f32::from(if self.turned {
            self.area.size.width
        } else {
            self.area.size.height
        })
    }
    fn at(&self, x: f32, y: f32) -> Point<Pixels> {
        let (x, y) = if self.turned { (y, x) } else { (x, y) };
        self.area.origin + point(px(x), px(y))
    }
    fn place(&self, [x, y, width, height]: [f32; 4]) -> Bounds<Pixels> {
        let (width, height) = if self.turned {
            (height, width)
        } else {
            (width, height)
        };
        Bounds::new(self.at(x, y), size(px(width), px(height)))
    }

    fn rect(&mut self, place: [f32; 4], color: impl Into<Background>) {
        let place = self.place(place);
        self.window.paint_quad(fill(place, color));
    }
    /// A color that changes from the top of an area to its bottom
    fn fade(&mut self, place: [f32; 4], top: Hsla, bottom: Hsla) {
        let angle = if self.turned { 90.0 } else { 180.0 };
        let ends = (linear_color_stop(top, 0.0), linear_color_stop(bottom, 1.0));
        self.rect(place, linear_gradient(angle, ends.0, ends.1));
    }
    fn disc(&mut self, x: f32, y: f32, radius: f32, color: Hsla) {
        let place = self.place([x - radius, y - radius, radius * 2.0, radius * 2.0]);
        self.window
            .paint_quad(fill(place, color).corner_radii(px(radius)));
    }
    /// An ellipse, drawn as a bar with round ends
    fn cloud(&mut self, x: f32, y: f32, [wide, tall]: [f32; 2], color: Hsla) {
        let place = self.place([x - wide, y - tall, wide * 2.0, tall * 2.0]);
        self.window
            .paint_quad(fill(place, color).corner_radii(px(tall)));
    }
    fn shape(&mut self, corners: &[(f32, f32)], color: Hsla) {
        let mut path = PathBuilder::fill();
        let corners: Vec<_> = corners.iter().map(|(x, y)| self.at(*x, *y)).collect();
        path.add_polygon(&corners, true);
        if let Ok(path) = path.build() {
            self.window.paint_path(path, color);
        }
    }

    /// Bands across a direction in degrees, as a gradient of CSS has them: 0 runs up, 90 to the
    /// right. They come again after a period, or once without one.
    fn bands(&mut self, degrees: f32, period: Option<f32>, bands: &[Band]) {
        let (sin, cos) = degrees.to_radians().sin_cos();
        let (width, height) = (self.width(), self.height());
        let length = (width * sin).abs() + (height * cos).abs();
        let reach = width + height;
        let corner = |along: f32, across: f32| {
            let along = along - length / 2.0;
            (
                width / 2.0 + sin * along + cos * across,
                height / 2.0 - cos * along + sin * across,
            )
        };
        for (from, to, color) in bands {
            let mut path = PathBuilder::fill();
            let mut start = 0.0;
            while start < length {
                let (from, to) = (start + from, start + to);
                let corners = [
                    corner(from, -reach),
                    corner(from, reach),
                    corner(to, reach),
                    corner(to, -reach),
                ]
                .map(|(x, y)| self.at(x, y));
                path.add_polygon(&corners, true);
                match period {
                    Some(period) => start += period,
                    None => break,
                }
            }
            if let Ok(path) = path.build() {
                self.window.paint_path(path, *color);
            }
        }
    }
    /// Lines from the top to the bottom that come again to the right
    fn columns(&mut self, period: f32, bands: &[Band]) {
        let (width, height) = (self.width(), self.height());
        let mut x = 0.0;
        while x < width {
            for (from, to, color) in bands {
                self.rect([x + from, 0.0, to - from, height], *color);
            }
            x += period;
        }
    }
    /// Lines from the left to the right that come again below
    fn rows(&mut self, period: f32, bands: &[Band]) {
        let (width, height) = (self.width(), self.height());
        let mut y = 0.0;
        while y < height {
            for (from, to, color) in bands {
                self.rect([0.0, y + from, width, to - from], *color);
            }
            y += period;
        }
    }
    /// The same mark on every tile of a size
    fn tiles(&mut self, [wide, tall]: [f32; 2], mut draw: impl FnMut(&mut Self, f32, f32)) {
        let (width, height) = (self.width(), self.height());
        let mut y = 0.0;
        while y < height {
            let mut x = 0.0;
            while x < width {
                draw(self, x, y);
                x += wide;
            }
            y += tall;
        }
    }
    /// A line of a height along the bottom
    fn underline(&mut self, height: f32, color: u32) {
        let (width, bottom) = (self.width(), self.height());
        self.rect([0.0, bottom - height, width, height], rgb(color));
    }
    fn sucker(&mut self, x: f32, y: f32, radius: f32) {
        self.disc(x, y, radius * 0.94, tint(0xb9513c, 1.0));
        self.disc(x, y, radius * 0.68, tint(0xffd2c4, 1.0));
        self.disc(x, y, radius * 0.36, tint(0x2a0d18, 1.0));
    }
    fn wood(&mut self) {
        let area = [0.0, 0.0, self.width(), self.height()];
        self.fade(area, tint(0x8a5a30, 1.0), tint(0x5a3819, 1.0));
        let grain = [
            (0.0, 1.0, tint(BLACK, 0.2)),
            (7.0, 8.0, tint(WHITE, 0.07)),
            (13.0, 14.0, tint(BLACK, 0.12)),
        ];
        self.columns(23.0, &grain);
    }
    fn hazard(&mut self, width: f32) {
        let bands = [
            (0.0, width, tint(0xffd81f, 1.0)),
            (width, width * 2.0, tint(0x15161a, 1.0)),
        ];
        self.bands(-45.0, Some(width * 2.0), &bands);
    }
}

fn paint(turned: bool, draw: impl FnOnce(&mut Brush) + 'static) -> impl Styled + IntoElement {
    canvas(
        |_, _, _| (),
        move |area, (), window, _| {
            window.with_content_mask(Some(ContentMask { bounds: area }), |window| {
                draw(&mut Brush {
                    area,
                    window,
                    turned,
                });
            });
        },
    )
}

/// The faceplate: the marks of the skin, a streak of light, and a sheen from the top
pub fn faceplate(skin: &'static Skin) -> impl IntoElement {
    paint(false, move |brush| {
        let (width, height) = (brush.width(), brush.height());
        let (upper, lower) = (height * 0.4, height * 0.6);
        let none = tint(WHITE, 0.0);
        brush.fade([0.0, 0.0, width, upper], tint(WHITE, 0.06), none);
        let shade = (tint(BLACK, 0.0), tint(BLACK, 0.05));
        brush.fade([0.0, upper, width, lower], shade.0, shade.1);
        let streak = [
            (56.0, 120.0, tint(WHITE, 0.08)),
            (138.0, 156.0, tint(WHITE, 0.05)),
        ];
        brush.bands(115.0, None, &streak);
        match skin.name {
            "otava" => brush.tiles([190.0, 150.0], |brush, x, y| {
                for (left, top, radius, color, alpha) in [
                    (107.0, 95.0, 0.9, WHITE, 0.7),
                    (191.0, 139.0, 0.9, WHITE, 0.45),
                    (55.0, 43.0, 1.3, 0xffe27a, 0.7),
                    (149.0, 57.0, 0.9, WHITE, 0.35),
                    (75.0, 109.0, 0.9, 0x8fe9ff, 0.5),
                ] {
                    brush.disc(x + left, y + top, radius, tint(color, alpha));
                }
            }),
            "ukko" => brush.bands(105.0, Some(9.0), &[(0.0, 1.0, tint(WHITE, 0.035))]),
            "ilmarinen" => {
                let ember = tint(0xff7a1a, 0.12);
                let glow = height * 0.38;
                brush.fade(
                    [0.0, height - glow, width, glow],
                    tint(0xff7a1a, 0.0),
                    ember,
                );
                brush.rows(3.0, &[(0.0, 1.0, tint(WHITE, 0.03))]);
            }
            "turso" => {
                let (light, deep) = (height * 0.62, height * 0.46);
                let sea = (tint(0x5ff0cf, 0.07), tint(0x5ff0cf, 0.0));
                brush.fade([0.0, 0.0, width, light], sea.0, sea.1);
                let dark = (tint(BLACK, 0.0), tint(BLACK, 0.1));
                brush.fade([0.0, height - deep, width, deep], dark.0, dark.1);
            }
            "louhi" => {
                let grain = [
                    (0.0, 1.0, tint(BLACK, 0.08)),
                    (7.0, 8.0, tint(WHITE, 0.025)),
                ];
                brush.bands(92.0, Some(19.0), &grain);
            }
            "vipunen" => brush.columns(11.0, &[(0.0, 2.0, tint(WHITE, 0.02))]),
            "ilmatar" => {
                let dawn = height * 0.46;
                let blush = (tint(0xffd6c4, 0.0), tint(0xffd6c4, 0.55));
                brush.fade([0.0, height - dawn, width, dawn], blush.0, blush.1);
                brush.tiles([310.0, 170.0], |brush, x, y| {
                    brush.cloud(x + 175.0, y + 111.0, [55.0, 5.5], tint(WHITE, 0.4));
                    brush.cloud(x + 305.0, y + 11.0, [36.0, 3.6], tint(WHITE, 0.32));
                });
            }
            "acid" | "tr-606" | "tr-909" => {
                let brushed = [(0.0, 1.0, tint(WHITE, 0.05)), (1.0, 2.0, tint(BLACK, 0.04))];
                brush.rows(4.0, &brushed);
            }
            "hex" => brush.tiles([28.0, 49.0], |brush, x, y| {
                let comb = tint(WHITE, 0.05);
                for (left, top) in [(0.0, 0.0), (14.0, 24.5)] {
                    let (x, y) = (x + left, y + top);
                    brush.shape(&[(x, y), (x + 14.0, y + 8.0), (x, y + 16.0)], comb);
                    brush.shape(
                        &[(x + 28.0, y), (x + 14.0, y + 8.0), (x + 28.0, y + 16.0)],
                        comb,
                    );
                }
            }),
            "kohina" => brush.rows(3.0, &[(0.0, 1.0, tint(WHITE, 0.045))]),
            _ => {}
        }
    })
    .absolute()
    .top_0()
    .left_0()
    .size_full()
}

/// What a module that fills a row keeps free at the end of its strip
pub fn strip_room(skin: &Skin) -> f32 {
    match skin.name {
        "otava" | "louhi" | "ilmatar" => 132.0,
        "ukko" => 88.0,
        "turso" => 112.0,
        "sampo" => 172.0,
        "tr-808" => 116.0,
        "kohina" => 83.0,
        _ => 0.0,
    }
}

/// The strip of the instrument and its program, which catches the light in its upper half
pub fn strip(skin: &'static Skin, audible: bool) -> impl IntoElement {
    paint(false, move |brush| {
        let (width, height) = (brush.width(), brush.height());
        let middle = height / 2.0;
        brush.rect([0.0, 0.0, width, middle], tint(WHITE, 0.16));
        brush.rect([0.0, middle, width, middle], tint(BLACK, 0.08));
        match skin.name {
            "otava" => {
                for (right, top) in [
                    (118.0, 5.0),
                    (98.0, 12.0),
                    (80.0, 16.0),
                    (60.0, 22.0),
                    (56.0, height - 12.0),
                    (28.0, height - 15.0),
                    (24.0, 18.0),
                ] {
                    let (x, y) = (width - right - 3.5, top + 3.5);
                    brush.disc(x, y, 2.5, tint(0xffe27a, 0.35));
                    brush.disc(x, y, 1.5, tint(0xffe27a, 1.0));
                }
            }
            "ukko" => {
                let end = brush.place([width - 88.0, 0.0, 88.0, height]);
                let mask = Some(ContentMask { bounds: end });
                brush.window.with_content_mask(mask, |window| {
                    let mut end = Brush {
                        area: end,
                        window,
                        turned: false,
                    };
                    end.hazard(9.0);
                });
            }
            "kullervo" | "cr-78" => brush.wood(),
            "ilmarinen" => brush.underline(3.0, 0xc9773c),
            "turso" => {
                brush.underline(3.0, skin.accent);
                for (right, wide) in [
                    (10.0, 26.0),
                    (38.0, 22.0),
                    (62.0, 18.0),
                    (82.0, 14.0),
                    (98.0, 10.0),
                ] {
                    brush.sucker(width - right - wide / 2.0, middle, wide / 2.0);
                }
            }
            "louhi" => {
                let sky = brush.place([width - 108.0, height - 40.0, 96.0, 32.0]);
                let (x, y) = (width - 60.0, height - 8.0);
                let mask = Some(ContentMask { bounds: sky });
                let area = brush.area;
                brush.window.with_content_mask(mask, |window| {
                    let mut sky = Brush {
                        area,
                        window,
                        turned: false,
                    };
                    sky.disc(x, y, 25.0, tint(0xffc247, 0.3));
                    sky.disc(x, y, 20.0, tint(0xffc247, 1.0));
                });
                let (left, right) = (width - 120.0, width);
                let top = (width - 60.0, height - 24.0);
                let hill = [(left, height), top, (right, height)];
                brush.shape(&hill, tint(0x7a4048, 1.0));
                let hill = [
                    (left + 4.0, height),
                    (top.0, top.1 + 1.6),
                    (right - 4.0, height),
                ];
                brush.shape(&hill, tint(0x431a20, 1.0));
            }
            "c64" => brush.underline(4.0, 0x5c4a37),
            "sampo" => drive(brush, width, middle, audible),
            "vipunen" => brush.underline(3.0, 0xb8923a),
            "ilmatar" => {
                let sea = linear_gradient(
                    90.0,
                    linear_color_stop(tint(0xf6c6b4, 0.0), 0.0),
                    linear_color_stop(tint(0xf6c6b4, 1.0), 0.6),
                );
                brush.rect([width - 240.0, 0.0, 240.0, height], sea);
                let (x, y) = (width - 72.0, height - 6.0);
                brush.disc(x, y, 21.0, tint(0xf7a07f, 1.0));
                brush.disc(x, y, 15.0, tint(0xffd9a0, 1.0));
                brush.rect([0.0, height - 9.0, width, 9.0], rgb(0x2b4f73));
                let mut x = width - 6.0;
                while x > 0.0 {
                    let crest = [x - 6.0, height - 9.0, 12.0, 1.5];
                    brush.rect(crest, rgb(0xf3f8fb));
                    brush.disc(x, height - 9.0, 2.5, tint(0xf3f8fb, 0.5));
                    x -= 24.0;
                }
            }
            "general-midi" => brush.underline(4.0, 0x1f7a7a),
            "midi" => {
                brush.underline(2.0, 0xf1f7f6);
                brush.rect([0.0, height - 6.0, width, 1.0], rgb(0xf1f7f6));
            }
            "acid" | "tr-606" | "tr-909" => brush.underline(4.0, skin.accent),
            "tr-808" => {
                for (place, color) in [0xd9352a, 0xef7d1a, 0xf2c230, 0xf1ead2]
                    .into_iter()
                    .enumerate()
                {
                    let left = width - 108.0 + place as f32 * 24.0;
                    brush.rect([left, middle - 6.0, 24.0, 12.0], rgb(color));
                }
            }
            "chip" => {
                brush.rect([0.0, height - 8.0, width, 3.0], rgb(0xc8202c));
                brush.rect([0.0, height - 14.0, width, 3.0], rgb(0xc8202c));
            }
            "hex" => brush.underline(3.0, 0xff2e63),
            "kohina" => {
                for line in 0..9 {
                    let left = width - 75.0 + line as f32 * 7.0;
                    brush.rect([left, middle - 6.0, 2.0, 12.0], rgb(0xdfe6ee));
                    brush.rect([left + 3.0, middle - 6.0, 1.0, 12.0], rgb(0x7fd8f5));
                }
            }
            _ => {}
        }
    })
    .absolute()
    .top_0()
    .left_0()
    .size_full()
}

/// The floppy drive of Sampo. Its lamp is lit while the track sounds.
fn drive(brush: &mut Brush, width: f32, middle: f32, audible: bool) {
    let left = width - 165.0;
    brush.rect([left, middle - 17.0, 154.0, 34.0], rgb(0x050505));
    let case = [left + 1.0, middle - 16.0, 152.0, 32.0];
    brush.fade(case, tint(0x55585d, 1.0), tint(0x303337, 1.0));
    brush.rect([width - 154.0, middle - 6.5, 132.0, 5.0], rgb(0x050505));
    brush.rect([width - 106.0, middle - 9.0, 36.0, 10.0], rgb(0x050505));
    brush.rect([width - 39.0, middle + 3.5, 18.0, 9.0], rgb(0x050505));
    let button = [width - 38.0, middle + 4.5, 16.0, 7.0];
    brush.fade(button, tint(0xf2f0e6, 1.0), tint(0xb9b4a3, 1.0));
    let lamp = if audible { 0x3fdc6d } else { 0x5c6b4a };
    brush.rect([width - 150.0, middle + 6.0, 8.0, 4.0], rgb(lamp));
}

/// The ground of the model plate and its ink, where the skin has others
pub fn cheek(skin: &Skin) -> Option<u32> {
    matches!(skin.name, "kullervo" | "cr-78").then_some(0xf6e7cf)
}

/// The wood of a cheek
pub fn wood(wide: bool) -> impl IntoElement {
    // The grain runs along a plate that stands.
    paint(wide, |brush| brush.wood())
        .absolute()
        .top_0()
        .left_0()
        .size_full()
}

/// The vents along the model plate, or what the skin has in their place
pub fn vents(skin: Option<&'static Skin>, wide: bool) -> impl Styled + IntoElement {
    // Drawn as if the plate lay along the bottom
    paint(!wide, move |brush| {
        let (width, height) = (brush.width(), brush.height());
        let inner = 12.0;
        let top = (height - inner) / 2.0;
        let middle = height / 2.0;
        let (name, dark) = skin.map_or(("", false), |skin| (skin.name, skin.dark));
        match name {
            "ukko" => brush.hazard(5.0),
            "kullervo" | "cr-78" => {}
            "ilmarinen" | "vipunen" => {
                let (cap, ruler) = skin.map_or((BLACK, BLACK), |skin| (skin.cap, skin.ruler));
                brush.rect([0.0, 0.0, width, height], rgb(cap));
                brush.rect([1.0, 1.0, width - 2.0, height - 2.0], rgb(ruler));
                brush.tiles([4.0, 4.0], |brush, x, y| {
                    for (x, y) in [(x + 2.0, y + 2.0), (x + 4.0, y + 4.0)] {
                        if x < width - 1.0 && y < height - 1.0 {
                            brush.disc(x, y, 1.1, tint(0x050505, 1.0));
                        }
                    }
                });
            }
            "turso" => {
                let mut x = 9.0;
                while x + 8.0 <= width {
                    brush.sucker(x, middle, 8.0);
                    x += 18.0;
                }
            }
            "louhi" => {
                brush.rect([0.0, 1.0, width, 14.0], rgb(0x240a0f));
                brush.disc(width / 2.0, middle, 5.0, tint(0xffc247, 1.0));
            }
            "sampo" => {
                let left = width - 92.0;
                brush.rect([left, 0.0, 92.0, height], rgb(0x0b0b0b));
                let case = [left + 1.0, 1.0, 90.0, height - 2.0];
                brush.fade(case, tint(0x5b5e62, 1.0), tint(0x3a3d42, 1.0));
                brush.rect([left + 8.0, middle - 2.0, 58.0, 4.0], rgb(0x0b0b0b));
                brush.rect([left + 28.0, middle - 5.0, 18.0, 10.0], rgb(0x0b0b0b));
                brush.rect([left + 75.0, middle - 5.0, 10.0, 10.0], rgb(0x0b0b0b));
                let accent = skin.map_or(WHITE, |skin| skin.accent);
                brush.rect([left + 76.0, middle - 4.0, 8.0, 8.0], rgb(accent));
            }
            "ilmatar" => {
                let sky = (tint(0xf7a07f, 1.0), tint(0x2b4f73, 1.0));
                brush.fade([0.0, 1.0, width, 14.0], sky.0, sky.1);
                let mut x = 9.0;
                while x < width {
                    brush.disc(x, 15.0, 2.0, tint(0xf3f8fb, 0.8));
                    x += 18.0;
                }
            }
            "general-midi" => brush.tiles([48.0, height], |brush, x, _| {
                brush.rect([x, 1.0, 10.0, 14.0], rgb(0x1f7a7a));
                brush.disc(x + 23.0, middle, 5.0, tint(0x7a3fb0, 1.0));
                brush.rect([x + 34.0, 1.0, 3.0, 14.0], rgb(0xf2c230));
                brush.rect([x + 39.0, 1.0, 3.0, 14.0], rgb(0xf2c230));
            }),
            _ => {
                let light = match name {
                    "hex" => tint(0xff2e63, 1.0),
                    "kohina" => tint(0x7fd8f5, 1.0),
                    _ if dark => tint(WHITE, 0.16),
                    _ => tint(WHITE, 0.8),
                };
                let mut x = 0.0;
                while x + 3.0 <= width {
                    brush.rect([x, top, 2.0, inner], tint(0x141414, 0.55));
                    brush.rect([x + 2.0, top, 1.0, inner], light);
                    x += 6.0;
                }
            }
        }
    })
}

/// The color of the lamp of a module that sounds
pub fn lamp(skin: Option<&Skin>) -> u32 {
    match skin.map(|skin| skin.name) {
        Some("c64") => 0xe0332a,
        _ => crate::colors::GREEN,
    }
}

/// The caps of the knobs of Tuoni run through warm colors.
pub fn cap(skin: Option<&Skin>, place: usize) -> Option<u32> {
    let colors = [Some(0xd9352a), None, Some(0xf2c230), Some(0xf1ead2)];
    skin.filter(|skin| skin.name == "tr-808")
        .and_then(|_| colors[place % 4])
}
