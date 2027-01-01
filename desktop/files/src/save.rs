//! Puts a song into the file of the user without ever leaving half of it there

use crate::project::{OpenedFile, Stamp, open, pack, shown};
use crate::sounds::Sounds;
use aeon_project::Project;
use std::ffi::OsString;
use std::fs::{self, File};
use std::io::{self, BufWriter, ErrorKind, Write};
use std::path::{Path, PathBuf};

/// Why a song was not saved. Its file is as it was.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Problem {
    /// Something else has changed the file since it was read.
    Changed,
    /// The file was moved or deleted.
    Gone,
    /// The file must not be changed.
    ReadOnly,
    /// A reason for the user
    Because(String),
}

#[derive(Debug)]
pub struct Saved {
    pub stamp: Stamp,
    /// The names of the recordings without a sound
    pub missing: Vec<String>,
}

/// Write a file beside its place and move it there when it is whole. So nothing that goes wrong
/// leaves half a file or damages the one that was there.
/// @param check Is asked last, when the new file is ready
pub fn swap<T>(
    path: &Path,
    write: impl FnOnce(File) -> io::Result<(File, T)>,
    check: impl FnOnce() -> io::Result<()>,
) -> io::Result<(Stamp, T)> {
    let mut name = OsString::from(".");
    name.push(path.file_name().unwrap_or_default());
    name.push(".part");
    let part = path.with_file_name(name);
    let result = File::create(&part)
        .and_then(write)
        .and_then(|(file, told)| {
            if let Ok(old) = fs::metadata(path) {
                file.set_permissions(old.permissions())?;
            }
            file.sync_all()?;
            let stamp = Stamp::from(&file.metadata()?);
            drop(file);
            check()?;
            fs::rename(&part, path)?;
            Ok((stamp, told))
        });
    if result.is_err() {
        // It may not have been made at all.
        let _ = fs::remove_file(&part);
    }
    result
}

/// Whether the file is still the one that was read
fn unchanged(path: &Path, known: Option<Stamp>) -> Result<(), Problem> {
    match fs::metadata(path) {
        Ok(data) if known.is_some_and(|known| known != Stamp::from(&data)) => Err(Problem::Changed),
        Ok(data) if data.permissions().readonly() => Err(Problem::ReadOnly),
        Ok(_) => Ok(()),
        // The system has asked about a place that the user has just chosen.
        Err(error) if error.kind() == ErrorKind::NotFound && known.is_none() => Ok(()),
        Err(error) if error.kind() == ErrorKind::NotFound => Err(Problem::Gone),
        Err(error) => Err(Problem::Because(format!(
            "{} cannot be read: {error}",
            shown(path)
        ))),
    }
}

/// Save a song.
/// @param known What the file was when it was read or saved last, or nothing for a new place
/// @param kept The cache, where the computer has one
/// @param from The file that the song came from, for a sound that is not in the cache
pub fn save(
    project: &Project,
    path: &Path,
    known: Option<Stamp>,
    kept: Option<&Sounds>,
    from: Option<&Path>,
) -> Result<Saved, Problem> {
    unchanged(path, known)?;
    let mut old: Option<Option<OpenedFile>> = None;
    let sound = |file: &aeon_project::SoundFile| {
        kept.and_then(|kept| kept.get(&file.sha256)).or_else(|| {
            let old = old.get_or_insert_with(|| open(from?).ok().map(|(file, _)| file));
            let mut found = None;
            let all = old.as_mut()?.sounds(
                |hash| hash == file.sha256,
                |_, bytes| {
                    found = Some(bytes);
                    Ok(())
                },
            );
            all.ok().and(found)
        })
    };
    let mut problem = None;
    let now = jiff::ZonedDateTime::now().datetime();
    let result = swap(
        path,
        |file| {
            let (out, missing) = pack(project, sound, BufWriter::new(file), now)?;
            Ok((out.into_inner()?, missing))
        },
        || {
            // Large songs take a while, and something may have changed the file meanwhile.
            unchanged(path, known).map_err(|why| {
                problem = Some(why);
                io::Error::other("the file has changed")
            })
        },
    );
    match result {
        Ok((stamp, missing)) => Ok(Saved { stamp, missing }),
        Err(error) => Err(problem.unwrap_or_else(|| because(path, &error))),
    }
}

fn because(path: &Path, error: &io::Error) -> Problem {
    let name = shown(path);
    Problem::Because(match error.kind() {
        ErrorKind::PermissionDenied | ErrorKind::ReadOnlyFilesystem => {
            format!("AeonTune is not allowed to write {name} there.")
        }
        ErrorKind::NotFound => format!("The folder of {name} cannot be found."),
        ErrorKind::StorageFull => format!("There is no room on the disk for {name}."),
        // These are in words for the user already.
        ErrorKind::Other => error.to_string(),
        _ => format!("{name} cannot be written: {error}"),
    })
}

/// Write something small of the app itself.
pub(crate) fn write_own(path: &Path, bytes: &[u8]) -> io::Result<()> {
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder)?;
    }
    let written = swap(
        path,
        |mut file| {
            file.write_all(bytes)?;
            Ok((file, ()))
        },
        || Ok(()),
    );
    written.map(|_| ())
}

/// The place that the user chose, with the ending that the file needs. The system has asked about
/// a file that is already there only for the name as it was typed.
pub fn with_ending(chosen: PathBuf, ending: &str) -> Result<PathBuf, String> {
    if chosen
        .extension()
        .is_some_and(|x| x.eq_ignore_ascii_case(ending))
    {
        return Ok(chosen);
    }
    let mut name = chosen.into_os_string();
    name.push(".");
    name.push(ending);
    let path = PathBuf::from(name);
    if path.exists() {
        return Err(format!(
            "There is already a file {}. Choose another name.",
            shown(&path)
        ));
    }
    Ok(path)
}
