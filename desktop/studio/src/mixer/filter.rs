//! The filter of a channel: on or off, low-pass or high-pass, and its two knobs

use super::Mixer;
use super::opened::FILTER;
use super::panel::{GAP, HINT, RETURN, hint};
use crate::controls::settled_press;
use crate::session::{Channel, Follows, Owner, Session};
use aeon_play::channel_panel::{CUTOFF, RESONANCE, open_cutoff};
use aeon_project::{Filter, FilterMode};
use gpui_kit::prelude::FluentBuilder;
use gpui_kit::*;

/// Change the mode. An open filter stays open instead of silencing the channel.
fn switch_mode(filter: &mut Filter) {
    let open = filter.cutoff == open_cutoff(filter.mode);
    filter.mode = match filter.mode {
        FilterMode::LowPass => FilterMode::HighPass,
        FilterMode::HighPass => FilterMode::LowPass,
    };
    if open {
        filter.cutoff = open_cutoff(filter.mode);
    }
}

/// What the lanes of a filter need below its knobs: a button for each that took over, and a hint
pub fn filter_lanes_height(session: &Session, channel: Channel, lanes: &[&str]) -> f32 {
    let any = |lane: &&&str| session.follows(channel, lane) != Follows::Nothing;
    if !lanes.iter().any(|lane| any(&lane)) {
        return 0.0;
    }
    HINT + taken_over(session, channel, lanes) as f32 * (RETURN + GAP)
}

/// How many lanes have points and a control that took over
pub fn taken_over(session: &Session, channel: Channel, lanes: &[&str]) -> usize {
    let taken = |lane: &&&str| {
        let owner = session.lane_owner(channel);
        session.is_bypassed(channel, lane)
            && owner.is_some_and(|owner| !owner.points(lane).is_empty())
    };
    lanes.iter().filter(taken).count()
}

impl Mixer<'_> {
    /// The line that opens the filter, and the filter below it
    pub(super) fn filter(
        &self,
        channel: Channel,
        key: usize,
        owner: &Owner,
        cx: &App,
    ) -> impl IntoElement + use<> {
        let colors = self.colors;
        let open = self.opened.read(cx).filter(owner.id);
        let (opened, id) = (self.opened.clone(), owner.id.to_owned());
        let head = settled_press(("filter", key), format!("Filter of {}", owner.name), colors)
            .aria_expanded(open)
            .h(px(30.0))
            .px(px(10.0))
            .bg(rgb(colors.ruler))
            .text_size(px(13.0))
            .on_click(move |_, _, cx| {
                opened.update(cx, |opened, cx| {
                    opened.toggle_filter(&id);
                    cx.notify();
                });
            })
            .child(div().flex_1().child("Filter"))
            .child(
                div()
                    .text_color(rgb(colors.quiet))
                    .child(if open { "−" } else { "+" }),
            );
        div()
            .border_1()
            .border_color(rgb(colors.control))
            .child(head)
            .when(open, |this| {
                this.child(self.filter_body(channel, key, owner, cx))
            })
    }

    fn filter_body(
        &self,
        channel: Channel,
        key: usize,
        owner: &Owner,
        cx: &App,
    ) -> impl IntoElement + use<> {
        let colors = self.colors;
        let (filter, locked) = (owner.heard_filter(), owner.locked);
        let (high, name) = (filter.mode == FilterMode::HighPass, owner.name);
        let press = |change: fn(&mut Filter)| {
            self.step(move |session| session.turn_filter(channel, change))
        };
        let toggled = |on: bool| {
            if on {
                accesskit::Toggled::True
            } else {
                accesskit::Toggled::False
            }
        };
        let check = settled_press(
            ("filter-on", key),
            format!("Filter of {name} enabled"),
            colors,
        )
        .role(Role::CheckBox)
        .aria_toggled(toggled(filter.enabled))
        .h(px(20.0))
        .gap(px(8.0))
        .text_size(px(12.0))
        .when(!locked, |this| {
            this.on_click(press(|filter| filter.enabled = !filter.enabled))
        })
        .child(
            div()
                .size(px(16.0))
                .flex()
                .items_center()
                .justify_center()
                .border_1()
                .border_color(rgb(colors.control))
                .bg(rgb(colors.surface))
                .when(filter.enabled, |this| {
                    this.child(div().size(px(10.0)).bg(rgb(colors.focus)))
                }),
        )
        .child("Filter enabled");
        // The cap stands beside the mode that it is switched to.
        let cap = div()
            .mt(px(if high { 21.0 } else { 2.0 }))
            .mx(px(2.0))
            .h(px(19.0))
            .bg(rgb(0xd6d6cf))
            .pt(px(8.0))
            .child(div().h(px(3.0)).bg(rgb(0x171717)));
        let word = |word: &'static str, on: bool| {
            div()
                .line_height(px(21.0))
                .font_weight(if on {
                    FontWeight::BOLD
                } else {
                    FontWeight::NORMAL
                })
                .when(!on, |this| this.text_color(rgb(colors.quiet)))
                .child(word)
        };
        let mode = settled_press(("high-pass", key), format!("High-pass of {name}"), colors)
            .role(Role::Switch)
            .aria_toggled(toggled(high))
            .h(px(52.0))
            .justify_center()
            .gap(px(10.0))
            .text_size(px(12.0))
            .when(!locked, |this| this.on_click(press(switch_mode)))
            .child(
                div()
                    .w(px(24.0))
                    .h(px(42.0))
                    .border_1()
                    .border_color(rgb(colors.control))
                    .bg(rgb(0x000000))
                    .child(cap),
            )
            .child(div().child(word("LPF", !high)).child(word("HPF", high)));
        let lanes = owner.filter_lanes;
        let knobs = [
            ("cutoff", &CUTOFF, lanes.cutoff, open_cutoff(filter.mode)),
            ("resonance", &RESONANCE, lanes.resonance, 0.0),
        ];
        let knobs = knobs.map(|(id, knob, lane, initial)| {
            self.lane_turner(
                (id, key).into(),
                format!("{name} filter {}", knob.label.to_lowercase()),
                (knob, initial),
                locked,
                (channel, lane),
                cx,
            )
        });
        let lanes = [lanes.cutoff, lanes.resonance];
        let more = filter_lanes_height(self.session.read(cx), channel, &lanes);
        div()
            .id(("filter-body", key))
            .role(Role::Group)
            .aria_label(format!("Channel filter of {name}"))
            .h(px(FILTER + more))
            .p(px(8.0))
            .flex()
            .flex_col()
            .gap(px(6.0))
            .border_t_1()
            .border_color(rgb(colors.line))
            .child(check.when(locked, |this| this.opacity(0.45)))
            .child(mode.when(locked, |this| this.opacity(0.45)))
            .child(
                // Side by side on the narrowest channel too
                div()
                    .mx(px(-7.0))
                    .flex()
                    .children(knobs.map(|knob| knob.flex_1().text_size(px(11.0)))),
            )
            .children(self.returns(key, channel, &lanes, cx))
            .when(more > 0.0, |this| this.child(hint(colors)))
    }
}

#[cfg(test)]
mod tests {
    use super::{Filter, FilterMode, switch_mode};

    #[test]
    fn an_open_filter_stays_open_in_the_other_mode() {
        let mut filter = Filter::OPEN;
        switch_mode(&mut filter);
        assert_eq!((filter.mode, filter.cutoff), (FilterMode::HighPass, 0.0));
        filter.cutoff = 0.4;
        switch_mode(&mut filter);
        assert_eq!((filter.mode, filter.cutoff), (FilterMode::LowPass, 0.4));
    }
}
