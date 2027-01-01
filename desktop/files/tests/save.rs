//! Saving, the sounds of open songs and the copy for after a crash

use aeon_files::{
    Home, Problem, Recovery, Sounds, left, open, pack, read, save, sha256, swap, with_ending,
};
use aeon_project::Project;
use std::fs::{self, File};
use std::io::{self, Cursor, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Self {
        let folder = std::env::temp_dir().join(format!("aeon-save-{name}-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        Self(folder)
    }

    fn names(&self) -> Vec<String> {
        let files = fs::read_dir(&self.0).unwrap();
        let mut names: Vec<_> = files
            .map(|file| file.unwrap().file_name().into_string().unwrap())
            .collect();
        names.sort();
        names
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

const KICK: &[u8] = b"the bytes of a kick";
const SNARE: &[u8] = b"the bytes of a snare, a little longer";

/// A song with these recordings
fn song(sounds: &[(&str, &[u8])]) -> Project {
    let audio: Vec<_> = sounds
        .iter()
        .enumerate()
        .map(|(at, (name, bytes))| {
            serde_json::json!({
                "id": format!("sound-{at}"), "name": name, "frames": 4, "sampleRate": 48000,
                "channels": 1, "peaks": [1],
                "file": { "sha256": sha256(bytes), "bytes": bytes.len(), "format": "wav" },
            })
        })
        .collect();
    let song = serde_json::json!({
        "schemaVersion": 2, "projectId": "song", "title": "Ääni", "revisionId": 0, "ppq": 480,
        "durationTicks": 7680, "tempoMap": [{ "startTick": 0, "bpm": 120 }],
        "meterMap": [{ "startTick": 0, "numerator": 4, "denominator": 4 }],
        "key": { "root": 0, "mode": "minor" }, "tracks": [], "patterns": [], "clips": [],
        "sections": [], "harmony": [], "audio": audio,
    });
    aeon_project::validate(&song).unwrap()
}

fn time() -> jiff::civil::DateTime {
    jiff::civil::date(2027, 1, 1).at(12, 30, 20, 0)
}

fn sounds_in(path: &Path) -> Vec<Vec<u8>> {
    let mut sounds = Vec::new();
    let take = |_: &str, bytes| {
        sounds.push(bytes);
        Ok(())
    };
    open(path).ok().unwrap().0.sounds(|_| true, take).unwrap();
    sounds
}

#[test]
fn an_archive_holds_the_song_and_each_sound_once() {
    let project = song(&[
        ("Kick", KICK),
        ("kick", SNARE),
        ("Same", KICK),
        ("../?", b"x"),
    ]);
    let find = |file: &aeon_project::SoundFile| {
        let all: [&[u8]; 3] = [KICK, SNARE, b"another"];
        let found = all.iter().find(|bytes| sha256(bytes) == file.sha256);
        // The last one is damaged.
        Some(found.map_or(b"y".to_vec(), |bytes| bytes.to_vec()))
    };
    let (archive, missing) = pack(&project, find, Vec::new(), time()).unwrap();
    assert_eq!(missing, ["../?"]);
    let mut file = read(Cursor::new(&archive), |error| error.to_string())
        .ok()
        .unwrap();
    assert_eq!(file.project, project);
    let mut sounds = Vec::new();
    let take = |_: &str, bytes| {
        sounds.push(bytes);
        Ok(())
    };
    file.sounds(|_| true, take).unwrap();
    assert_eq!(sounds, [KICK, SNARE]);
    let has = |name: &[u8]| archive.windows(name.len()).any(|part| part == name);
    assert!(has(b"audio/Kick.wav") && has(b"audio/kick 2.wav") && !has(b"Same"));
}

#[test]
fn a_song_is_saved_with_the_sounds_of_the_cache_and_of_its_file() {
    let folder = Folder::new("sounds");
    let kept = Sounds::new(&folder.0.join("app"));
    let project = song(&[("Kick", KICK), ("Snare", SNARE)]);
    let (first, second) = (folder.0.join("a.aeon"), folder.0.join("b.aeon"));
    kept.put(KICK).unwrap();
    let saved = save(&project, &first, None, Some(&kept), None).unwrap();
    assert_eq!(saved.missing, ["Snare"]);
    kept.put(SNARE).unwrap();
    let saved = save(&project, &first, Some(saved.stamp), Some(&kept), None).unwrap();
    assert!(saved.missing.is_empty());
    assert_eq!(open(&first).ok().unwrap().1, saved.stamp);
    assert_eq!(sounds_in(&first), [KICK, SNARE]);
    // Without the cache, the sounds come from the file that the song was in, also from itself.
    assert!(
        save(&project, &second, None, None, Some(&first))
            .unwrap()
            .missing
            .is_empty()
    );
    save(&project, &first, None, None, Some(&first)).unwrap();
    assert_eq!(sounds_in(&first), [KICK, SNARE]);
    assert_eq!(sounds_in(&second), [KICK, SNARE]);
}

#[test]
fn a_file_that_something_else_changed_is_left_alone() {
    let folder = Folder::new("changed");
    let path = folder.0.join("Song.aeon");
    let project = song(&[]);
    let stamp = save(&project, &path, None, None, None).unwrap().stamp;
    fs::write(&path, "from elsewhere").unwrap();
    let again = |stamp| save(&project, &path, stamp, None, None);
    assert_eq!(again(Some(stamp)).unwrap_err(), Problem::Changed);
    assert_eq!(fs::read(&path).unwrap(), b"from elsewhere");
    let mut rights = fs::metadata(&path).unwrap().permissions();
    rights.set_readonly(true);
    fs::set_permissions(&path, rights).unwrap();
    assert_eq!(again(None).unwrap_err(), Problem::ReadOnly);
    fs::remove_file(&path).unwrap();
    assert_eq!(again(Some(stamp)).unwrap_err(), Problem::Gone);
    let nowhere = folder.0.join("gone/Song.aeon");
    let problem = save(&project, &nowhere, None, None, None).unwrap_err();
    let why = "The folder of Song.aeon cannot be found.";
    assert_eq!(problem, Problem::Because(why.into()));
    assert!(folder.names().is_empty());
}

#[test]
fn saving_that_ends_at_any_step_leaves_the_old_file_whole() {
    /// A disk with room for so many bytes
    struct Full(File, usize);
    impl Write for Full {
        fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
            let size = bytes.len().min(self.1);
            if size == 0 && !bytes.is_empty() {
                return Err(io::ErrorKind::StorageFull.into());
            }
            self.1 -= size;
            self.0.write(&bytes[..size])
        }
        fn flush(&mut self) -> io::Result<()> {
            self.0.flush()
        }
    }
    let folder = Folder::new("steps");
    let path = folder.0.join("Song.aeon");
    let project = song(&[("Kick", KICK)]);
    let whole = pack(&project, |_| Some(KICK.to_vec()), Vec::new(), time());
    let size = whole.unwrap().0.len();
    let old = b"the old file";
    for room in 0..=size {
        fs::write(&path, old).unwrap();
        let result = swap(
            &path,
            |file| {
                let out = Full(file, room);
                let (out, _) = pack(&project, |_| Some(KICK.to_vec()), out, time())?;
                // While it is written, the old one is there.
                assert_eq!(fs::read(&path)?, old);
                Ok((out.0, ()))
            },
            || Ok(()),
        );
        assert_eq!(result.is_ok(), room == size, "{room}");
        assert_eq!(folder.names(), ["Song.aeon"]);
        assert_eq!(fs::read(&path).unwrap() == old, room < size);
    }
    assert_eq!(open(&path).ok().unwrap().0.project, project);
}

#[test]
fn sounds_are_kept_by_their_hash_and_cleared_when_unused() {
    let folder = Folder::new("cache");
    let (app, path) = (folder.0.join("app"), folder.0.join("Song.aeon"));
    let kept = Sounds::new(&app);
    let project = song(&[("Kick", KICK), ("Snare", SNARE)]);
    let find = |file: &aeon_project::SoundFile| (file.bytes == 19).then(|| KICK.to_vec());
    let (archive, _) = pack(&project, find, Vec::new(), time()).unwrap();
    fs::write(&path, archive).unwrap();
    let missing = kept.keep(&mut open(&path).ok().unwrap().0).unwrap();
    assert_eq!(missing, ["Snare"]);
    assert_eq!(kept.get(&sha256(KICK)).unwrap(), KICK);
    // The user points to files, and only the bytes count.
    let (right, wrong) = (folder.0.join("any name"), folder.0.join("Snare.wav"));
    fs::write(&wrong, vec![0; SNARE.len()]).unwrap();
    fs::write(&right, SNARE).unwrap();
    assert_eq!(
        kept.find(&project, std::slice::from_ref(&wrong)).unwrap(),
        ["Snare"]
    );
    assert!(kept.find(&project, &[wrong, right]).unwrap().is_empty());
    // A file that was damaged on the disk is no sound any more, and is replaced.
    let file = app.join("sounds").join(sha256(KICK));
    fs::write(&file, "damaged").unwrap();
    assert!(kept.get(&sha256(KICK)).is_none());
    kept.put(KICK).unwrap();
    assert!(kept.get(&sha256(KICK)).is_some());
    assert!(kept.get("../../Song.aeon").is_none());

    let day = Duration::from_secs(24 * 60 * 60);
    kept.sweep(SystemTime::now() + 29 * day);
    assert!(kept.missing(&project).is_empty());
    kept.sweep(SystemTime::now() + 31 * day);
    assert_eq!(kept.missing(&project), ["Kick", "Snare"]);
}

#[test]
fn a_song_is_offered_only_after_its_run_has_ended() {
    let folder = Folder::new("recovery");
    let path = folder.0.join("Song.aeon");
    let project = song(&[]);
    let stamp = save(&project, &path, None, None, None).unwrap().stamp;
    let home = Home { path, stamp };
    let run = Recovery::start(&folder.0).unwrap();
    run.write(&project, Some(&home)).unwrap();
    assert!(left(&folder.0).is_empty());
    drop(run);
    let mut songs = left(&folder.0);
    assert_eq!(songs.len(), 1);
    assert!(songs[0].project == project && songs[0].home == Some(home));
    songs.remove(0).discard();
    assert!(left(&folder.0).is_empty());

    // What was cleared or came too late is not there.
    let run = Recovery::start(&folder.0).unwrap();
    run.write(&project, None).unwrap();
    run.clear();
    run.close();
    run.write(&project, None).unwrap();
    drop(run);
    assert!(left(&folder.0).is_empty());
    assert_eq!(fs::read_dir(folder.0.join("recovery")).unwrap().count(), 0);

    // A copy that cannot be read stays where it is.
    let run = Recovery::start(&folder.0).unwrap();
    run.write(&project, None).unwrap();
    drop(run);
    let place = fs::read_dir(folder.0.join("recovery")).unwrap().next();
    let file = place.unwrap().unwrap().path().join("song.json");
    fs::write(&file, "{").unwrap();
    assert!(left(&folder.0).is_empty());
    assert!(file.exists());
}

#[test]
fn a_file_gets_its_ending_but_not_the_place_of_another_one() {
    let folder = Folder::new("ending");
    let place = |name: &str| with_ending(folder.0.join(name), "aeon");
    assert_eq!(place("a.AEON"), Ok(folder.0.join("a.AEON")));
    assert_eq!(place("No. 1"), Ok(folder.0.join("No. 1.aeon")));
    fs::write(folder.0.join("b.aeon"), "").unwrap();
    assert!(place("b").unwrap_err().contains("b.aeon"));
    assert!(place("b.aeon").is_ok());
}
