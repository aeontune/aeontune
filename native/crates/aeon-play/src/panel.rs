//! The rules of the panel of an instrument, as in `client/rack/patch.ts`: its sections, what a
//! turned knob does to a patch, and the steps through the programs

use crate::instruments::{Kind, limit};
use aeon_dsp::{Param, Program};
use aeon_project::Patch;
use std::collections::BTreeMap;

/// A section of a panel, with the places of its controls in the list of the instrument
pub struct Section {
    pub name: &'static str,
    pub controls: Vec<usize>,
    /// Cells in a row
    pub columns: usize,
}

/// Cells that a control takes: a menu needs room for its text.
pub fn cells(param: &Param) -> usize {
    if param.options.len() > 2 { 2 } else { 1 }
}

/// Where a knob stands for a value, from 0 to 1
pub fn knob_position(param: &Param, value: f64) -> f64 {
    let span = param.max - param.min;
    if span > 0.0 {
        ((value - param.min) / span).clamp(0.0, 1.0)
    } else {
        0.0
    }
}

/// The value of a knob position
pub fn knob_value(param: &Param, position: f64) -> f64 {
    let value = param.min + position.clamp(0.0, 1.0) * (param.max - param.min);
    (value * 1e6).round() / 1e6
}

impl Kind {
    /// Whether a control is drawn as a drawbar, which is pulled down for more
    pub fn is_drawbar(&self, param: &Param) -> bool {
        self.id == "louhi" && param.id.starts_with("bar")
    }

    /// The sections in the order in which they first appear
    pub fn sections(&self) -> Vec<Section> {
        let mut sections: Vec<Section> = Vec::new();
        for (index, param) in self.params.iter().enumerate() {
            match sections.iter_mut().find(|x| x.name == param.group) {
                Some(section) => section.controls.push(index),
                None => sections.push(Section {
                    name: param.group,
                    controls: vec![index],
                    columns: 0,
                }),
            }
        }
        for section in &mut sections {
            section.columns = self.columns(&section.controls);
        }
        sections
    }

    /// One row up to four cells, two rows beyond, so that no section is tall
    fn columns(&self, controls: &[usize]) -> usize {
        let params = || controls.iter().map(|&at| &self.params[at]);
        // Drawbars stand side by side, as their heights are read as one shape.
        if params().all(|param| self.is_drawbar(param)) {
            return controls.len();
        }
        let all: usize = params().map(cells).sum();
        let widest = params().map(cells).max().unwrap_or(1);
        if all <= 4 {
            return widest.max(all);
        }
        // A wide control that does not fit the end of the first row leaves a cell empty.
        let spare = usize::from(widest > 1);
        widest.max((all + spare).div_ceil(2))
    }

    /// The program of a patch, or the first one where the patch names none of this instrument
    pub fn program(&self, patch: Option<&Patch>) -> Option<&'static Program> {
        let named = patch.and_then(|patch| self.programs.iter().find(|x| x.id == patch.program));
        named.or(self.programs.first())
    }

    /// The values of the program of a patch, with no control turned
    pub fn program_values(&self, patch: Option<&Patch>) -> Vec<f64> {
        self.values(self.fresh(self.program(patch)).as_ref())
    }

    /// A patch of a program with no control turned
    fn fresh(&self, program: Option<&Program>) -> Option<Patch> {
        program.map(|program| Patch {
            program: program.id.into(),
            values: BTreeMap::new(),
        })
    }

    /// The patch after one control is turned. It keeps the program and only the controls that
    /// differ from it.
    pub fn turned(&self, patch: Option<&Patch>, control: usize, value: f64) -> Patch {
        let program = self.program(patch).map_or("", |program| program.id);
        let base = self.program_values(patch);
        let mut values = match patch {
            Some(patch) if patch.program == program => patch.values.clone(),
            _ => BTreeMap::new(),
        };
        values.insert(self.params[control].id.into(), value);
        values.retain(|id, value| {
            let Some(at) = self.index(id) else {
                return false;
            };
            *value = limit(&self.params[at], *value);
            *value != base[at]
        });
        Patch {
            program: program.into(),
            values,
        }
    }

    /// Whether a control of the patch differs from its program
    pub fn is_edited(&self, patch: Option<&Patch>) -> bool {
        let program = self.program(patch).map(|program| program.id);
        patch.is_some_and(|patch| program == Some(&patch.program))
            && self.values(patch) != self.program_values(patch)
    }

    /// The program a number of places after the current one, around the ends of the list
    pub fn stepped(&self, patch: Option<&Patch>, by: isize) -> Option<Patch> {
        let current = self.program(patch)?.id;
        let at = self.programs.iter().position(|x| x.id == current)? as isize;
        let next = (at + by).rem_euclid(self.programs.len() as isize);
        self.fresh(self.programs.get(next as usize))
    }

    /// Programs by category, in the order in which the categories first appear
    pub fn categories(&self) -> Vec<(&'static str, Vec<&'static Program>)> {
        let mut categories: Vec<(&str, Vec<&Program>)> = Vec::new();
        for program in self.programs {
            match categories.iter_mut().find(|(x, _)| *x == program.category) {
                Some((_, programs)) => programs.push(program),
                None => categories.push((program.category, vec![program])),
            }
        }
        categories
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::instruments::KINDS;

    fn otava() -> &'static Kind {
        &KINDS[0]
    }

    #[test]
    fn a_patch_keeps_only_what_differs_from_its_program() {
        let kind = otava();
        let cutoff = kind.index("cutoff").unwrap();
        let base = kind.program_values(None)[cutoff];
        let turned = kind.turned(None, cutoff, 0.123);
        assert_eq!(turned.program, kind.programs[0].id);
        assert_eq!(turned.values, [("cutoff".into(), 0.123)].into());
        assert!(kind.is_edited(Some(&turned)));
        let back = kind.turned(Some(&turned), cutoff, base);
        assert!(back.values.is_empty() && !kind.is_edited(Some(&back)));
        // Beyond the end of the knob, and a switch between two positions
        let wave = kind.index("osc1Wave").unwrap();
        let limited = kind.turned(None, cutoff, 7.0);
        assert_eq!(limited.values.get("cutoff"), Some(&1.0));
        let next = (kind.program_values(None)[wave] + 1.0) % 5.0;
        let switched = kind.turned(None, wave, next + 0.2);
        assert_eq!(switched.values.get("osc1Wave"), Some(&next));
    }

    #[test]
    fn a_patch_of_another_instrument_starts_from_the_first_program() {
        let kind = otava();
        let other = Patch {
            program: "nobody has this".into(),
            values: [("cutoff".into(), 0.5), ("lost".into(), 1.0)].into(),
        };
        assert!(!kind.is_edited(Some(&other)));
        let turned = kind.turned(Some(&other), kind.index("sub").unwrap(), 0.77);
        assert_eq!(turned.program, kind.programs[0].id);
        assert_eq!(turned.values.len(), 1);
    }

    #[test]
    fn programs_go_around_the_ends() {
        let kind = otava();
        let last = kind.stepped(None, -1).unwrap();
        assert_eq!(last.program, kind.programs.last().unwrap().id);
        let first = kind.stepped(Some(&last), 1).unwrap();
        assert_eq!(first.program, kind.programs[0].id);
        let listed: usize = kind.categories().iter().map(|(_, x)| x.len()).sum();
        assert_eq!(listed, kind.programs.len());
    }

    #[test]
    fn a_knob_reaches_both_ends_of_its_control() {
        for param in KINDS.iter().flat_map(|kind| kind.params) {
            for value in [param.min, param.initial, param.max] {
                let back = knob_value(param, knob_position(param, value));
                assert!((back - value).abs() <= 5.1e-7, "{}", param.id);
            }
        }
    }
}
