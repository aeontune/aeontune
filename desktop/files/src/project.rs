//! Opens and writes `.aeon` files by the rules of `shared/project-file.ts`

use crate::zip::{Entry, Writer, damaged, entries};
use aeon_project::{Project, SoundFile};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::fmt::Write as _;
use std::fs::{File, Metadata};
use std::io::{self, ErrorKind, Read, Seek, SeekFrom, Write};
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
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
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
    /// Unpack the wanted sounds of the song one after the other. Damaged and unknown files are left
    /// out.
    /// @param wanted Tells by the hash of a sound whether it is
    /// @param take Gets the hash of a sound and its bytes
    pub fn sounds(
        &mut self,
        mut wanted: impl FnMut(&str) -> bool,
        mut take: impl FnMut(&str, Vec<u8>) -> io::Result<()>,
    ) -> io::Result<()> {
        let mut left: HashMap<&str, u32> = sounds(&self.project)
            .filter(|(hash, _)| wanted(hash))
            .collect();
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
                take(&hash, bytes)?;
            }
        }
        Ok(())
    }
}

/// Names for the sounds in an archive: the name of the recording, and a number where it is taken.
/// They are for people only, so they may differ from those that the web version gives.
fn entry_name(name: &str, file: &SoundFile, taken: &mut HashSet<String>) -> String {
    let mut base = String::new();
    for letter in name.chars() {
        let accent = ('\u{300}'..='\u{36f}').contains(&letter);
        if letter.is_alphanumeric() || accent || " _.-".contains(letter) {
            base.push(letter);
        } else if !base.ends_with('-') {
            base.push('-');
        }
    }
    let base = base
        .trim_start_matches([' ', '.', '-'])
        .trim_end_matches([' ', '.']);
    let base = if base.is_empty() { "sound" } else { base };
    let ending = file.format.word();
    let mut number = 1;
    loop {
        let name = match number {
            1 => format!("{base}.{ending}"),
            _ => format!("{base} {number}.{ending}"),
        };
        // Some file systems do not tell upper from lower case.
        if taken.insert(name.to_lowercase()) {
            return format!("{SOUNDS}{name}");
        }
        number += 1;
    }
}

/// Write a song with its sounds as an archive.
/// @param sound Finds the bytes of a sound
/// @returns What was written to, and the names of the recordings whose sound was not found. They
/// stay in the song.
pub fn pack<Out: Write>(
    project: &Project,
    mut sound: impl FnMut(&SoundFile) -> Option<Vec<u8>>,
    out: Out,
    modified: jiff::civil::DateTime,
) -> io::Result<(Out, Vec<String>)> {
    let json = serde_json::to_vec(project)?;
    if json.len() as u64 > MAX_JSON {
        return Err(io::Error::other(
            "The song without its sounds is larger than 64 MB.",
        ));
    }
    let files: HashMap<_, _> = sounds(project).collect();
    let bytes: u64 = files.values().map(|bytes| u64::from(*bytes)).sum();
    if json.len() as u64 + bytes > MAX_FILE {
        return Err(io::Error::other(TOO_LARGE));
    }
    let mut archive = Writer::new(out, modified);
    archive.add(SONG, &json, true)?;
    let (mut missing, mut taken) = (Vec::new(), HashSet::new());
    let mut packed: HashMap<&str, bool> = HashMap::new();
    for recording in &project.recordings {
        let file = &recording.file;
        let found = match packed.get(&*file.sha256) {
            Some(found) => *found,
            None => {
                // Bytes that were damaged on the disk are not the sound any more.
                let data = sound(file).filter(|data| sha256(data) == file.sha256);
                if let Some(data) = &data {
                    let name = entry_name(&recording.name, file, &mut taken);
                    archive.add(&name, data, false)?;
                }
                packed.insert(&file.sha256, data.is_some());
                data.is_some()
            }
        };
        if !found {
            missing.push(recording.name.clone());
        }
    }
    Ok((archive.finish()?, missing))
}
