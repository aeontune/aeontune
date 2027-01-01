//! The files that were open before. The list stays on this computer, in the folder of the app.

use serde::{Deserialize, Serialize};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

pub const MOST: usize = 10;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Entry {
    pub path: PathBuf,
    /// The title of the song when it was open
    pub title: String,
}

#[derive(Default)]
pub struct Recent {
    /// Nothing is kept without it
    file: Option<PathBuf>,
    entries: Vec<Entry>,
}

/// Where the app keeps its own files
pub fn app_folder() -> Option<PathBuf> {
    let variable = |name| std::env::var_os(name).filter(|value| !value.is_empty());
    let folder = |name| variable(name).map(PathBuf::from);
    let parent = if cfg!(target_os = "macos") {
        folder("HOME")?.join("Library/Application Support")
    } else if cfg!(windows) {
        folder("APPDATA")?
    } else {
        folder("XDG_CONFIG_HOME").or_else(|| Some(folder("HOME")?.join(".config")))?
    };
    Some(parent.join("AeonTune"))
}

impl Recent {
    /// Read the list. One that is missing or damaged is empty.
    pub fn load(folder: &Path) -> Self {
        let file = folder.join("recent.json");
        let text = fs::read_to_string(&file).unwrap_or_default();
        let mut entries: Vec<Entry> = serde_json::from_str(&text).unwrap_or_default();
        entries.truncate(MOST);
        Self {
            file: Some(file),
            entries,
        }
    }

    /// The last one first
    pub fn entries(&self) -> &[Entry] {
        &self.entries
    }

    pub fn add(&mut self, path: PathBuf, title: String) {
        self.entries.retain(|entry| entry.path != path);
        self.entries.insert(0, Entry { path, title });
        self.entries.truncate(MOST);
        self.keep();
    }

    pub fn clear(&mut self) {
        self.entries.clear();
        self.keep();
    }

    /// Nobody has to hear about a list that cannot be written. The songs are safe.
    fn keep(&self) {
        if let Err(error) = self.write() {
            eprintln!("The list of recent files was not written: {error}");
        }
    }

    fn write(&self) -> io::Result<()> {
        let Some(file) = &self.file else {
            return Ok(());
        };
        if let Some(folder) = file.parent() {
            fs::create_dir_all(folder)?;
        }
        // Beside it first, so that a crash leaves the old list whole.
        let next = file.with_extension("new");
        fs::write(&next, serde_json::to_vec_pretty(&self.entries)?)?;
        fs::rename(next, file)
    }
}
