//! Writes a song as sound into a file that the user has chosen. The rules for what is in it are in
//! `aeon_play::export`.

use aeon_play::export::{self, Export, Kind, export};
use aeon_play::loudness::Loudness;
use aeon_project::{Arrangement, Project};
use std::ffi::OsString;
use std::fs::{self, File};
use std::io::{self, BufWriter, Write};
use std::path::{Path, PathBuf};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

#[derive(Clone, Debug, PartialEq)]
pub enum Failure {
    Cancelled,
    /// A reason for the user
    Because(String),
}

impl From<export::Failure> for Failure {
    fn from(failure: export::Failure) -> Self {
        match failure {
            export::Failure::Cancelled => Self::Cancelled,
            export::Failure::Because(why) => Self::Because(why.into()),
        }
    }
}

/// The ending of a file
pub fn ending(kind: Kind) -> &'static str {
    match kind {
        Kind::Mix => "wav",
        Kind::Tracks(_) => "zip",
    }
}

/// The name that a file gets unless the user chooses another one
pub fn suggested(title: &str, kind: Kind) -> String {
    let title = aeon_play::wav::file_name(title, "aeontune");
    let more = match kind {
        Kind::Mix => "",
        Kind::Tracks(_) => " multitrack",
    };
    format!("{title}{more}.{}", ending(kind))
}

/// The place that the user chose, with the ending that the file needs. The system has asked about
/// a file that is already there only for the name as it was typed.
pub fn place(chosen: PathBuf, kind: Kind) -> Result<PathBuf, String> {
    let ending = ending(kind);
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

/// The name of a file without its folder
pub fn shown(path: &Path) -> String {
    let name = path.file_name().unwrap_or(path.as_os_str());
    name.to_string_lossy().into_owned()
}

/// Render the song and write it.
/// @param progress See `export`
pub fn save(
    project: &Project,
    arrangement: &Arrangement,
    kind: Kind,
    path: &Path,
    mut progress: impl FnMut(f64) -> bool,
) -> Result<Option<Loudness>, Failure> {
    let export = export(project, arrangement, kind, &mut progress)?;
    let loudness = export.loudness;
    // It is written beside its place and moved there when it is whole. So nothing that goes wrong
    // leaves half a file or damages the one that was there.
    let mut name = OsString::from(".");
    name.push(path.file_name().unwrap_or_default());
    name.push(".part");
    let part = path.with_file_name(name);
    let written = write(export, kind, &part, || progress(1.0)).and_then(|whole| {
        if whole {
            fs::rename(&part, path)?;
        }
        Ok(whole)
    });
    if !matches!(written, Ok(true)) {
        // It may not have been made at all.
        let _ = fs::remove_file(&part);
    }
    match written {
        Ok(true) => Ok(loudness),
        Ok(false) => Err(Failure::Cancelled),
        Err(error) => Err(Failure::Because(format!(
            "{} cannot be written: {error}",
            shown(path)
        ))),
    }
}

/// The time on the clock here, as the format wants it
fn now() -> zip::DateTime {
    let now = jiff::ZonedDateTime::now().datetime();
    zip::DateTime::try_from(now).unwrap_or_default()
}

/// @returns Whether it was not told to stop
fn write(
    export: Export,
    kind: Kind,
    path: &Path,
    mut go_on: impl FnMut() -> bool,
) -> io::Result<bool> {
    let mut file = BufWriter::new(File::create(path)?);
    if kind == Kind::Mix {
        for (_, bytes) in export.files() {
            file.write_all(&bytes)?;
        }
    } else {
        // Sound does not get much smaller.
        let options = SimpleFileOptions::default()
            .compression_method(CompressionMethod::Stored)
            .last_modified_time(now());
        let mut archive = ZipWriter::new(file);
        for (name, bytes) in export.files() {
            if !go_on() {
                return Ok(false);
            }
            archive.start_file(name, options)?;
            archive.write_all(&bytes)?;
        }
        file = archive.finish()?;
    }
    file.into_inner()?.sync_all()?;
    Ok(go_on())
}

#[cfg(test)]
mod tests {
    use super::*;
    use aeon_play::plans::StemMode;
    use std::io::Read;

    /// A folder that goes away with the test
    struct Folder(PathBuf);

    impl Folder {
        fn new(name: &str) -> Self {
            let name = format!("aeontune-{}-{name}", std::process::id());
            let path = std::env::temp_dir().join(name);
            fs::create_dir_all(&path).unwrap();
            Self(path)
        }

        fn names(&self) -> Vec<String> {
            let files = fs::read_dir(&self.0).unwrap();
            files.map(|file| shown(&file.unwrap().path())).collect()
        }
    }

    impl Drop for Folder {
        fn drop(&mut self) {
            fs::remove_dir_all(&self.0).unwrap();
        }
    }

    fn song() -> (Project, Arrangement) {
        let json = include_str!("../../../native/crates/aeon-play/tests/mixer-song.json");
        let project = aeon_project::parse(json).unwrap();
        let arrangement = aeon_project::compile(&project);
        (project, arrangement)
    }

    const TRACKS: Kind = Kind::Tracks(StemMode::Raw);

    #[test]
    fn a_mix_takes_the_place_of_a_file_when_it_is_whole() {
        let (folder, song) = (Folder::new("mix"), song());
        let path = folder.0.join("Song.wav");
        fs::write(&path, "before").unwrap();
        let mut untouched = true;
        let loudness = save(&song.0, &song.1, Kind::Mix, &path, |_| {
            untouched &= fs::read(&path).unwrap() == b"before";
            true
        });
        assert!(untouched && loudness.unwrap().is_some());
        assert!(fs::read(&path).unwrap().starts_with(b"RIFF"));
        assert_eq!(folder.names(), ["Song.wav"]);
    }

    #[test]
    fn tracks_come_in_an_archive() {
        let (folder, song) = (Folder::new("tracks"), song());
        let path = folder.0.join("Song.zip");
        assert_eq!(save(&song.0, &song.1, TRACKS, &path, |_| true), Ok(None));
        let mut archive = zip::ZipArchive::new(File::open(&path).unwrap()).unwrap();
        let heard = aeon_play::plans::counts(&song.0, &song.1);
        assert_eq!(archive.len(), heard.tracks);
        for index in 0..archive.len() {
            let mut file = archive.by_index(index).unwrap();
            assert!(
                file.name()
                    .unwrap()
                    .starts_with(&format!("{:02} ", index + 1))
            );
            let year = file.last_modified().unwrap().year();
            assert!(year > 2025);
            let mut head = [0; 4];
            file.read_exact(&mut head).unwrap();
            assert_eq!(&head, b"RIFF");
        }
    }

    #[test]
    fn what_ends_early_leaves_nothing_behind() {
        let (folder, song) = (Folder::new("cancel"), song());
        for (kind, name) in [(Kind::Mix, "Song.wav"), (TRACKS, "Song.zip")] {
            // At the start, and after everything is rendered
            for left in [1, usize::MAX] {
                let mut whole = 0;
                let result = save(&song.0, &song.1, kind, &folder.0.join(name), |share| {
                    whole += usize::from(share == 1.0);
                    left > 1 && whole < 3
                });
                assert_eq!(result, Err(Failure::Cancelled));
                assert!(folder.names().is_empty());
            }
        }
        let nowhere = folder.0.join("missing/Song.wav");
        let result = save(&song.0, &song.1, Kind::Mix, &nowhere, |_| true);
        let Err(Failure::Because(why)) = result else {
            panic!("a file in a folder that is not there");
        };
        assert!(why.starts_with("Song.wav cannot be written"));
    }

    #[test]
    fn a_file_has_its_ending_and_never_takes_the_place_of_another_unasked() {
        let folder = Folder::new("names");
        let typed = |name: &str| place(folder.0.join(name), Kind::Mix);
        assert_eq!(typed("a.WAV"), Ok(folder.0.join("a.WAV")));
        assert_eq!(typed("No. 1"), Ok(folder.0.join("No. 1.wav")));
        fs::write(folder.0.join("b.wav"), "").unwrap();
        assert!(typed("b").unwrap_err().contains("b.wav"));
        // The system has asked about this one.
        assert!(typed("b.wav").is_ok());
        assert_eq!(suggested("A/B: now", Kind::Mix), "A-B- now.wav");
        assert_eq!(suggested("", TRACKS), "aeontune multitrack.zip");
    }
}
