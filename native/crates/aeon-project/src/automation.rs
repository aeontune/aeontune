//! Values of a lane. Points are sorted by tick.

use crate::model::Point;
use std::borrow::Cow;

/// A pan lane goes from 0 to 1 with the centre at 0.5. The pan of a track goes from -1 to 1.
pub fn lane_of_pan(pan: f64) -> f64 {
    (pan + 1.0) / 2.0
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
