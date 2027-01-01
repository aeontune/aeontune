//! The tone of a channel: a low cut, an equalizer with its curve, and the width

use super::Mixer;
use super::panel::{BAR, EDGE, GAP, HEAD, KNOBS, TITLE, card, columns, grid, hint, press, words};
use crate::colors::AMBER;
use crate::session::{Channel, Follows, Owner};
use aeon_play::channel_panel::{
    BAND_GAIN, BAND_HZ, BAND_Q, BANDS, LOW_CUT, NO_LOW_CUT, PLAIN_WIDTH, SLOPES, SPREAD, TONE_HZ,
    WIDTH, bands, set_band, tone_db,
};
use aeon_project::{EqBand, LowCut, Tone};
use gpui_kit::prelude::FluentBuilder;
use gpui_kit::*;

const CURVE: f32 = 96.0;
/// Decibels from the middle of the picture to its edge
const RANGE_DB: f64 = 24.0;
/// The least width of a part, which has room for three knobs
const PART: f32 = 200.0;
const NOTE: f32 = 48.0;
const PART_HEIGHT: f32 = 2.0 * EDGE + TITLE + KNOBS + NOTE;
const PARTS: usize = 6;

/// The height of the panel in a mixer of this width
pub fn height(width: f32) -> f32 {
    let rows = PARTS.div_ceil(columns(width, PART, PARTS)) as f32;
    HEAD + BAR + GAP + CURVE + GAP + rows * (PART_HEIGHT + GAP)
}

/// What the low cut and the equalizer do to each frequency. The knobs say the same in words.
fn curve(tone: Tone, line: u32, grid: u32) -> impl IntoElement {
    canvas(
        |_, _, _| (),
        move |bounds, (), window, _| {
            let (wide, high) = (f32::from(bounds.size.width), f32::from(bounds.size.height));
            let (least, most) = TONE_HZ;
            let y = |decibels: f64| {
                let share = decibels.clamp(-RANGE_DB, RANGE_DB) / RANGE_DB;
                high / 2.0 * (1.0 - share as f32)
            };
            let at = |x: f32, y: f32| bounds.origin + point(px(x), px(y));
            let mut rule = |x: f32, y: f32, width: f32, height: f32| {
                let place = Bounds::new(at(x, y), size(px(width), px(height)));
                window.paint_quad(fill(place, rgb(grid)));
            };
            for hz in [100.0, 1000.0, 10_000.0_f64] {
                let share = (hz / least).ln() / (most / least).ln();
                rule(wide * share as f32, 0.0, 1.0, high);
            }
            for decibels in [12.0, 0.0, -12.0] {
                rule(0.0, y(decibels), wide, 1.0);
            }
            let mut path = PathBuilder::stroke(px(2.0));
            for step in 0..=160_u8 {
                let share = f64::from(step) / 160.0;
                let hz = least * (most / least).powf(share);
                let place = at(wide * share as f32, y(tone_db(&tone, hz)));
                if step == 0 {
                    path.move_to(place);
                } else {
                    path.line_to(place);
                }
            }
            if let Ok(path) = path.build() {
                window.paint_path(path, rgb(line));
            }
        },
    )
    .size_full()
}

impl Mixer<'_> {
    pub(super) fn tone(
        &self,
        channel: Channel,
        owner: &Owner,
        cx: &App,
    ) -> impl IntoElement + use<> {
        let (colors, locked, name) = (self.colors, owner.locked, owner.name);
        let tone = owner.tone.unwrap_or_default();
        let bypass = press(
            "tone-bypass",
            format!("Bypass the tone of {name}"),
            "Hear the channel without its tone",
            tone.bypass.then_some(AMBER),
            locked,
            colors,
        )
        .when(!locked, |this| {
            this.on_click(self.step(move |session| {
                session.turn_tone(channel, |tone| tone.bypass = !tone.bypass);
            }))
        })
        .child("Bypass");
        let idle = locked || owner.tone.is_none();
        let reset = press(
            "tone-reset",
            format!("Reset the tone of {name}"),
            "Open the low cut and set the equalizer and the width to neutral",
            None,
            idle,
            colors,
        )
        .when(!idle, |this| {
            this.on_click(self.step(move |session| {
                session.turn_tone(channel, |tone| *tone = Tone::default());
            }))
        })
        .child("Reset");
        let mut parts = vec![self.low_cut(channel, owner, &tone, cx)];
        let current = bands(&tone);
        for (index, (title, initial)) in BANDS.into_iter().enumerate() {
            let band = current[index].unwrap_or(initial);
            let turn = move |change: fn(&mut EqBand, f64)| {
                move |session: &mut crate::session::Session, value: f64| {
                    session.turn_tone(channel, |tone| {
                        let mut band = bands(tone)[index].unwrap_or(initial);
                        change(&mut band, value);
                        set_band(tone, index, band);
                    });
                }
            };
            let id = |knob: usize| ("band", index * 3 + knob).into();
            let about = |knob: &str| format!("{name} {} {knob}", title.to_lowercase());
            let mut knobs = vec![
                self.turner(
                    id(0),
                    about("gain"),
                    (&BAND_GAIN, band.gain_db, 0.0),
                    locked,
                    turn(|band, value| band.gain_db = value),
                ),
                self.turner(
                    id(1),
                    about("frequency"),
                    (&BAND_HZ, band.hz, initial.hz),
                    locked,
                    turn(|band, value| band.hz = value),
                ),
            ];
            // The width of a shelf is fixed.
            if let Some(q) = initial.q {
                knobs.push(self.turner(
                    id(2),
                    about("Q"),
                    (&BAND_Q, band.q.unwrap_or(q), q),
                    locked,
                    turn(|band, value| band.q = Some(value)),
                ));
            }
            parts.push(self.part(("part", index + 1), title, tone.bypass, knobs, None));
        }
        let widths = [
            (
                "width",
                &WIDTH,
                tone.width.unwrap_or(PLAIN_WIDTH),
                PLAIN_WIDTH,
            ),
            ("spread", &SPREAD, tone.spread.unwrap_or(0.0), 0.0),
        ];
        let widths = widths.map(|(id, knob, value, initial)| {
            self.turner(
                id.into(),
                format!("{name} stereo {id}"),
                (knob, value, initial),
                locked,
                move |session, value| {
                    session.turn_tone(channel, |tone| {
                        if id == "width" {
                            tone.width = Some(value);
                        } else {
                            tone.spread = Some(value);
                        }
                    });
                },
            )
        });
        let note = "Width changes stereo sounds. Spread widens mono sounds.";
        let note = div()
            .text_size(px(11.0))
            .line_height(px(15.0))
            .text_color(rgb(colors.quiet))
            .child(note);
        parts.push(self.part(
            ("part", PARTS - 1),
            "Stereo",
            tone.bypass,
            widths.into(),
            Some(note.into_any_element()),
        ));
        let columns = columns(self.width, PART, PARTS);
        self.panel("tone", format!("{name} tone"), height(self.width))
            .child(
                div()
                    .h(px(BAR))
                    .flex()
                    .gap(px(8.0))
                    .child(bypass)
                    .child(reset),
            )
            .child(
                div()
                    .h(px(CURVE))
                    .flex_none()
                    .border_1()
                    .border_color(rgb(colors.line))
                    .bg(rgb(colors.surface))
                    .overflow_hidden()
                    .child(curve(tone, colors.focus, colors.grid)),
            )
            .child(grid(parts, columns, None))
    }

    fn low_cut(&self, channel: Channel, owner: &Owner, tone: &Tone, cx: &App) -> AnyElement {
        let (cut, name, locked) = (tone.low_cut.unwrap_or(NO_LOW_CUT), owner.name, owner.locked);
        let knob = self.lane_turner(
            "low-cut".into(),
            format!("{name} low cut"),
            (&LOW_CUT, 0.0),
            locked,
            (channel, "lowCut"),
            cx,
        );
        let options = SLOPES.map(|slope| format!("{slope} dB").into()).to_vec();
        let current = SLOPES.iter().position(|slope| *slope == cut.slope);
        let slope = self.choice(
            "slope",
            format!("Slope of the low cut of {name}"),
            (options, current.unwrap_or(1)),
            86.0,
            locked,
            move |session, at| {
                session.turn_tone(channel, |tone| {
                    let cut = tone.low_cut.unwrap_or(NO_LOW_CUT);
                    let slope = SLOPES[at];
                    tone.low_cut = Some(LowCut { slope, ..cut });
                });
            },
        );
        let slope = div()
            .flex()
            .flex_col()
            .items_center()
            .justify_center()
            .gap(px(4.0))
            .text_size(px(12.0))
            .child("Slope")
            .child(slope);
        let mut back = self.returns(0, channel, &["lowCut"], cx);
        let follows = self.session.read(cx).follows(channel, "lowCut");
        // There is room for one of them.
        if back.is_empty() && follows != Follows::Nothing {
            back.push(hint(self.colors).into_any_element());
        }
        let back = back.pop();
        self.part(("part", 0), "Low cut", tone.bypass, vec![knob, slope], back)
    }

    /// A part with its title, its knobs and a note
    fn part(
        &self,
        id: (&'static str, usize),
        title: &'static str,
        bypassed: bool,
        knobs: Vec<Div>,
        note: Option<AnyElement>,
    ) -> AnyElement {
        card(id, title.into(), self.colors)
            .h(px(PART_HEIGHT))
            .child(words(title).h(px(TITLE)))
            .child(
                div()
                    .h(px(KNOBS))
                    .flex()
                    .justify_around()
                    .when(bypassed, |this| this.opacity(0.5))
                    .children(knobs),
            )
            .children(note)
            .into_any_element()
    }
}
