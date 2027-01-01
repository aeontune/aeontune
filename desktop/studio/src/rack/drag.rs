//! Where a module lands that is dragged, as in `client/rack/reorder.ts`

use super::layout::Place;
use gpui_kit::{Pixels, Point};

/// The modules that stand side by side, with the lower end of their row
fn rows(places: &[Place]) -> Vec<(Pixels, Vec<usize>)> {
    let mut rows: Vec<(Pixels, Vec<usize>)> = Vec::new();
    for (index, place) in places.iter().enumerate() {
        match rows.last_mut() {
            // Modules of one row start at the same height, also when one of them is folded.
            Some((bottom, row)) if places[row[0]].top() == place.top() => {
                *bottom = (*bottom).max(place.bottom());
                row.push(index);
            }
            _ => rows.push((place.bottom(), vec![index])),
        }
    }
    rows
}

/// The place that a dragged module takes when it is dropped at a point. The pointer picks the row
/// that it has not passed, and in a row the first module whose middle it has not passed. A module
/// that is alone in its row is passed at half its height. Counted in the order without the dragged
/// module, which is the place that `Change::MoveTrack` expects.
pub fn drop_place(places: &[Place], dragged: usize, at: Point<Pixels>) -> usize {
    let rows = rows(places);
    let Some((_, row)) = rows
        .iter()
        .find(|(bottom, _)| at.y < *bottom)
        .or(rows.last())
    else {
        return 0;
    };
    let passed = |index: usize| {
        let middle = places[index].center();
        if row.len() > 1 {
            at.x >= middle.x
        } else {
            at.y >= middle.y
        }
    };
    let before = row.iter().copied().find(|index| !passed(*index));
    let place = before.unwrap_or(row[row.len() - 1] + 1);
    place - usize::from(dragged < place)
}
