//! Opens `.aeon` files by the rules of `shared/project-file.ts`

use crate::zip::{Entry, damaged, entries};
use aeon_project::Project;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fmt::Write;
use std::fs::{File, Metadata};
use std::io::{self, ErrorKind, Read, Seek, SeekFrom};
use std::path::Path;
use std::time::SystemTime;

const MAX_JSON: u64 = 64 * 1024 * 1024;
const MAX_FILE: u64 = 1024 * 1024 * 1024;
const SONG: &str = "project.json";
const SOUNDS: &str = "audio/";

const TOO_LARGE: &str = "Projects can be up to 1 GB with their sounds.";
const DAMAGED: &str = "This file is damaged or is not an AeonTune project.";
const OLD: &str =
    "This file was made with an older version of AeonTune and can no longer be opened.";
const OTHER: &str = "This project was made with another version of AeonTune and cannot be opened.";

/// Says whether a file is still the one that was read
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Stamp {
    modified: Option<SystemTime>,
    size: u64,
}

impl From<&Metadata> for Stamp {
    fn from(data: &Metadata) -> Self {
        Self {
            modified: data.modified().ok(),
            size: data.len(),
        }
    }
}

/// A file whose song was read and whose sounds wait in it. It stays readable where another one
/// takes its place on the disk.
pub struct OpenedFile<Archive = File> {
    pub project: Project,
    archive: Archive,
    size: u64,
    entries: Vec<Entry>,
}

/// The name of a file without its folder
pub fn shown(path: &Path) -> String {
    let name = path.file_name().unwrap_or(path.as_os_str());
    name.to_string_lossy().into_owned()
}

fn because(path: &Path, error: &io::Error) -> String {
    let name = shown(path);
    match error.kind() {
        ErrorKind::NotFound => {
            format!("{name} cannot be found. It may have been moved or deleted.")
        }
        ErrorKind::PermissionDenied => format!("AeonTune is not allowed to read {name}."),
        _ => format!("{name} cannot be read: {error}"),
    }
}

/// @returns The file, or why it does not open, in words for the user
pub fn open(path: &Path) -> Result<(OpenedFile, Stamp), String> {
    let known = |error: io::Error| because(path, &error);
    let file = File::open(path).map_err(known)?;
    let data = file.metadata().map_err(known)?;
    if data.is_dir() {
        return Err(DAMAGED.into());
    }
    let opened = read(file, |error| because(path, &error))?;
    Ok((opened, Stamp::from(&data)))
}

/// Read the song of an archive.
/// @param unread Says what is wrong when the archive itself cannot be read
pub fn read<Archive: Read + Seek>(
    mut archive: Archive,
    unread: impl Fn(io::Error) -> String,
) -> Result<OpenedFile<Archive>, String> {
    let wrong = |error: io::Error| match error.kind() {
        ErrorKind::InvalidData | ErrorKind::UnexpectedEof => DAMAGED.into(),
        _ => unread(error),
    };
    let size = archive.seek(SeekFrom::End(0)).map_err(wrong)?;
    if size > MAX_FILE + MAX_JSON {
        return Err(TOO_LARGE.into());
    }
    archive.rewind().map_err(wrong)?;
    let mut first = [0];
    if archive.read(&mut first).map_err(wrong)? == 1 && first == *b"{" {
        return Err(OLD.into());
    }
    let entries = entries(&mut archive, size).map_err(wrong)?;
    let song = entries
        .iter()
        .find(|entry| entry.name == SONG)
        .filter(|entry| u64::from(entry.size) <= MAX_JSON)
        .ok_or(DAMAGED)?;
    let json = song.read(&mut archive, size).map_err(wrong)?;
    let json = String::from_utf8_lossy(&json);
    let project = aeon_project::parse(json.strip_prefix('\u{feff}').unwrap_or(&json));
    let project = project.map_err(|error| match error.0.as_str() {
        "schema version" => OTHER,
        _ => DAMAGED,
    })?;
    let sounds: HashMap<_, _> = sounds(&project).collect();
    let bytes: u64 = sounds.values().map(|bytes| u64::from(*bytes)).sum();
    if u64::from(song.size) + bytes > MAX_FILE {
        return Err(TOO_LARGE.into());
    }
    Ok(OpenedFile {
        project,
        archive,
        size,
        entries,
    })
}

/// The hash and the size of each file that a project plays
fn sounds(project: &Project) -> impl Iterator<Item = (&str, u32)> {
    let files = project.recordings.iter().map(|sound| &sound.file);
    files.map(|file| (&*file.sha256, file.bytes))
}

pub fn sha256(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .fold(String::new(), |mut text, byte| {
            // Writing into a text cannot fail.
            let _ = write!(text, "{byte:02x}");
            text
        })
}

impl<Archive: Read + Seek> OpenedFile<Archive> {
    /// Unpack the sounds of the song one after the other. Damaged and unknown files are left out.
    /// @param take Gets the hash of a sound and its bytes
    pub fn sounds(&mut self, mut take: impl FnMut(&str, Vec<u8>)) -> io::Result<()> {
        let mut left: HashMap<&str, u32> = sounds(&self.project).collect();
        let mut budget = MAX_FILE;
        for entry in &self.entries {
            if left.is_empty() {
                break;
            }
            // A file of another size cannot be one of the sounds, so it is not unpacked.
            if !entry.name.starts_with(SOUNDS) || !left.values().any(|size| *size == entry.size) {
                continue;
            }
            budget = budget
                .checked_sub(u64::from(entry.size))
                .ok_or_else(damaged)?;
            let bytes = match entry.read(&mut self.archive, self.size) {
                Ok(bytes) => bytes,
                Err(error) if error.kind() == ErrorKind::InvalidData => continue,
                Err(error) => return Err(error),
            };
            let hash = sha256(&bytes);
            if left.remove(&*hash).is_some() {
                take(&hash, bytes);
            }
        }
        Ok(())
    }
}
