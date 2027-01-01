//! Lanes of a song, read along the clock

use crate::block::BLOCK;
use aeon_project::{Point, line_points};
use std::f64::consts::FRAC_PI_4;

/// How the ticks of the played range lie on the clock of the player
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Timing {
    /// The second at which the first tick of the range plays in its first pass
    pub anchor: f64,
    pub start: u32,
    pub end: u32,
    pub seconds_per_tick: f64,
    /// The pass that ends the song. A loop has none.
    pub last_cycle: u64,
}

pub const ENDLESS: u64 = u64::MAX;

impl Timing {
    pub fn length(&self) -> f64 {
        f64::from(self.end - self.start) * self.seconds_per_tick
    }

    /// The pass that plays at a time
    pub fn cycle(&self, time: f64) -> u64 {
        ((time - self.anchor) / self.length()).floor().max(0.0) as u64
    }

    /// Whether the last pass is over
    pub fn over(&self, time: f64) -> bool {
        self.last_cycle != ENDLESS
            && time >= self.anchor + (self.last_cycle + 1) as f64 * self.length()
    }

    /// When a tick plays in a pass
    pub fn when(&self, cycle: u64, tick: u32) -> f64 {
        self.anchor
            + cycle as f64 * self.length()
            + f64::from(tick - self.start) * self.seconds_per_tick
    }

    /// The place in the range at a time. Before the start it is the start, and behind the last
    /// pass the end.
    pub fn tick(&self, time: f64) -> f64 {
        let last = f64::from(self.end) - 1e-6;
        if self.over(time) {
            return last;
        }
        let elapsed = (time - self.anchor).max(0.0);
        let length = self.length();
        let elapsed = elapsed - (elapsed / length).floor() * length;
        (f64::from(self.start) + elapsed / self.seconds_per_tick).min(last)
    }

    /// The same for what hears the song later
    pub fn later(&self, seconds: f64) -> Self {
        Self {
            anchor: self.anchor + seconds,
            ..*self
        }
    }
}

/// A lane in straight lines. A value is read between two points.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Lane(Vec<(f64, f64)>);

impl Lane {
    pub fn new(points: &[Point]) -> Self {
        Self(
            line_points(points)
                .iter()
                .map(|point| (f64::from(point.tick), point.value))
                .collect(),
        )
    }

    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    /// The same lane with other values at its points
    pub fn scaled(&self, scale: impl Fn(f64) -> f64) -> Self {
        Self(self.0.iter().map(|&(tick, x)| (tick, scale(x))).collect())
    }

    /// The value at a place of a note that plays between two ticks. The lane is a straight line in
    /// the scaled values there, as a parameter of the browser that is written for the note.
    pub fn in_note(
        &self,
        tick: f64,
        note: (f64, f64),
        before: f64,
        scale: impl Fn(f64) -> f64,
    ) -> f64 {
        let next = self.next(tick);
        if next == 0 || next == self.0.len() {
            return scale(self.between(next, tick, before));
        }
        let from = self.0[next - 1].0.max(note.0);
        let to = self.0[next].0.min(note.1);
        let start = scale(self.between(next, from, before));
        if tick >= to || to <= from {
            return scale(self.between(next, to, before));
        }
        let end = scale(self.between(next, to, before));
        start + (end - start) * (tick - from) / (to - from)
    }

    /// Whether the lane is above zero at a point
    pub fn rises(&self) -> bool {
        self.0.iter().any(|(_, value)| *value > 0.0)
    }

    fn next(&self, tick: f64) -> usize {
        self.0.partition_point(|(at, _)| *at <= tick)
    }

    /// The value at a tick. `before` counts up to the first point.
    pub fn at(&self, tick: f64, before: f64) -> f64 {
        self.between(self.next(tick), tick, before)
    }

    #[inline]
    fn between(&self, next: usize, tick: f64, before: f64) -> f64 {
        let Some(&(from, start)) = next.checked_sub(1).and_then(|last| self.0.get(last)) else {
            return before;
        };
        match self.0.get(next) {
            Some(&(to, end)) => start + (end - start) * (tick - from) / (to - from),
            None => start,
        }
    }

    /// Whether the value is zero from a tick to the next point, as a low cut needs it to be open
    pub fn rests_at_zero(&self, tick: f64, before: f64) -> bool {
        let next = self.next(tick);
        if next == 0 {
            return before == 0.0;
        }
        self.0[next - 1].1 == 0.0 && self.0.get(next).is_none_or(|(_, value)| *value == 0.0)
    }

    /// The value for every frame of a block. An empty lane gives `before`.
    pub fn read(&self, timing: &Timing, time: f64, rate: f64, before: f64) -> [f64; BLOCK] {
        if self.0.is_empty() {
            return [before; BLOCK];
        }
        let mut next = usize::MAX;
        let mut last = f64::INFINITY;
        std::array::from_fn(|frame| {
            let tick = timing.tick(time + frame as f64 / rate);
            if tick < last {
                next = self.next(tick);
            }
            while self.0.get(next).is_some_and(|(at, _)| *at <= tick) {
                next += 1;
            }
            last = tick;
            self.between(next, tick, before)
        })
    }
}

/// How much louder a pan plays a mono sound once it has become stereo
pub fn mono_trim(pan: f64) -> f64 {
    1.0 / (2.0 * aeon_dsp::math::cos(FRAC_PI_4 * (1.0 - pan.abs())))
}

/// From a value of a pan lane to a pan
pub fn pan_of_lane(value: f64) -> f64 {
    aeon_dsp::math::js_round((value * 2.0 - 1.0) * 1e6) / 1e6
}

/// Steps of a pan lane between which the correction of a mono channel is a straight line
const PAN_STEPS: f64 = 16.0;

/// The correction of a mono channel along a pan lane, with a point at every step that it crosses
pub fn trim_lane(pan: &Lane) -> Lane {
    let mut points = Vec::new();
    for (index, &(tick, value)) in pan.0.iter().enumerate() {
        points.push((tick, value));
        let Some(&(end, next)) = pan.0.get(index + 1).filter(|(_, next)| *next != value) else {
            continue;
        };
        let way = (next - value).signum();
        let mut step = if way > 0.0 {
            (value * PAN_STEPS).floor() + 1.0
        } else {
            (value * PAN_STEPS).ceil() - 1.0
        };
        while (next - step / PAN_STEPS) * way > 0.0 {
            let at = step / PAN_STEPS;
            points.push((tick + (end - tick) * (at - value) / (next - value), at));
            step += way;
        }
    }
    Lane(points).scaled(|value| mono_trim(pan_of_lane(value)))
}
