//! A copy of the open song while it has changes that are not in its file, for after a crash

use crate::project::Stamp;
use crate::save::write_own;
use aeon_project::Project;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, SystemTime};

const LOCK: &str = "lock";
const SONG: &str = "song.json";
/// A folder without a song that is younger may belong to a run that is just starting.
const YOUNG: Duration = Duration::from_secs(60);

/// Where a song belongs
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Home {
    pub path: PathBuf,
    /// What the file was when it was read or saved last
    pub stamp: Stamp,
}

#[derive(Serialize)]
struct Copy<'a> {
    home: Option<&'a Home>,
    project: &'a Project,
}

#[derive(Deserialize)]
struct Found {
    home: Option<Home>,
    project: Value,
}

/// The folder of this run of the app. Each run has its own, and holds a lock in it for as long as
/// it lives, so that another one never takes its song for one that was left behind.
#[derive(Debug)]
pub struct Recovery {
    folder: PathBuf,
    /// Whether a copy is still wanted. A copy is written beside the interface, which may end first.
    open: Mutex<bool>,
    /// Let go by the system also after a crash
    lock: File,
}

fn folders(app: &Path) -> PathBuf {
    app.join("recovery")
}

impl Recovery {
    pub fn start(app: &Path) -> io::Result<Self> {
        let now = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH);
        let name = format!(
            "{}-{}",
            now.unwrap_or_default().as_nanos(),
            std::process::id()
        );
        let folder = folders(app).join(name);
        fs::create_dir_all(&folder)?;
        let lock = File::create(folder.join(LOCK))?;
        lock.try_lock()?;
        Ok(Self {
            folder,
            open: Mutex::new(true),
            lock,
        })
    }

    fn open(&self) -> MutexGuard<'_, bool> {
        self.open.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn write(&self, project: &Project, home: Option<&Home>) -> io::Result<()> {
        let copy = serde_json::to_vec(&Copy { home, project })?;
        let open = self.open();
        if *open {
            write_own(&self.folder.join(SONG), &copy)?;
        }
        Ok(())
    }

    /// The song has no changes any more.
    pub fn clear(&self) {
        let _open = self.open();
        let _ = fs::remove_file(self.folder.join(SONG));
    }

    /// The app ends, and nothing is written any more. A copy that is there stays for the next run.
    pub fn close(&self) {
        let mut open = self.open();
        if *open && !self.folder.join(SONG).exists() {
            let _ = fs::remove_dir_all(&self.folder);
        }
        *open = false;
        let _ = self.lock.unlock();
    }
}

impl Drop for Recovery {
    fn drop(&mut self) {
        self.close();
    }
}

/// A song that a run of the app left behind when it crashed
#[derive(Debug)]
pub struct Left {
    pub project: Project,
    pub home: Option<Home>,
    pub written: Option<SystemTime>,
    folder: PathBuf,
}

impl Left {
    /// Forget the song, once it is kept elsewhere or not wanted.
    pub fn discard(self) {
        let _ = fs::remove_dir_all(&self.folder);
    }
}

/// The songs that were left behind, the last one first
pub fn left(app: &Path) -> Vec<Left> {
    let Ok(runs) = fs::read_dir(folders(app)) else {
        return Vec::new();
    };
    let mut left = Vec::new();
    for folder in runs.flatten().map(|run| run.path()) {
        // A run that lives holds its lock.
        let ended = File::open(folder.join(LOCK)).is_ok_and(|lock| lock.try_lock().is_ok());
        if !ended {
            continue;
        }
        let file = folder.join(SONG);
        let read = || {
            let found: Found = serde_json::from_slice(&fs::read(&file).ok()?).ok()?;
            let project = aeon_project::validate(&found.project).ok()?;
            Some((project, found.home))
        };
        if let Some((project, home)) = read() {
            left.push(Left {
                project,
                home,
                written: fs::metadata(&file).and_then(|x| x.modified()).ok(),
                folder,
            });
        } else if !file.exists() && !is_young(&folder) {
            let _ = fs::remove_dir_all(&folder);
        }
    }
    left.sort_by_key(|song| std::cmp::Reverse(song.written));
    left
}

fn is_young(folder: &Path) -> bool {
    let made = fs::metadata(folder).and_then(|data| data.modified());
    made.is_ok_and(|made| made.elapsed().is_ok_and(|age| age < YOUNG))
}
