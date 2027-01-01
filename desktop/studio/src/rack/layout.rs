//! Where everything of the rack stands. Modules stand in rows that wrap, and a module that is
//! wider than the rack takes a row of its own, in which its sections wrap. The sizes are those of
//! `client/style.css`.

use super::is_hiisi;
use aeon_play::instruments::Kind;
use aeon_play::panel::{Section, cells};
use gpui_kit::{Bounds, Pixels, point, px, size};

pub const GAP: f32 = 6.0;
pub const EDGE: f32 = 2.0;
/// The height of a button, and of the title strip
pub const CONTROL: f32 = 32.0;
pub const HEADER: f32 = CONTROL + 1.0;
/// The strip of the instrument and its program
pub const STRIP: f32 = CONTROL + 2.0 * GAP + 1.0;
/// The model plate at the end of a panel
pub const PLATE: f32 = 26.0;
/// The name of a section with the line below it
pub const LABEL: f32 = 19.0;
/// The height of a module with a panel
pub const ROW: f32 = 328.0;
const CELL: f32 = 58.0;
const NARROW_CELL: f32 = 34.0;
/// Around the controls of a section
const INSET: f32 = 6.0;
/// Between two rows of controls
const BETWEEN: f32 = 8.0;
const KNOB: f32 = 78.0;
const DRAWBAR: f32 = 112.0;
/// A label that takes a second line
const LINE: f32 = 13.0;
pub const NAME: f32 = 11.0;
const NARROWEST: f32 = 200.0;
const WITH_PROGRAMS: f32 = 430.0;
/// A note in words that fills the space of a section
pub const NOTE: f32 = 190.0;
const NOTE_HEIGHT: f32 = 64.0;
pub const PROGRAM: f32 = 144.0;
const PROGRAMS_GAP: f32 = 4.0;

pub type Place = Bounds<Pixels>;

fn place(x: f32, y: f32, width: f32, height: f32) -> Place {
    Bounds::new(point(px(x), px(y)), size(px(width), px(height)))
}

/// A control of a section, by its place in the list of the instrument
#[derive(Clone, Debug, PartialEq)]
pub struct Cell {
    pub control: usize,
    /// From the corner of the section
    pub place: Place,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Box {
    /// A note has no name and no controls.
    pub name: &'static str,
    /// From the corner of the panel
    pub place: Place,
    pub cells: Vec<Cell>,
}

/// What a module shows
#[derive(Clone, Copy)]
pub enum Shape {
    /// Only its title
    Folded,
    /// Its title and its sound
    Plain,
    Panel(&'static Kind),
    /// The programs in place of the panel
    Programs(&'static Kind),
}

pub struct Module {
    pub shape: Shape,
    /// From the corner of the rack
    pub place: Place,
    /// It fills a row, and its plate lies along the bottom.
    pub wide: bool,
    pub boxes: Vec<Box>,
}

pub struct Layout {
    pub modules: Vec<Module>,
    pub height: f32,
}

/// The sections of an instrument as the panel shows them
fn sections(kind: &Kind) -> Vec<Section> {
    if !is_hiisi(kind) {
        return kind.sections();
    }
    let section = |name, controls: &[&str]| Section {
        name,
        controls: controls.iter().filter_map(|id| kind.index(id)).collect(),
        columns: controls.len(),
    };
    vec![
        section("Oscillator", &["wave", "tuning"]),
        section("Filter", &["cutoff", "resonance", "envMod", "decay"]),
        section("Accent", &["accent"]),
    ]
}

/// A section with its controls, at the corner of the panel
fn section(kind: &Kind, section: &Section, measure: &dyn Fn(&'static str) -> f32) -> Box {
    let drawbars = kind.is_drawbar(&kind.params[section.controls[0]]);
    let cell = if drawbars { NARROW_CELL } else { CELL };
    let tall = if drawbars { DRAWBAR } else { KNOB };
    let mut rows: Vec<Vec<(usize, usize, usize)>> = vec![Vec::new()];
    let mut column = 0;
    for &control in &section.controls {
        let wide = cells(&kind.params[control]);
        if column + wide > section.columns {
            rows.push(Vec::new());
            column = 0;
        }
        let row = rows.last_mut().expect("there is a first row");
        row.push((control, column, wide));
        column += wide;
    }
    let mut y = 1.0 + LABEL + INSET;
    let mut placed = Vec::new();
    for row in rows {
        let second = row
            .iter()
            .any(|(control, _, wide)| measure(kind.params[*control].label) > *wide as f32 * cell);
        let height = tall + if second { LINE } else { 0.0 };
        placed.extend(row.into_iter().map(|(control, column, wide)| Cell {
            control,
            place: place(
                1.0 + INSET + column as f32 * cell,
                y,
                wide as f32 * cell,
                height,
            ),
        }));
        y += height + BETWEEN;
    }
    let width = section.columns as f32 * cell + 2.0 * (INSET + 1.0);
    Box {
        name: section.name,
        place: place(0.0, 0.0, width, y - BETWEEN + INSET + 1.0),
        cells: placed,
    }
}

fn boxes(kind: &Kind, measure: &dyn Fn(&'static str) -> f32) -> Vec<Box> {
    let mut boxes: Vec<Box> = sections(kind)
        .iter()
        .map(|found| section(kind, found, measure))
        .collect();
    if is_hiisi(kind) {
        boxes.push(Box {
            name: "",
            place: place(0.0, 0.0, NOTE, NOTE_HEIGHT),
            cells: Vec::new(),
        });
    }
    boxes
}

/// Let the sections fill the height first and then grow to the right.
/// @returns The width that they take
fn stand_up(boxes: &mut [Box], height: f32) -> f32 {
    let (mut x, mut y, mut wide) = (0.0, 0.0, 0.0_f32);
    for item in boxes {
        let (width, tall) = (
            f32::from(item.place.size.width),
            f32::from(item.place.size.height),
        );
        if y > 0.0 && y + tall > height {
            (x, y, wide) = (x + wide + GAP, 0.0, 0.0);
        }
        item.place.origin = point(px(x), px(y));
        y += tall + GAP;
        wide = wide.max(width);
    }
    x + wide
}

/// Let the sections fill the width first and then grow down.
/// @returns The height that they take
fn lie_down(boxes: &mut [Box], width: f32) -> f32 {
    let (mut x, mut y, mut tall) = (0.0, 0.0, 0.0_f32);
    for item in boxes {
        let wide = f32::from(item.place.size.width);
        if x > 0.0 && x + wide > width {
            (x, y, tall) = (0.0, y + tall + GAP, 0.0);
        }
        item.place.origin = point(px(x), px(y));
        x += wide + GAP;
        tall = tall.max(f32::from(item.place.size.height));
    }
    y + tall
}

/// Columns of the list of programs
pub fn program_columns(width: f32) -> usize {
    (((width + PROGRAMS_GAP) / (PROGRAM + PROGRAMS_GAP)) as usize).max(1)
}

/// The height of the list of programs at a width
fn programs_height(kind: &Kind, width: f32) -> f32 {
    let columns = program_columns(width);
    let groups = kind.categories().into_iter().map(|(_, programs)| {
        let rows = programs.len().div_ceil(columns) as f32;
        LABEL + rows * (CONTROL + PROGRAMS_GAP) + GAP
    });
    groups.sum::<f32>() - GAP
}

/// Find the places of the modules, which are given as what they show and the width of their title.
pub fn arrange(
    shapes: &[(Shape, f32)],
    room: f32,
    measure: &dyn Fn(&'static str) -> f32,
) -> Layout {
    let frame = 2.0 * EDGE;
    let mut modules = Vec::new();
    let (mut x, mut y, mut tall) = (0.0, 0.0, 0.0_f32);
    for &(shape, title) in shapes {
        let mut found = Vec::new();
        let mut wide = false;
        let narrow = title.max(NARROWEST);
        let (width, height) = match shape {
            Shape::Folded => (narrow, CONTROL + frame),
            Shape::Plain => (narrow.max(NARROWEST), HEADER + STRIP - 1.0 + frame),
            Shape::Panel(kind) | Shape::Programs(kind) => {
                found = boxes(kind, measure);
                let stage = ROW - frame - HEADER - STRIP;
                let panel = stand_up(&mut found, stage - 2.0 * GAP);
                let least = if is_hiisi(kind) {
                    narrow
                } else {
                    WITH_PROGRAMS
                };
                let width = (panel + 2.0 * GAP + PLATE + frame).max(least);
                wide = width > room;
                if wide {
                    let inner = room - frame - 2.0 * GAP;
                    let panel = if matches!(shape, Shape::Programs(_)) {
                        programs_height(kind, inner)
                    } else {
                        lie_down(&mut found, inner) + PLATE
                    };
                    (room, panel + 2.0 * GAP + HEADER + STRIP + frame)
                } else {
                    (width, ROW)
                }
            }
        };
        if matches!(shape, Shape::Programs(_)) {
            found.clear();
        }
        let width = width.min(room);
        if x > 0.0 && x + width > room {
            (x, y, tall) = (0.0, y + tall + GAP, 0.0);
        }
        modules.push(Module {
            shape,
            place: place(x, y, width, height),
            wide,
            boxes: found,
        });
        x += width + GAP;
        tall = tall.max(height);
    }
    Layout {
        modules,
        height: y + tall,
    }
}
