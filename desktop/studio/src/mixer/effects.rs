//! The effects of a channel in their order, and what each compressor listens to

use super::Mixer;
use super::panel::{BAR, EDGE, GAP, HEAD, KNOBS, card, columns, grid, press, words};
use crate::colors::AMBER;
use crate::controls::icon;
use crate::session::{Channel, Owner};
use crate::songs::NOTES;
use aeon_play::channel_panel::{
    EffectType, MAX_EFFECTS, VOCAL_PRESETS, VOCAL_SCALES, set_vocal_preset, setting_of,
    vocal_preset,
};
use aeon_project::{Effect, EffectKind, VocalScale, can_listen};
use gpui_kit::component::menu::{DropdownMenu, PopupMenuItem};
use gpui_kit::prelude::FluentBuilder;
use gpui_kit::*;

const CARD: f32 = 360.0;
/// A menu with its name above it
const CHOICE: f32 = 54.0;
const SIDECHAIN: f32 = 40.0;
/// Knob ids for each effect
const PLACES: usize = 10;
/// Without an effect there is only a line that says so.
const NOTHING: f32 = 24.0;

fn card_height(effect: &Effect) -> f32 {
    let kind = EffectType::of(effect);
    let rows = if kind.settings().len() > 4 { 2.0 } else { 1.0 };
    let more = match kind {
        EffectType::Vocal => 2.0 * CHOICE,
        EffectType::Compressor => SIDECHAIN,
        _ => 0.0,
    };
    2.0 * EDGE + BAR + GAP + rows * KNOBS + more
}

/// The height of each row of cards
fn rows(effects: &[Effect], columns: usize) -> Vec<f32> {
    let row = |row: &[Effect]| row.iter().map(card_height).fold(0.0, f32::max);
    effects.chunks(columns).map(row).collect()
}

/// The height of the panel in a mixer of this width
pub fn height(effects: &[Effect], width: f32) -> f32 {
    let rows = rows(effects, columns(width, CARD, MAX_EFFECTS));
    let cards = if rows.is_empty() {
        NOTHING
    } else {
        rows.iter().map(|row| row + GAP).sum()
    };
    HEAD + BAR + GAP + cards
}

impl Mixer<'_> {
    pub(super) fn effects(
        &self,
        channel: Channel,
        owner: &Owner,
        cx: &App,
    ) -> impl IntoElement + use<> {
        let (colors, name) = (self.colors, owner.name);
        let full = owner.locked || owner.effects.len() >= MAX_EFFECTS;
        let adds = EffectType::ALL.into_iter().enumerate().map(|(at, kind)| {
            let what = format!("Add {}", kind.name().to_lowercase());
            let tip = format!("{what} to {name}");
            press(("add-effect", at), tip.clone(), tip, None, full, colors)
                .when(!full, |this| {
                    let add = self.step(move |session| {
                        let Some(song) = session.song() else { return };
                        let root = song.project.key.root;
                        let effect = kind.new_effect(session.effect_id(), root);
                        session.turn_effects(channel, |effects| effects.push(effect));
                    });
                    let opened = self.opened.clone();
                    this.on_click(move |event, window, cx| {
                        add(event, window, cx);
                        opened.update(cx, |opened, cx| {
                            opened.reveal = true;
                            cx.notify();
                        });
                    })
                })
                .child(what)
        });
        let adds: Vec<_> = adds.collect();
        let columns = columns(self.width, CARD, MAX_EFFECTS);
        let cards: Vec<_> = owner
            .effects
            .iter()
            .enumerate()
            .map(|(index, effect)| self.effect(channel, owner, index, effect, cx))
            .collect();
        let heights = rows(owner.effects, columns);
        self.panel(
            "effects",
            format!("{name} effects"),
            height(owner.effects, self.width),
        )
        .child(div().h(px(BAR)).flex().gap(px(8.0)).children(adds))
        .map(|this| {
            if cards.is_empty() {
                this.child(words("No effects").text_color(rgb(colors.quiet)))
            } else {
                this.child(grid(cards, columns, Some((CARD, heights))))
            }
        })
    }

    fn effect(
        &self,
        channel: Channel,
        owner: &Owner,
        index: usize,
        effect: &Effect,
        cx: &App,
    ) -> AnyElement {
        let (colors, locked) = (self.colors, owner.locked);
        let kind = EffectType::of(effect);
        let title = format!("{} {}", kind.name(), index + 1);
        let of = format!("{title} of {}", owner.name);
        let (id, last) = (effect.id.clone(), owner.effects.len() - 1);
        let button = |what: &'static str, tip: String, idle: bool, on: Option<u32>| {
            let idle = idle || locked;
            press((what, index), tip.clone(), tip, on, idle, colors)
        };
        // Acts on the effect with its ID, wherever it stands by then
        let act = |change: fn(&mut Vec<Effect>, usize)| {
            let id = id.clone();
            self.step(move |session| {
                session.turn_effects(channel, |effects| {
                    if let Some(at) = effects.iter().position(|effect| effect.id == id) {
                        change(effects, at);
                    }
                });
            })
        };
        let on = effect.bypass.then_some(AMBER);
        let tools = div()
            .h(px(BAR))
            .flex()
            .items_center()
            .gap(px(4.0))
            .child(words(kind.name()).flex_1())
            .child(
                button("bypass", format!("Bypass {of}"), false, on)
                    .when(!locked, |this| {
                        this.on_click(act(|effects, at| effects[at].bypass = !effects[at].bypass))
                    })
                    .child("Bypass"),
            )
            .when(last > 0, |this| {
                let (first, end) = (index == 0, index == last);
                this.child(
                    button("earlier", format!("Move {of} earlier"), first, None)
                        .when(!first && !locked, |this| {
                            this.on_click(act(|effects, at| effects.swap(at, at.max(1) - 1)))
                        })
                        .child(icon("left", rgb(colors.ink))),
                )
                .child(
                    button("later", format!("Move {of} later"), end, None)
                        .when(!end && !locked, |this| {
                            this.on_click(act(|effects, at| {
                                let next = (at + 1).min(effects.len() - 1);
                                effects.swap(at, next);
                            }))
                        })
                        .child(icon("right", rgb(colors.ink))),
                )
            })
            .child(
                button("remove", format!("Remove {of}"), false, None)
                    .when(!locked, |this| {
                        this.on_click(act(|effects, at| {
                            effects.remove(at);
                        }))
                    })
                    .child(icon("remove", rgb(colors.ink))),
            );
        let initial = kind.new_effect(String::new(), 0);
        let knobs = kind.settings().iter().enumerate().map(|(place, setting)| {
            let value = |effect: &Effect| {
                let mut effect = effect.clone();
                setting_of(&mut effect, setting.id).map_or(0.0, |value| *value)
            };
            let id = id.clone();
            self.turner(
                ("setting", index * PLACES + place).into(),
                format!("{of}: {}", setting.knob.label),
                (&setting.knob, value(effect), value(&initial)),
                locked,
                move |session, value| {
                    session.turn_effects(channel, |effects| {
                        let effect = effects.iter_mut().find(|effect| effect.id == id);
                        if let Some(place) = effect.and_then(|x| setting_of(x, setting.id)) {
                            *place = value;
                        }
                    });
                },
            )
        });
        let mut knobs: Vec<_> = knobs.collect();
        let second = if knobs.len() > 4 {
            knobs.split_off(3)
        } else {
            Vec::new()
        };
        let knobs = [knobs, second].into_iter().filter(|row| !row.is_empty());
        let knobs = knobs.map(|row| {
            let row = row.into_iter().map(|knob| knob.flex_1());
            div().h(px(KNOBS)).flex().children(row)
        });
        card(("effect", index), title, colors)
            .flex()
            .flex_col()
            .h(px(card_height(effect)))
            .child(tools)
            .children(self.vocal(channel, owner, index, effect, &of))
            .child(
                div()
                    .mt(px(GAP))
                    .when(effect.bypass, |this| this.opacity(0.5))
                    .children(knobs),
            )
            .children(self.sidechain(channel, owner, index, effect, &of, cx))
            .into_any_element()
    }

    /// The preset of a vocal processor, and the notes that it tunes to
    fn vocal(
        &self,
        channel: Channel,
        owner: &Owner,
        index: usize,
        effect: &Effect,
        of: &str,
    ) -> Option<impl IntoElement + use<>> {
        let EffectKind::Vocal { root, scale, .. } = effect.kind else {
            return None;
        };
        let locked = owner.locked;
        let wide = CARD - 2.0 * (EDGE + 1.0);
        let named = |name: &'static str, menu: AnyElement| {
            div()
                .h(px(CHOICE))
                .text_size(px(12.0))
                .line_height(px(18.0))
                .child(name)
                .child(menu)
        };
        let change = |change: fn(&mut Effect, usize)| {
            let id = effect.id.clone();
            move |session: &mut crate::session::Session, at: usize| {
                session.turn_effects(channel, |effects| {
                    if let Some(effect) = effects.iter_mut().find(|effect| effect.id == id) {
                        change(effect, at);
                    }
                });
            }
        };
        let preset = vocal_preset(effect);
        let mut presets: Vec<SharedString> = VOCAL_PRESETS.map(|(name, _)| name.into()).to_vec();
        if preset.is_none() {
            presets.push("Own settings".into());
        }
        let preset = self.choice(
            ("preset", index),
            format!("Preset of {of}"),
            (presets, preset.unwrap_or(VOCAL_PRESETS.len())),
            wide,
            locked,
            change(|effect, at| {
                if at < VOCAL_PRESETS.len() {
                    set_vocal_preset(effect, at);
                }
            }),
        );
        let at = VOCAL_SCALES.iter().position(|(_, known)| *known == scale);
        let scales = self.choice(
            ("scale", index),
            format!("Scale of {of}"),
            (
                VOCAL_SCALES.map(|(name, _)| name.into()).to_vec(),
                at.unwrap_or(0),
            ),
            (wide - GAP) / 2.0,
            locked,
            change(|effect, at| {
                if let EffectKind::Vocal { scale, .. } = &mut effect.kind {
                    *scale = VOCAL_SCALES[at].1;
                }
            }),
        );
        let key = self.choice(
            ("key", index),
            format!("Key of {of}"),
            (NOTES.map(Into::into).to_vec(), usize::from(root) % 12),
            (wide - GAP) / 2.0,
            // Every key has all notes.
            locked || scale == VocalScale::Chromatic,
            change(|effect, at| {
                if let EffectKind::Vocal { root, .. } = &mut effect.kind {
                    *root = at as u8;
                }
            }),
        );
        Some(
            div().child(named("Preset", preset)).child(
                div()
                    .flex()
                    .gap(px(GAP))
                    .child(named("Scale", scales))
                    .child(named("Key", key)),
            ),
        )
    }

    /// The track or the group that a compressor listens to
    fn sidechain(
        &self,
        channel: Channel,
        owner: &Owner,
        index: usize,
        effect: &Effect,
        of: &str,
        cx: &App,
    ) -> Option<impl IntoElement + use<>> {
        let EffectKind::Compressor {
            sidechain_track_id: current,
            ..
        } = &effect.kind
        else {
            return None;
        };
        let session = self.session.read(cx);
        let source = current.as_deref().and_then(|id| {
            let source = session.owner(session.channel_of(id)?)?;
            Some(source.name.to_owned())
        });
        let source = source.unwrap_or_else(|| "This channel".into());
        let label = format!("Sidechain of {of}");
        let choice = self.menu_button(("sidechain", index), label, source.into(), 250.0);
        let menu = if owner.locked {
            choice.opacity(0.45).into_any_element()
        } else {
            let (entity, listener) = (self.session.clone(), owner.id.to_owned());
            let (id, current) = (effect.id.clone(), current.clone());
            choice
                .dropdown_menu(move |menu, _, cx| {
                    let item = |name: String, source: Option<String>| {
                        let (session, id) = (entity.clone(), id.clone());
                        PopupMenuItem::new(name)
                            .checked(source == current)
                            .on_click(move |_, _, cx| {
                                session.update(cx, |session, cx| {
                                    session.turn_effects(channel, |effects| {
                                        let found = effects.iter_mut().find(|x| x.id == id);
                                        if let Some(Effect {
                                            kind:
                                                EffectKind::Compressor {
                                                    sidechain_track_id, ..
                                                },
                                            ..
                                        }) = found
                                        {
                                            sidechain_track_id.clone_from(&source);
                                        }
                                    });
                                    session.settle();
                                    cx.notify();
                                });
                            })
                    };
                    let menu = menu
                        .scrollable(true)
                        .item(item("This channel".into(), None));
                    let Some(song) = entity.read(cx).song() else {
                        return menu;
                    };
                    sources(&song.project, &listener, current.as_deref())
                        .into_iter()
                        .fold(menu, |menu, (id, name)| menu.item(item(name, Some(id))))
                })
                .into_any_element()
        };
        Some(
            div()
                .h(px(SIDECHAIN))
                .flex()
                .items_center()
                .gap(px(8.0))
                .text_size(px(12.0))
                .child("Sidechain")
                .child(menu),
        )
    }
}

/// What a compressor can listen to, with the names of a menu. It cannot hear itself, alone or
/// through a group, and external gear gives no sound to listen to.
fn sources(
    project: &aeon_project::Project,
    listener: &str,
    current: Option<&str>,
) -> Vec<(String, String)> {
    let heard = |id: &str| current == Some(id) || can_listen(project, listener, id);
    let tracks = project.tracks.iter().filter(|track| {
        let gear = track.preset_id.as_deref() == Some("midi");
        heard(&track.id) && (!gear || current == Some(&track.id))
    });
    let groups = project.groups.iter().filter(|group| heard(&group.id));
    tracks
        .map(|track| (track.id.clone(), track.name.clone()))
        .chain(groups.map(|group| (group.id.clone(), format!("{} (group)", group.name))))
        .collect()
}
