//! The sounds of songs that were open, each in a file with its hash as the name. So Undo finds a
//! recording that was taken away, and a large song does not fill the memory.

use crate::project::{OpenedFile, sha256};
use crate::save::write_own;
use aeon_project::Project;
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{self, Read, Seek};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

/// Sounds that no song has used for this long are cleared. Their songs have them too.
const KEPT_FOR: Duration = Duration::from_secs(30 * 24 * 60 * 60);

#[derive(Clone, Debug)]
pub struct Sounds(PathBuf);

impl Sounds {
    /// @param app The folder of the app
    pub fn new(app: &Path) -> Self {
        Self(app.join("sounds"))
    }

    /// Only a hash can be the name of a file here.
    fn path(&self, hash: &str) -> Option<PathBuf> {
        let plain = hash.len() == 64 && hash.bytes().all(|x| x.is_ascii_hexdigit());
        plain.then(|| self.0.join(hash))
    }

    /// The bytes of a sound, or nothing where they are not kept or were damaged
    pub fn get(&self, hash: &str) -> Option<Vec<u8>> {
        let bytes = fs::read(self.path(hash)?).ok()?;
        (sha256(&bytes) == hash).then_some(bytes)
    }

    /// Whether a sound is here. It then counts as used today.
    fn touch(&self, hash: &str) -> bool {
        let file = self
            .path(hash)
            .and_then(|x| File::options().append(true).open(x).ok());
        // A sound that cannot be marked may only be cleared too early.
        file.is_some_and(|file| file.set_modified(SystemTime::now()).is_ok())
    }

    /// Keep a sound.
    /// @returns Its hash
    pub fn put(&self, bytes: &[u8]) -> io::Result<String> {
        let hash = sha256(bytes);
        if let Some(path) = self.path(&hash)
            && self.get(&hash).is_none()
        {
            write_own(&path, bytes)?;
        }
        Ok(hash)
    }

    /// Keep the sounds of a song that was opened.
    /// @returns The names of the recordings whose sound is neither here nor in the file
    pub fn keep<Archive: Read + Seek>(
        &self,
        file: &mut OpenedFile<Archive>,
    ) -> io::Result<Vec<String>> {
        let mut found = HashSet::new();
        for recording in &file.project.recordings {
            let hash = &recording.file.sha256;
            if self.touch(hash) {
                found.insert(hash.clone());
            }
        }
        let here = found.clone();
        file.sounds(
            |hash| !here.contains(hash),
            |hash, bytes| {
                found.insert(hash.into());
                // Without the cache, saving still finds the sound in the file.
                if let Err(error) = self.put(&bytes) {
                    eprintln!("A sound was not kept: {error}");
                }
                Ok(())
            },
        )?;
        Ok(names(&file.project, |hash| !found.contains(hash)))
    }

    /// The names of the recordings of a song whose sound is not here. The others count as used
    /// today.
    pub fn missing(&self, project: &Project) -> Vec<String> {
        names(project, |hash| !self.touch(hash))
    }

    /// Look for the missing sounds of a song in files that the user chose. The name and the place
    /// of a file do not matter, only its bytes.
    /// @returns The names of the recordings that are still without a sound
    pub fn find(&self, project: &Project, files: &[PathBuf]) -> io::Result<Vec<String>> {
        let wanted: HashMap<&str, u64> = project
            .recordings
            .iter()
            .filter(|recording| !self.touch(&recording.file.sha256))
            .map(|recording| (&*recording.file.sha256, recording.file.bytes.into()))
            .collect();
        for path in files {
            // A file of another size is not read.
            let size = fs::metadata(path)?.len();
            if wanted.values().any(|bytes| *bytes == size) {
                let bytes = fs::read(path)?;
                if wanted.contains_key(&*sha256(&bytes)) {
                    self.put(&bytes)?;
                }
            }
        }
        Ok(self.missing(project))
    }

    /// Clear the sounds that no song has used for a while.
    pub fn sweep(&self, now: SystemTime) {
        let Ok(files) = fs::read_dir(&self.0) else {
            return;
        };
        for file in files.flatten() {
            let used = file.metadata().and_then(|data| data.modified());
            let age = used.ok().and_then(|used| now.duration_since(used).ok());
            if age.is_some_and(|age| age > KEPT_FOR) {
                let _ = fs::remove_file(file.path());
            }
        }
    }
}

fn names(project: &Project, picked: impl Fn(&str) -> bool) -> Vec<String> {
    let recordings = project.recordings.iter();
    recordings
        .filter(|recording| picked(&recording.file.sha256))
        .map(|recording| recording.name.clone())
        .collect()
}
