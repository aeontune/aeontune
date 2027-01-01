//! Where everything of the rack stands. Modules stand in rows that wrap, and a module that is
//! wider than the rack takes a row of its own, in which its sections wrap. The sizes are those of
//! `client/style.css`.

use super::is_hiisi;
use aeon_play::instruments::Kind;
use aeon_play::panel::{Section, cells};
use gpui_kit::{Bounds, Pixels, SharedString, point, px, size};

pub const GAP: f32 = 6.0;
pub const EDGE: f32 = 2.0;
/// The height of a button, and of the title strip
pub const CONTROL: f32 = 32.0;
pub const HEADER: f32 = CONTROL + 1.0;
/// The strip of the instrument and its program
pub const STRIP: f32 = CONTROL + 2.0 * GAP + 1.0;
/// The same with a row for each of them, beside the timeline
const HIGH_STRIP: f32 = STRIP + CONTROL + GAP;
/// The model plate at the end of a panel
pub const PLATE: f32 = 26.0;
/// The name of a section with the line below it
pub const LABEL: f32 = 19.0;
const CELL: f32 = 58.0;
const NARROW_CELL: f32 = 34.0;
/// Around the controls of a section
const INSET: f32 = 6.0;
/// Between two rows of controls
const BETWEEN: f32 = 8.0;
/// The heights of the controls with their names
pub const KNOB: f32 = 78.0;
const DRAWBAR: f32 = 112.0;
const MENU: f32 = 51.0;
const SWITCH: f32 = 63.0;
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
    /// A note in words has no controls, and is its name.
    pub name: SharedString,
    /// From the corner of the panel
    pub place: Place,
    pub cells: Vec<Cell>,
    /// About the lanes that the controls follow
    pub lanes: bool,
}

/// A control that waits for its place
pub struct Item {
    /// Its place in the list of the instrument, or a number that the caller gives
    pub control: usize,
    pub label: SharedString,
    /// A menu is as wide as two knobs.
    pub columns: usize,
    pub height: f32,
}

/// A section that waits for its place
pub struct Group {
    pub name: SharedString,
    pub columns: usize,
    pub drawbars: bool,
    pub items: Vec<Item>,
}

/// What a panel shows
pub struct Panel {
    pub groups: Vec<Group>,
    pub note: Option<&'static str>,
    /// Where controls follow lanes: how many of them took over, as each has a button to return
    pub lanes: Option<usize>,
    /// Whether the strip has programs, which take some width
    pub programs: bool,
}

/// What a module shows
pub enum Shape {
    /// Only its title
    Folded,
    /// Its title and its sound, with the least width of these
    Plain(f32),
    Panel(Panel),
    /// The programs in place of the panel
    Programs(&'static Kind),
}

pub struct Module {
    pub folded: bool,
    /// From the corner of the rack
    pub place: Place,
    /// The height of the strip below its title
    pub strip: f32,
    /// It fills a row, and its plate lies along the bottom.
    pub wide: bool,
    pub boxes: Vec<Box>,
}

pub struct Layout {
    pub modules: Vec<Module>,
    pub height: f32,
}

/// Between the buttons that return a control to its lane
pub const RETURN_GAP: f32 = 4.0;
pub const TAKE_OVER: &str =
    "Turn an automated knob to take over. With Rec on, it records during playback.";

const HIISI_NOTE: &str =
    "Use Accent and Slide on notes. Consecutive accents open the filter further.";

/// The panel of an instrument
pub fn panel(kind: &Kind) -> Panel {
    let section = |name, controls: &[&str]| Section {
        name,
        controls: controls.iter().filter_map(|id| kind.index(id)).collect(),
        columns: controls.len(),
    };
    let sections = if is_hiisi(kind) {
        vec![
            section("Oscillator", &["wave", "tuning"]),
            section("Filter", &["cutoff", "resonance", "envMod", "decay"]),
            section("Accent", &["accent"]),
        ]
    } else {
        kind.sections()
    };
    let group = |section: Section| Group {
        name: section.name.into(),
        columns: section.columns,
        drawbars: kind.is_drawbar(&kind.params[section.controls[0]]),
        items: section
            .controls
            .iter()
            .map(|&control| Item {
                control,
                label: kind.params[control].label.into(),
                columns: cells(&kind.params[control]),
                height: match kind.params[control].options.len() {
                    0 if kind.is_drawbar(&kind.params[control]) => DRAWBAR,
                    0 => KNOB,
                    2 => SWITCH,
                    _ => MENU,
                },
            })
            .collect(),
    };
    Panel {
        groups: sections.into_iter().map(group).collect(),
        note: is_hiisi(kind).then_some(HIISI_NOTE),
        programs: !is_hiisi(kind),
        lanes: None,
    }
}

type Measure<'a> = &'a dyn Fn(&SharedString) -> f32;

/// A section with its controls, at the corner of the panel. It has fewer columns where it would be
/// wider than the room.
fn section(group: &Group, room: f32, measure: Measure) -> Box {
    let cell = if group.drawbars { NARROW_CELL } else { CELL };
    let most = ((room - 2.0 * (INSET + 1.0)) / cell) as usize;
    let widest = group.items.iter().map(|item| item.columns).max();
    let columns = group.columns.min(most).max(widest.unwrap_or(1));
    let mut rows: Vec<Vec<(&Item, usize)>> = vec![Vec::new()];
    let mut column = 0;
    for item in &group.items {
        if column + item.columns > columns {
            rows.push(Vec::new());
            column = 0;
        }
        let row = rows.last_mut().expect("there is a first row");
        row.push((item, column));
        column += item.columns;
    }
    let mut y = 1.0 + LABEL + INSET;
    let mut placed = Vec::new();
    for row in rows {
        let second = row
            .iter()
            .any(|(item, _)| measure(&item.label) > item.columns as f32 * cell);
        let tall = row.iter().map(|(item, _)| item.height).fold(0.0, f32::max);
        let height = tall + if second { LINE } else { 0.0 };
        placed.extend(row.into_iter().map(|(item, column)| Cell {
            control: item.control,
            place: place(
                1.0 + INSET + column as f32 * cell,
                // The names of a row stand beside each other.
                y + tall - item.height,
                item.columns as f32 * cell,
                height,
            ),
        }));
        y += height + BETWEEN;
    }
    let width = columns as f32 * cell + 2.0 * (INSET + 1.0);
    Box {
        name: group.name.clone(),
        place: place(0.0, 0.0, width, y - BETWEEN + INSET + 1.0),
        cells: placed,
        lanes: false,
    }
}

fn boxes(panel: &Panel, room: f32, measure: Measure) -> Vec<Box> {
    let groups = panel
        .groups
        .iter()
        .map(|group| section(group, room, measure));
    let words = |note: &'static str, height: f32, lanes: bool| Box {
        name: note.into(),
        place: place(0.0, 0.0, NOTE, height),
        cells: Vec::new(),
        lanes,
    };
    let note = match panel.lanes {
        Some(buttons) => Some(words(
            TAKE_OVER,
            buttons as f32 * (CONTROL + RETURN_GAP) + NOTE_HEIGHT,
            true,
        )),
        None => panel.note.map(|note| words(note, NOTE_HEIGHT, false)),
    };
    groups.chain(note).collect()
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

/// What the modules stand in
#[derive(Clone, Copy)]
pub struct Room {
    pub width: f32,
    /// The height of a module with a panel that shares its row with others
    pub row: f32,
    /// Beside the timeline each module fills a row.
    pub stacked: bool,
}

/// Find the places of the modules, which are given as what they show and the width of their title.
pub fn arrange(shapes: &[(Shape, f32)], room: Room, measure: Measure) -> Layout {
    let Room {
        width: room,
        row,
        stacked,
    } = room;
    let inner = room - 2.0 * EDGE - 2.0 * GAP;
    let frame = 2.0 * EDGE;
    let mut modules = Vec::new();
    let (mut x, mut y, mut tall) = (0.0, 0.0, 0.0_f32);
    for (shape, title) in shapes {
        let narrow = title.max(NARROWEST);
        let mut found = Vec::new();
        let mut wide = false;
        // The width of the panel, and the least one of its module
        let mut stand = |panel: &Panel| {
            found = boxes(panel, f32::MAX, measure);
            let stage = row - frame - HEADER - STRIP;
            let width = stand_up(&mut found, stage - 2.0 * GAP) + 2.0 * GAP + PLATE + frame;
            let least = if panel.programs {
                WITH_PROGRAMS
            } else {
                narrow
            };
            wide = stacked || width.max(least) > room;
            if wide {
                found = boxes(panel, inner, measure);
            }
            width.max(least)
        };
        let strip = match shape {
            Shape::Panel(Panel { programs: true, .. }) | Shape::Programs(_) if stacked => {
                HIGH_STRIP
            }
            _ => STRIP,
        };
        let around = 2.0 * GAP + HEADER + strip + frame;
        let (width, height) = match shape {
            Shape::Folded => (narrow, CONTROL + frame),
            Shape::Plain(least) => (narrow.max(*least), HEADER + STRIP - 1.0 + frame),
            Shape::Panel(panel) => {
                let width = stand(panel);
                if wide {
                    (room, lie_down(&mut found, inner) + PLATE + around)
                } else {
                    (width, row)
                }
            }
            Shape::Programs(kind) => {
                // The list is as large as the panel that it covers, unless that fills a row.
                let width = stand(&panel(kind));
                found.clear();
                if wide {
                    (room, programs_height(kind, inner) + around)
                } else {
                    (width, row)
                }
            }
        };
        let width = if stacked { room } else { width.min(room) };
        if x > 0.0 && x + width > room {
            (x, y, tall) = (0.0, y + tall + GAP, 0.0);
        }
        modules.push(Module {
            folded: matches!(shape, Shape::Folded),
            place: place(x, y, width, height),
            strip,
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
