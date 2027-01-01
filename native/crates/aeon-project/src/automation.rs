//! Values of a lane. Points are sorted by tick.

use crate::model::Point;
use std::borrow::Cow;
use std::collections::{BTreeMap, BTreeSet};

/// A pan lane goes from 0 to 1 with the centre at 0.5. The pan of a track goes from -1 to 1.
pub fn lane_of_pan(pan: f64) -> f64 {
    (pan + 1.0) / 2.0
}

/// Rounded, so that a pan that went through a lane comes back as it was
pub fn pan_of_lane(value: f64) -> f64 {
    ((value * 2.0 - 1.0) * 1e6 + 0.5).floor() / 1e6
}

/// Index of the first point after a place
fn next_point(points: &[Point], tick: f64) -> usize {
    points.partition_point(|point| f64::from(point.tick) <= tick)
}

/// Where the line from a point to the next one begins. The jump of a held value takes one tick.
fn leaves(from: Point, to: Point) -> u32 {
    if from.hold {
        from.tick.max(to.tick.saturating_sub(1))
    } else {
        from.tick
    }
}

/// The same lane in straight lines alone: a value that holds gets a second point right before the
/// next one.
pub fn line_points(points: &[Point]) -> Cow<'_, [Point]> {
    if !points.iter().any(|point| point.hold) {
        return Cow::Borrowed(points);
    }
    let mut lines = Vec::with_capacity(points.len() * 2);
    for (index, &point) in points.iter().enumerate() {
        let plain = Point {
            hold: false,
            ..point
        };
        lines.push(plain);
        let end = points
            .get(index + 1)
            .map_or(point.tick, |&next| leaves(point, next));
        if end > point.tick {
            lines.push(Point { tick: end, ..plain });
        }
    }
    Cow::Owned(lines)
}

/// Whether the value of a lane stays at a place until the next point
pub fn holds_at(points: &[Point], tick: f64) -> bool {
    let next = next_point(points, tick);
    next > 0 && points[next - 1].hold
}

/// The value at a place. `fallback` counts before the first point.
pub fn automation_value(points: &[Point], tick: f64, fallback: f64) -> f64 {
    let next = next_point(points, tick);
    if next == 0 {
        return fallback;
    }
    let from = points[next - 1];
    let Some(&to) = points.get(next) else {
        return from.value;
    };
    let start = f64::from(leaves(from, to));
    if tick <= start {
        from.value
    } else {
        from.value + ((to.value - from.value) * (tick - start)) / (f64::from(to.tick) - start)
    }
}

/// The value of a switch, which holds from one point to the next
pub fn stepped_value(points: &[Point], tick: f64, fallback: f64) -> f64 {
    match next_point(points, tick) {
        0 => fallback,
        next => points[next - 1].value,
    }
}

/// Add a point, or replace the one at the same tick.
pub fn put_point(points: &[Point], point: Point) -> Vec<Point> {
    let mut points = points.to_vec();
    match points.binary_search_by_key(&point.tick, |point| point.tick) {
        Ok(at) => points[at] = point,
        Err(at) => points.insert(at, point),
    }
    points
}

/// Move a point. It stays between its neighbours and inside the song.
pub fn move_point(
    points: &[Point],
    index: usize,
    (tick, value): (i64, f64),
    duration: u32,
) -> Vec<Point> {
    let least = index
        .checked_sub(1)
        .map_or(0, |before| i64::from(points[before].tick) + 1);
    let most = points.get(index + 1).map_or(duration, |next| next.tick);
    let mut points = points.to_vec();
    let point = &mut points[index];
    point.tick = tick.min(i64::from(most) - 1).max(least) as u32;
    point.value = value;
    points
}

/// Drop the points that a straight line replaces within a tolerance. The ends stay.
pub fn simplify_lane(points: &[Point], tolerance: f64) -> Vec<Point> {
    let Some(last) = points.len().checked_sub(1) else {
        return Vec::new();
    };
    let mut kept = BTreeSet::from([0, last]);
    let mut spans = vec![(0, last)];
    while let Some((from, to)) = spans.pop() {
        let line = [points[from], points[to]];
        let (mut farthest, mut error) = (None, tolerance);
        for (index, point) in points.iter().enumerate().take(to).skip(from + 1) {
            let on_line = automation_value(&line, f64::from(point.tick), point.value);
            let distance = (point.value - on_line).abs();
            if distance > error {
                (farthest, error) = (Some(index), distance);
            }
        }
        if let Some(at) = farthest {
            kept.insert(at);
            spans.extend([(from, at), (at, to)]);
        }
    }
    kept.into_iter().map(|at| points[at]).collect()
}

/// Largest change that thinning makes to a recording: one step of a knob
const TOLERANCE: f64 = 0.01 + 1e-9;

/// A position in looped playback
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct LoopPlace {
    pub cycle: u64,
    pub tick: u32,
}

/// What recording a lane has to know
#[derive(Clone, Copy, Debug)]
pub struct Take {
    /// The ticks that play
    pub start: u32,
    pub end: u32,
    pub duration: u32,
    /// Value of the control where the lane is empty
    pub base: f64,
    /// Longest gap in ticks to glide over. A longer one was a control held still.
    pub ramp: u32,
}

/// Write one pass of a control between two ticks. The lane keeps its earlier shape on both sides.
fn replace(
    lane: &[Point],
    (from, to): (u32, u32),
    points: &[(u32, f64)],
    take: &Take,
) -> Vec<Point> {
    let mut written = BTreeMap::new();
    let mut previous: Option<(u32, f64)> = None;
    for &(tick, value) in points {
        if let Some((before, held)) = previous
            && i64::from(tick) - i64::from(before) > i64::from(take.ramp)
        {
            written.insert(tick - 1, held);
        }
        written.insert(tick, value);
        previous = Some((tick, value));
    }
    if let Some((_, held)) = previous {
        written.insert(to, held);
    }
    let plain = |(tick, value)| Point {
        tick,
        value,
        hold: false,
    };
    let written: Vec<_> = written.into_iter().map(plain).collect();
    // Points next to the take keep the rest of the lane in shape.
    let joint = |tick: u32| Point {
        tick,
        value: automation_value(lane, f64::from(tick), take.base),
        hold: holds_at(lane, f64::from(tick)),
    };
    let before = from.checked_sub(1).map(joint);
    let after = Some(to + 1).filter(|tick| *tick < take.duration).map(joint);
    let earlier = lane.iter().filter(|point| point.tick + 1 < from);
    let later = lane.iter().filter(|point| point.tick > to + 1);
    let mut next: Vec<_> = earlier.copied().chain(before).collect();
    next.extend(simplify_lane(&written, TOLERANCE));
    next.extend(after.into_iter().chain(later.copied()));
    next
}

/// Replace the part of a lane that a control was held over. A hold can pass the loop boundary, and
/// later passes replace earlier ones.
pub fn record_lane(
    lane: &[Point],
    samples: &[(LoopPlace, f64)],
    end: LoopPlace,
    take: &Take,
) -> Vec<Point> {
    let mut lane = lane.to_vec();
    let Some(&(first, value)) = samples.first() else {
        return lane;
    };
    let last = take.end - 1;
    let mut cycle = first.cycle;
    let mut points = vec![(first.tick, value)];
    let places = samples[1..]
        .iter()
        .map(|&(place, value)| (place, Some(value)));
    for (place, value) in places.chain([(end, None)]) {
        let held = points[points.len() - 1];
        if place.cycle != cycle || place.tick < held.0 {
            lane = replace(&lane, (points[0].0, last.max(held.0)), &points, take);
            points = vec![(take.start, held.1)];
            if place.cycle > cycle + 1 {
                lane = replace(&lane, (take.start, last), &points, take);
            }
            cycle = place.cycle;
        }
        points.extend(value.map(|value| (place.tick, value)));
    }
    replace(&lane, (points[0].0, end.tick), &points, take)
}

/// Write the positions that a switch was turned to. Each lands on the nearest line of the grid
/// before the end of the range, and holds until the next point of the lane. The points between two
/// turns of one gesture are replaced.
pub fn record_steps(
    lane: &[Point],
    samples: &[(LoopPlace, f64)],
    grid: u32,
    end: u32,
) -> Vec<Point> {
    let mut lane = lane.to_vec();
    let mut previous: Option<LoopPlace> = None;
    for &(LoopPlace { cycle, tick }, value) in samples {
        let near = (tick + grid / 2) / grid * grid;
        let tick = if near < end { near } else { tick / grid * grid };
        if let Some(before) = previous.filter(|before| before.cycle == cycle) {
            lane.retain(|point| point.tick <= before.tick || point.tick >= tick);
        }
        let point = Point {
            tick,
            value,
            hold: false,
        };
        lane = put_point(&lane, point);
        previous = Some(LoopPlace { cycle, tick });
    }
    lane
}
