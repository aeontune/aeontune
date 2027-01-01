//! The steps of a project, for Undo and Redo

use crate::edits::{Change, Checked, apply, next_revision, refuse};
use crate::model::Project;
use std::sync::Arc;

/// A project with what it was before and what was undone. Each step has a revision of its own, also
/// one that goes back.
#[derive(Clone, Debug)]
pub struct History {
    current: Arc<Project>,
    past: Vec<Arc<Project>>,
    future: Vec<Arc<Project>>,
}

impl History {
    pub fn new(project: Project) -> Self {
        Self {
            current: Arc::new(project),
            past: Vec::new(),
            future: Vec::new(),
        }
    }

    pub fn current(&self) -> &Arc<Project> {
        &self.current
    }

    pub fn can_undo(&self) -> bool {
        !self.past.is_empty()
    }

    pub fn can_redo(&self) -> bool {
        !self.future.is_empty()
    }

    /// Change the project. What is refused leaves everything as it was.
    pub fn commit(&mut self, change: Change) -> Checked<()> {
        let next = apply(&self.current, self.current.revision_id, change)?;
        self.past
            .push(std::mem::replace(&mut self.current, Arc::new(next)));
        self.future.clear();
        Ok(())
    }

    pub fn undo(&mut self) -> Checked<()> {
        let revision = next_revision(&self.current, self.current.revision_id)?;
        let Some(previous) = self.past.pop() else {
            return refuse("No project edit to undo");
        };
        let current = self.step_to(previous, revision);
        self.future.push(current);
        Ok(())
    }

    pub fn redo(&mut self) -> Checked<()> {
        let revision = next_revision(&self.current, self.current.revision_id)?;
        let Some(next) = self.future.pop() else {
            return refuse("No project edit to redo");
        };
        let current = self.step_to(next, revision);
        self.past.push(current);
        Ok(())
    }

    /// Show another step and return the one that was shown.
    fn step_to(&mut self, mut project: Arc<Project>, revision: u64) -> Arc<Project> {
        Arc::make_mut(&mut project).revision_id = revision;
        std::mem::replace(&mut self.current, project)
    }
}
