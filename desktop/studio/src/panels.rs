//! Where the panels stand, how large they are and which modules are folded. It belongs to this
//! computer and not to a song. The rules are those of `client/workspace-layout.ts`.

use aeon_files::write_own;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Panel {
    Rack,
    Mixer,
}

/// In the order of a new window
pub const PANELS: [Panel; 2] = [Panel::Rack, Panel::Mixer];

impl Panel {
    /// As in the files
    pub fn id(self) -> &'static str {
        match self {
            Self::Rack => "rack",
            Self::Mixer => "mixer",
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Self::Rack => "Instruments",
            Self::Mixer => "Mixer",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Dock {
    /// Below the timeline
    Bottom,
    /// Beside the timeline
    Side,
}

impl Dock {
    pub fn id(self) -> &'static str {
        match self {
            Self::Bottom => "bottom",
            Self::Side => "side",
        }
    }

    pub fn other(self) -> Self {
        match self {
            Self::Bottom => Self::Side,
            Self::Side => Self::Bottom,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Placement {
    pub panel: Panel,
    pub dock: Dock,
    pub folded: bool,
}

/// A size that is set by dragging an edge
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Extent {
    /// The height of the instruments below the timeline
    RackHeight,
    /// The width of the panels beside the timeline
    SideWidth,
}

impl Extent {
    /// The least, the most and the first value, in pixels
    pub fn limits(self) -> (f32, f32, f32) {
        match self {
            Self::RackHeight => (180.0, 720.0, 340.0),
            Self::SideWidth => (320.0, 760.0, 440.0),
        }
    }

    fn limit(self, size: f32) -> f32 {
        let (least, most, first) = self.limits();
        if size.is_finite() {
            size.clamp(least, most).round()
        } else {
            first
        }
    }
}

/// The modules that were folded last
const MOST_FOLDED: usize = 64;

pub struct Panels {
    /// Nothing is kept without it.
    file: Option<PathBuf>,
    places: Vec<Placement>,
    rack_height: f32,
    side_width: f32,
    /// Modules that show only their title, as `project/track`
    modules: Vec<String>,
}

impl Default for Panels {
    fn default() -> Self {
        let place = |panel| Placement {
            panel,
            dock: Dock::Bottom,
            folded: false,
        };
        Self {
            file: None,
            places: PANELS.map(place).to_vec(),
            rack_height: Extent::RackHeight.limits().2,
            side_width: Extent::SideWidth.limits().2,
            modules: Vec::new(),
        }
    }
}

/// Places that are damaged are left out. So is a panel that this version does not know.
fn read_places(value: &Value) -> Vec<Placement> {
    let mut places: Vec<Placement> = Vec::new();
    for item in value.as_array().into_iter().flatten() {
        let known = PANELS.iter().find(|panel| item["id"] == panel.id());
        let dock = [Dock::Bottom, Dock::Side]
            .into_iter()
            .find(|dock| item["dock"] == dock.id());
        if let (Some(&panel), Some(dock)) = (known, dock)
            && places.iter().all(|place| place.panel != panel)
        {
            places.push(Placement {
                panel,
                dock,
                folded: item["collapsed"] == true,
            });
        }
    }
    // A panel that is newer than the file takes its first place before those that follow it.
    for (order, first) in Panels::default().places.into_iter().enumerate() {
        if places.iter().all(|place| place.panel != first.panel) {
            let later = &PANELS[order + 1..];
            let before = places.iter().position(|place| later.contains(&place.panel));
            places.insert(before.unwrap_or(places.len()), first);
        }
    }
    places
}

impl Panels {
    /// Read what was kept. What is missing or damaged is as in a new window.
    pub fn load(folder: &Path) -> Self {
        let file = folder.join("panels.json");
        let text = std::fs::read_to_string(&file).unwrap_or_default();
        Self {
            file: Some(file),
            ..Self::read(&text)
        }
    }

    fn read(text: &str) -> Self {
        let value: Value = serde_json::from_str(text).unwrap_or_default();
        let size = |name, extent: Extent| {
            let size = value[name].as_f64().unwrap_or(f64::NAN);
            extent.limit(size as f32)
        };
        let modules = value["folded"].as_array().into_iter().flatten();
        let mut panels = Self {
            places: read_places(&value["layout"]),
            rack_height: size("rackHeight", Extent::RackHeight),
            side_width: size("sideWidth", Extent::SideWidth),
            ..Self::default()
        };
        for id in modules.filter_map(Value::as_str) {
            panels.set_module(id, true);
        }
        panels
    }

    fn written(&self) -> Value {
        let place = |place: &Placement| {
            json!({
                "id": place.panel.id(),
                "dock": place.dock.id(),
                "collapsed": place.folded,
            })
        };
        json!({
            "layout": self.places.iter().map(place).collect::<Vec<_>>(),
            "rackHeight": self.rack_height,
            "sideWidth": self.side_width,
            "folded": self.modules,
        })
    }

    /// Nobody has to hear about places that cannot be written.
    pub fn keep(&self) {
        let Some(file) = &self.file else { return };
        if let Err(error) = write_own(file, self.written().to_string().as_bytes()) {
            eprintln!("The places of the panels were not written: {error}");
        }
    }

    pub fn places(&self) -> &[Placement] {
        &self.places
    }

    pub fn place(&self, panel: Panel) -> Placement {
        let place = self.places.iter().find(|place| place.panel == panel);
        *place.expect("every panel has a place")
    }

    pub fn fold(&mut self, panel: Panel, folded: bool) {
        for place in &mut self.places {
            if place.panel == panel {
                place.folded = folded;
            }
        }
        self.keep();
    }

    /// Move a panel to a dock, before another panel or last.
    pub fn move_to(&mut self, panel: Panel, dock: Dock, before: Option<Panel>) {
        let moved = Placement {
            dock,
            ..self.place(panel)
        };
        self.places.retain(|place| place.panel != panel);
        let index = self
            .places
            .iter()
            .position(|place| Some(place.panel) == before);
        self.places
            .insert(index.unwrap_or(self.places.len()), moved);
        self.keep();
    }

    pub fn size(&self, extent: Extent) -> f32 {
        match extent {
            Extent::RackHeight => self.rack_height,
            Extent::SideWidth => self.side_width,
        }
    }

    /// Change a size while its edge is dragged. It is kept when the edge is let go.
    pub fn resize(&mut self, extent: Extent, size: f32) {
        let size = extent.limit(size);
        match extent {
            Extent::RackHeight => self.rack_height = size,
            Extent::SideWidth => self.side_width = size,
        }
    }

    pub fn is_module_folded(&self, project: &str, track: &str) -> bool {
        let id = format!("{project}/{track}");
        self.modules.contains(&id)
    }

    pub fn fold_module(&mut self, project: &str, track: &str, folded: bool) {
        self.set_module(&format!("{project}/{track}"), folded);
        self.keep();
    }

    fn set_module(&mut self, id: &str, folded: bool) {
        self.modules.retain(|known| known != id);
        if folded {
            self.modules.push(id.into());
        }
        let extra = self.modules.len().saturating_sub(MOST_FOLDED);
        self.modules.drain(..extra);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn order(panels: &Panels) -> Vec<(Panel, Dock)> {
        let places = panels.places().iter();
        places.map(|place| (place.panel, place.dock)).collect()
    }

    #[test]
    fn panels_move_between_docks_and_change_their_order() {
        let mut panels = Panels::default();
        panels.move_to(Panel::Rack, Dock::Side, None);
        let moved = [(Panel::Mixer, Dock::Bottom), (Panel::Rack, Dock::Side)];
        assert_eq!(order(&panels), moved);
        panels.move_to(Panel::Rack, Dock::Bottom, Some(Panel::Mixer));
        assert_eq!(order(&panels), order(&Panels::default()));
        // Before itself is last.
        panels.move_to(Panel::Rack, Dock::Bottom, Some(Panel::Rack));
        assert_eq!(panels.places().len(), 2);
        assert_eq!(panels.places()[1].panel, Panel::Rack);
    }

    #[test]
    fn what_was_kept_comes_back() {
        let mut panels = Panels::default();
        panels.move_to(Panel::Mixer, Dock::Side, Some(Panel::Rack));
        panels.fold(Panel::Mixer, true);
        panels.resize(Extent::RackHeight, 420.0);
        panels.resize(Extent::SideWidth, 500.4);
        panels.fold_module("song", "bass", true);
        let again = Panels::read(&panels.written().to_string());
        assert_eq!(again.places(), panels.places());
        assert!(again.place(Panel::Mixer).folded);
        assert_eq!(again.size(Extent::RackHeight), 420.0);
        assert_eq!(again.size(Extent::SideWidth), 500.0);
        assert!(again.is_module_folded("song", "bass"));
    }

    #[test]
    fn damaged_values_are_as_in_a_new_window() {
        for text in ["", "{", "[]", "null", "3", r#"{"layout": 4, "folded": {}}"#] {
            let panels = Panels::read(text);
            assert_eq!(panels.written(), Panels::default().written(), "{text}");
        }
        let panels = Panels::read(
            r#"{"layout": [{"id": "lyrics", "dock": "side"}, {"id": "mixer", "dock": "side"},
                {"id": "mixer", "dock": "bottom"}, {"id": "rack", "dock": "top"}],
                "rackHeight": 5, "sideWidth": 1e30, "folded": ["a", 7, "a", null]}"#,
        );
        let places = [(Panel::Rack, Dock::Bottom), (Panel::Mixer, Dock::Side)];
        assert_eq!(order(&panels), places);
        assert_eq!(panels.size(Extent::RackHeight), 180.0);
        assert_eq!(panels.size(Extent::SideWidth), 760.0);
        assert_eq!(panels.modules, ["a"]);
    }

    #[test]
    fn the_modules_that_were_folded_first_are_forgotten() {
        let mut panels = Panels::default();
        for track in 0..80 {
            panels.fold_module("song", &track.to_string(), true);
        }
        assert_eq!(panels.modules.len(), MOST_FOLDED);
        assert!(panels.is_module_folded("song", "79") && !panels.is_module_folded("song", "0"));
        panels.fold_module("song", "79", false);
        assert!(!panels.is_module_folded("song", "79"));
    }
}
