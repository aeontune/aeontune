//! Files on the disk, which the web version does not have

use aeon_files::{MOST, Recent, open};
use std::fs;
use std::path::{Path, PathBuf};

struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Self {
        let folder = std::env::temp_dir().join(format!("aeon-files-{name}-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        Self(folder)
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn song() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../examples/songs/pocket-quest.aeon")
}

#[test]
fn a_song_opens_and_a_change_of_its_file_shows() {
    let folder = Folder::new("song");
    let path = folder.0.join("Ääni ja biitti.aeon");
    fs::copy(song(), &path).unwrap();
    let (file, stamp) = open(&path).ok().unwrap();
    assert_eq!(file.project.title, "Pocket Quest");
    assert!(open(&path).ok().unwrap().1 == stamp);
    fs::write(&path, b"something else").unwrap();
    let error = open(&path).err().unwrap();
    assert_eq!(error, "This file is damaged or is not an AeonTune project.");
}

#[test]
fn a_file_that_is_gone_is_named() {
    let folder = Folder::new("gone");
    let error = open(&folder.0.join("Song.aeon")).err().unwrap();
    assert_eq!(
        error,
        "Song.aeon cannot be found. It may have been moved or deleted."
    );
    assert!(open(&folder.0).is_err());
}

#[test]
fn recent_files_are_kept_with_the_last_one_first() {
    let folder = Folder::new("recent");
    let app = folder.0.join("app");
    let mut recent = Recent::load(&app);
    assert!(recent.entries().is_empty());
    for number in 0..MOST + 2 {
        recent.add(format!("/songs/{number}.aeon").into(), number.to_string());
    }
    recent.add("/songs/5.aeon".into(), "Five".into());
    let again = Recent::load(&app);
    assert_eq!(again.entries(), recent.entries());
    assert_eq!(again.entries().len(), MOST);
    assert_eq!(again.entries()[0].title, "Five");
    assert_eq!(again.entries()[1].title, "11");
    recent.clear();
    assert!(Recent::load(&app).entries().is_empty());
    fs::write(app.join("recent.json"), b"[{").unwrap();
    assert!(Recent::load(&app).entries().is_empty());
}
