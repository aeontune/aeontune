//! The dialog of Save WAV, as `client/wav-dialog.tsx` has it. The system asks for the place first.

use crate::colors::Colors;
use crate::controls::{Plate, button};
use crate::save::{Failure, place, save, shown, suggested};
use aeon_play::export::Kind;
use aeon_play::loudness::Loudness;
use aeon_play::plans::{Counts, StemMode, counts};
use aeon_project::{Arrangement, Project, compile};
use gpui_kit::base::FocusTrapElement;
use gpui_kit::prelude::FluentBuilder;
use gpui_kit::*;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::time::Duration;

/// How often the share that is done is shown
const SHOW: Duration = Duration::from_millis(100);
/// The share is kept as a whole number of these.
const SHARES: f64 = 1000.0;

struct Way {
    mode: StemMode,
    label: &'static str,
    hint: &'static str,
    /// Shown in a project with groups
    groups: &'static str,
    pick: fn(&mut SaveDialog),
}

const WAYS: [Way; 3] = [
    Way {
        mode: StemMode::Mixed,
        label: "As in the mix",
        hint: "With the filter, the effects, the fader and the pan of the track.",
        groups: "The file of a group is its tracks through its channel, as the mix has it.",
        pick: |dialog| dialog.mode = StemMode::Mixed,
    },
    Way {
        mode: StemMode::Dry,
        label: "Without effects",
        hint: "Without the effects of the track. Its filter, automation, fader and pan stay.",
        groups: "The file of a group has neither its own effects nor those of its tracks.",
        pick: |dialog| dialog.mode = StemMode::Dry,
    },
    Way {
        mode: StemMode::Raw,
        label: "Raw",
        hint: "The instrument alone, without automation, filter, effects, fader and pan.",
        groups: "Groups get no files.",
        pick: |dialog| dialog.mode = StemMode::Raw,
    },
];

/// What the render and the dialog tell each other
#[derive(Default)]
struct Shared {
    share: AtomicU32,
    stop: AtomicBool,
}

/// A save that runs. It ends when this is dropped.
struct Job {
    shared: Arc<Shared>,
    _wait: Task<()>,
}

impl Drop for Job {
    fn drop(&mut self) {
        self.shared.stop.store(true, Ordering::Relaxed);
    }
}

pub struct SaveDialog {
    pub colors: &'static Colors,
    project: Arc<Project>,
    arrangement: Arc<Arrangement>,
    counts: Counts,
    tracks: bool,
    mode: StemMode,
    /// While the system asks for a place
    asking: Option<Task<()>>,
    job: Option<Job>,
    saved: Option<(PathBuf, Option<Loudness>)>,
    error: Option<String>,
    focus: FocusHandle,
}

impl EventEmitter<DismissEvent> for SaveDialog {}

/// `-14.2 LUFS`, as `formatLevel` of the web version writes it
fn level(value: f64, unit: &str, digits: usize) -> String {
    if !value.is_finite() {
        return "–".into();
    }
    let text = format!("{value:.digits$}");
    let zero = text.trim_start_matches(['-', '0', '.']).is_empty();
    let sign = if value < 0.0 && !zero { "−" } else { "" };
    format!("{sign}{} {unit}", text.trim_start_matches('-'))
}

fn many(count: usize, one: &str, more: &str) -> String {
    format!("{count} {}", if count == 1 { one } else { more })
}

/// What is in the files and what is not
fn note(all: usize, counts: Counts, kind: Kind) -> String {
    let Counts {
        tracks,
        groups,
        silent,
    } = counts;
    let mut text = if tracks == all {
        format!("All {all} tracks are saved.")
    } else {
        format!("{tracks} of {all} tracks are saved.")
    };
    if tracks + silent < all {
        text +=
            " Muted tracks, tracks outside the solo, empty tracks and MIDI tracks are left out.";
    }
    if groups > 0 && matches!(kind, Kind::Tracks(StemMode::Mixed | StemMode::Dry)) {
        text += &format!(
            " {} saved as well. For the mix, use the files of the groups and of the tracks outside them.",
            many(groups, "group is", "groups are")
        );
    }
    if silent > 0 {
        let missing = many(silent, "track needs", "tracks need");
        text += &format!(" {missing} an instrument that this version does not have yet.");
    }
    text
}

impl SaveDialog {
    pub fn new(
        project: Arc<Project>,
        colors: &'static Colors,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        let arrangement = compile(&project);
        let focus = cx.focus_handle();
        focus.focus(window, cx);
        Self {
            colors,
            counts: counts(&project, &arrangement),
            project,
            arrangement: Arc::new(arrangement),
            tracks: false,
            mode: StemMode::Mixed,
            asking: None,
            job: None,
            saved: None,
            error: None,
            focus,
        }
    }

    fn kind(&self) -> Kind {
        if self.tracks {
            Kind::Tracks(self.mode)
        } else {
            Kind::Mix
        }
    }

    pub fn busy(&self) -> bool {
        self.job.is_some()
    }

    fn can_save(&self) -> bool {
        !self.busy() && self.asking.is_none() && self.counts.tracks > 0
    }

    /// Ask for the place, and then save.
    fn ask(&mut self, cx: &mut Context<Self>) {
        if !self.can_save() {
            return;
        }
        (self.error, self.saved) = (None, None);
        let kind = self.kind();
        let home = std::env::home_dir().unwrap_or_default();
        let music = Some(home.join("Music")).filter(|path| path.is_dir());
        let name = suggested(&self.project.title, kind);
        let answer = cx.prompt_for_new_path(&music.unwrap_or(home), Some(&name));
        self.asking = Some(cx.spawn(async move |this, cx| {
            let answer = answer.await;
            let _ = this.update(cx, |this, cx| {
                this.asking = None;
                match answer {
                    Ok(Ok(Some(path))) => match place(path, kind) {
                        Ok(path) => this.start(kind, path, cx),
                        Err(why) => this.error = Some(why),
                    },
                    Ok(Err(error)) => this.error = Some(error.to_string()),
                    // The user has changed their mind.
                    Ok(Ok(None)) | Err(_) => {}
                }
                cx.notify();
            });
        }));
        cx.notify();
    }

    fn start(&mut self, kind: Kind, path: PathBuf, cx: &mut Context<Self>) {
        let shared = Arc::new(Shared::default());
        let (project, arrangement) = (self.project.clone(), self.arrangement.clone());
        let (told, target) = (shared.clone(), path.clone());
        let work = cx.background_executor().spawn(async move {
            save(&project, &arrangement, kind, &target, |share| {
                let share = (share * SHARES) as u32;
                told.share.store(share, Ordering::Relaxed);
                !told.stop.load(Ordering::Relaxed)
            })
        });
        let wait = cx.spawn(async move |this, cx| {
            let result = work.await;
            let _ = this.update(cx, |this, cx| {
                this.job = None;
                match result {
                    Ok(loudness) => this.saved = Some((path, loudness)),
                    Err(Failure::Cancelled) => {}
                    Err(Failure::Because(why)) => this.error = Some(why),
                }
                cx.notify();
            });
        });
        self.job = Some(Job {
            shared,
            _wait: wait,
        });
        cx.spawn(async move |this, cx| {
            while let Ok(true) = this.update(cx, |this, cx| {
                cx.notify();
                this.busy()
            }) {
                cx.background_executor().timer(SHOW).await;
            }
        })
        .detach();
    }

    /// Cancel and Escape end a save that runs, and close the dialog only when none does.
    fn leave(&mut self, cx: &mut Context<Self>) {
        if self.job.take().is_none() {
            cx.emit(DismissEvent);
        }
        cx.notify();
    }

    fn key(&mut self, event: &KeyDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        match event.keystroke.key.as_str() {
            "escape" => self.leave(cx),
            // Where a button has the keyboard, Enter presses that one.
            "enter" if self.focus.is_focused(window) => self.ask(cx),
            _ => return,
        }
        cx.stop_propagation();
    }

    fn choice(
        &self,
        id: &'static str,
        (label, hint): (&'static str, String),
        chosen: bool,
        pick: fn(&mut Self),
        cx: &mut Context<Self>,
    ) -> impl IntoElement + use<> {
        let colors = self.colors;
        let (focus, busy) = (rgb(colors.focus), self.busy());
        div()
            .id(id)
            .role(Role::RadioButton)
            .aria_label(label)
            .aria_description(hint.clone())
            .aria_toggled(if chosen {
                accesskit::Toggled::True
            } else {
                accesskit::Toggled::False
            })
            .test_support()
            .flex()
            .gap(px(8.0))
            .p(px(4.0))
            .border_2()
            .border_color(transparent_black())
            .when(busy, |this| this.opacity(0.5))
            .when(!busy, |this| {
                this.tab_index(0)
                    .cursor_pointer()
                    .focus_visible(move |style| style.border_color(focus))
                    .on_mouse_down(MouseButton::Left, |_, window, _| window.prevent_default())
                    .on_click(cx.listener(move |this, _, _, cx| {
                        pick(this);
                        // The result above is that of another choice.
                        (this.saved, this.error) = (None, None);
                        cx.notify();
                    }))
            })
            .child(
                div()
                    .flex_none()
                    .mt(px(3.0))
                    .size(px(14.0))
                    .rounded_full()
                    .border_1()
                    .border_color(rgb(if chosen { colors.focus } else { colors.control }))
                    .flex()
                    .items_center()
                    .justify_center()
                    .when(chosen, |this| {
                        this.child(div().size(px(8.0)).rounded_full().bg(focus))
                    }),
            )
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .child(
                        div()
                            .font_weight(FontWeight::BOLD)
                            .text_size(px(14.0))
                            .child(label),
                    )
                    .child(self.small(hint)),
            )
    }

    fn small(&self, text: impl Into<SharedString>) -> Div {
        div()
            .text_size(px(13.0))
            .line_height(px(18.0))
            .text_color(rgb(self.colors.quiet))
            .child(text.into())
    }

    fn group(&self, name: &'static str) -> impl Plate + use<> {
        div()
            .id(name)
            .role(Role::RadioGroup)
            .aria_label(name)
            .flex()
            .flex_col()
            .gap(px(4.0))
            .child(
                div()
                    .text_size(px(14.0))
                    .font_weight(FontWeight::MEDIUM)
                    .child(name),
            )
    }

    fn progress(&self, share: f64) -> impl IntoElement + use<> {
        let colors = self.colors;
        let text = match (share >= 1.0, self.tracks) {
            (false, _) => format!("Rendering… {}%", (share * 100.0).round()),
            (true, false) => "Measuring the loudness…".into(),
            (true, true) => "Writing the files…".into(),
        };
        div()
            .id("progress")
            .role(Role::ProgressIndicator)
            .aria_label(text.clone())
            .aria_numeric_value((share * 100.0).round())
            .aria_min_numeric_value(0.0)
            .aria_max_numeric_value(100.0)
            .test_support()
            .child(self.small(text))
            .child(
                div()
                    .mt(px(4.0))
                    .h(px(8.0))
                    .border_1()
                    .border_color(rgb(colors.control))
                    .bg(rgb(colors.inset))
                    .child(
                        div()
                            .h_full()
                            .w(relative(share as f32))
                            .bg(rgb(colors.focus)),
                    ),
            )
    }

    fn result(
        &self,
        path: &std::path::Path,
        loudness: Option<Loudness>,
    ) -> impl IntoElement + use<> {
        let colors = self.colors;
        let text = format!("Saved {}.", shown(path));
        let value = |name: &'static str, value: String| {
            div().child(self.small(name)).child(
                div()
                    .text_size(px(14.0))
                    .font_weight(FontWeight::BOLD)
                    .child(value),
            )
        };
        let place = path.to_path_buf();
        div()
            .id("saved")
            .role(Role::Status)
            .aria_label(text.clone())
            .test_support()
            .flex()
            .flex_col()
            .gap(px(8.0))
            .p(px(12.0))
            .border_1()
            .border_color(rgb(colors.line))
            .bg(rgb(colors.inset))
            .text_size(px(14.0))
            .child(text)
            .children(loudness.map(|loudness| {
                let integrated = level(loudness.integrated, "LUFS", 1);
                let peak = level(loudness.true_peak, "dBTP", 2);
                div()
                    .flex()
                    .gap(px(24.0))
                    .child(value("Loudness", integrated))
                    .child(value("True peak", peak))
            }))
            .child(
                div().flex().child(
                    button("show", "Show the file in its folder", colors)
                        .text_size(px(13.0))
                        .on_click(move |_, _, cx| cx.reveal_path(&place))
                        .child("Show file"),
                ),
            )
    }
}

impl Render for SaveDialog {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let colors = self.colors;
        let grouped = !self.project.groups.is_empty();
        let busy = self.busy();
        let files = if grouped {
            "one file for each track without its group, and one for each group after them"
        } else {
            "one file for each track"
        };
        let kinds = self
            .group("What to save")
            .child(self.choice(
                "mix",
                (
                    "Stereo mix",
                    "One file with the whole song as it plays. 24-bit, 48 kHz.".into(),
                ),
                !self.tracks,
                |this| this.tracks = false,
                cx,
            ))
            .child(self.choice(
                "tracks",
                (
                    "Multitrack",
                    format!(
                        "A ZIP archive with {files}, all of the same length. 32-bit float, 48 kHz."
                    ),
                ),
                self.tracks,
                |this| this.tracks = true,
                cx,
            ));
        let name = if grouped {
            "Each track and group"
        } else {
            "Each track"
        };
        let ways = self.tracks.then(|| {
            WAYS.iter().fold(self.group(name), |group, way| {
                let hint = if grouped {
                    format!("{} {}", way.hint, way.groups)
                } else {
                    way.hint.into()
                };
                group.child(self.choice(
                    way.label,
                    (way.label, hint),
                    self.mode == way.mode,
                    way.pick,
                    cx,
                ))
            })
        });
        let share = self.job.as_ref().map(|job| {
            let share = job.shared.share.load(Ordering::Relaxed);
            f64::from(share) / SHARES
        });
        let ready = self.can_save();
        let press = |id: &'static str, name: &'static str| {
            button(id, name, colors)
                .px(px(14.0))
                .text_size(px(14.0))
                .child(name)
        };
        let actions = div()
            .flex()
            .justify_end()
            .gap(px(8.0))
            .child(
                press("save", "Save")
                    .when(!ready, |this| this.opacity(0.45))
                    .on_click(cx.listener(|this, _, _, cx| this.ask(cx))),
            )
            .child(
                press("leave", if busy { "Cancel" } else { "Close" })
                    .on_click(cx.listener(|this, _, _, cx| this.leave(cx))),
            );
        div()
            .id("veil")
            .absolute()
            .inset_0()
            .occlude()
            .flex()
            .items_center()
            .justify_center()
            .bg(rgba(0x1517_2173))
            .child(
                div()
                    .id("save-wav-dialog")
                    .role(Role::Dialog)
                    .aria_label("Save WAV")
                    .track_focus(&self.focus)
                    .on_key_down(cx.listener(Self::key))
                    .w(px(480.0))
                    .max_h(relative(0.97))
                    .overflow_y_scroll()
                    .border_2()
                    .border_color(rgb(colors.control))
                    .bg(rgb(colors.surface))
                    .p(px(16.0))
                    .flex()
                    .flex_col()
                    .gap(px(14.0))
                    .child(
                        div()
                            .font_family("Space Grotesk")
                            .font_weight(FontWeight::BOLD)
                            .text_size(px(18.0))
                            .child("Save WAV"),
                    )
                    .child(kinds)
                    .children(ways)
                    .child(self.small(note(self.project.tracks.len(), self.counts, self.kind())))
                    .children(share.map(|share| self.progress(share)))
                    .children(
                        self.saved
                            .as_ref()
                            .map(|(path, loudness)| self.result(path, *loudness)),
                    )
                    .children(self.error.clone().map(|error| {
                        div()
                            .id("error")
                            .role(Role::Alert)
                            .aria_label(error.clone())
                            .test_support()
                            .text_size(px(13.0))
                            .text_color(rgb(colors.alert))
                            .child(error)
                    }))
                    .child(actions)
                    .focus_trap("save-wav", &self.focus),
            )
    }
}

#[cfg(test)]
mod tests {
    // Not everything, because the `test` of GPUI would take the place of the one of Rust.
    use super::{Counts, Kind, StemMode, level, note};

    #[test]
    fn levels_read_as_in_the_web_version() {
        assert_eq!(level(-14.25, "LUFS", 1), "−14.2 LUFS");
        assert_eq!(level(-0.04, "LUFS", 1), "0.0 LUFS");
        assert_eq!(level(1.5, "dBTP", 2), "1.50 dBTP");
        assert_eq!(level(f64::NEG_INFINITY, "LUFS", 1), "–");
    }

    #[test]
    fn the_note_tells_what_is_left_out() {
        let counts = Counts {
            tracks: 4,
            groups: 1,
            silent: 0,
        };
        assert_eq!(note(4, counts, Kind::Mix), "All 4 tracks are saved.");
        let text = note(6, counts, Kind::Tracks(StemMode::Dry));
        assert!(text.starts_with("4 of 6 tracks are saved. Muted"));
        assert!(text.contains("1 group is saved as well."));
        assert!(!note(6, counts, Kind::Tracks(StemMode::Raw)).contains("group is"));
        let counts = Counts {
            silent: 1,
            ..counts
        };
        assert_eq!(
            note(5, counts, Kind::Mix),
            "4 of 5 tracks are saved. 1 track needs an instrument that this version does not have yet."
        );
    }
}
