//! Opening and saving, and the questions before a song with changes is left

use super::Workspace;
use crate::save::folder;
use crate::session::Session;
use crate::songs::{Origin, Song};
use aeon_files::{Home, Problem, shown, with_ending};
use gpui_kit::*;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

/// How often the changes of a song go into its copy, which is what a crash can cost
const COPY: Duration = Duration::from_secs(2);

/// What happens once the song that is open may go
pub enum Next {
    Close,
    Show(Box<Song>),
    Quit,
}

/// A song on its way to the disk
pub struct Writing {
    next: Option<Next>,
    _task: Task<()>,
}

/// An answer of a dialog for files of the system
type Chosen<T> = Result<Result<Option<T>>, futures::channel::oneshot::Canceled>;

impl Workspace {
    fn say(&self, message: String, cx: &mut Context<Self>) {
        self.act(cx, |session| session.message = Some(message));
    }

    /// The name of the song and the mark for its changes on the window
    pub(super) fn name_window(&mut self, window: &mut Window, cx: &App) {
        let session = self.session.read(cx);
        let file = session.file().map(|home| home.path.clone());
        let name = match (session.song(), &file) {
            (_, Some(path)) => shown(path),
            (Some(song), None) => song.project.title.clone(),
            (None, None) => "AeonTune".into(),
        };
        let named = (name, session.is_edited());
        if named != self.named {
            window.set_window_title(&named.0);
            window.set_window_edited(named.1);
            window.set_document_path(file.as_deref());
            self.named = named;
        }
    }

    /// Keep a copy of the changes for after a crash.
    pub(super) fn keep_copies(session: &Entity<Session>, cx: &mut Context<Self>) {
        let session = session.downgrade();
        cx.spawn(async move |_, cx| {
            loop {
                cx.background_executor().timer(COPY).await;
                let Ok(due) = session.update(cx, |session, _| session.copy_due()) else {
                    break;
                };
                let Some((recovery, project, home)) = due else {
                    continue;
                };
                let write = move || recovery.write(&project, home.as_ref());
                let written = cx.background_spawn(async move { write() }).await;
                if let Err(error) = written {
                    let _ = session.update(cx, |session, cx| {
                        session.copy_failed(Some(&error));
                        cx.notify();
                    });
                }
            }
        })
        .detach();
    }

    /// Wait for a dialog of the system. There is one at a time.
    fn ask<T: 'static>(
        &mut self,
        answer: impl Future<Output = T> + 'static,
        then: impl FnOnce(&mut Self, T, &mut Window, &mut Context<Self>) + 'static,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        self.asking = Some(cx.spawn_in(window, async move |this, cx| {
            let answer = answer.await;
            // The window may be gone by now.
            let _ = this.update_in(cx, |this, window, cx| {
                this.asking = None;
                then(this, answer, window, cx);
                cx.notify();
            });
        }));
    }

    /// What was chosen, if anything was
    fn chosen<T>(&self, answer: Chosen<T>, cx: &mut Context<Self>) -> Option<T> {
        match answer {
            Ok(Ok(chosen)) => chosen,
            Ok(Err(error)) => {
                self.say(format!("No file can be chosen: {error}"), cx);
                None
            }
            Err(_) => None,
        }
    }

    /// Ask for a file and open it.
    pub(super) fn choose_file(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.asking.is_some() {
            return;
        }
        let answer = cx.prompt_for_paths(PathPromptOptions {
            files: true,
            directories: false,
            multiple: false,
            prompt: Some("Open".into()),
        });
        let open = |this: &mut Self,
                    answer: Chosen<Vec<PathBuf>>,
                    window: &mut Window,
                    cx: &mut Context<Self>| {
            if let Some(paths) = this.chosen(answer, cx) {
                this.open_files(&paths, window, cx);
            }
        };
        self.ask(answer, open, window, cx);
    }

    /// Open the first of these files. The song that is open stays until the other one is read, and
    /// where it cannot be read.
    pub fn open_files(&mut self, paths: &[PathBuf], window: &mut Window, cx: &mut Context<Self>) {
        let Some(path) = paths.first().cloned() else {
            return;
        };
        if self.saving.is_some() || self.asking.is_some() {
            self.say("Close the dialog and open the file again.".into(), cx);
            return;
        }
        // A file has one name here, whatever way leads to it.
        let path = path.canonicalize().unwrap_or(path);
        let open = self.session.read(cx).file();
        let known = open.filter(|home| home.path == path).cloned();
        self.read(path, known, Self::leave, window, cx);
    }

    /// Read a file.
    /// @param known The file as the song that is open has it. It is not read again unless it has
    /// changed.
    /// @param then Gets the song
    fn read(
        &mut self,
        path: PathBuf,
        known: Option<Home>,
        then: fn(&mut Self, Next, &mut Window, &mut Context<Self>),
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let sounds = self.session.read(cx).sounds.clone();
        let reading = cx.background_spawn(async move {
            let (mut file, stamp) = aeon_files::open(&path)?;
            let home = Home { path, stamp };
            if known.as_ref() == Some(&home) {
                return Ok(None);
            }
            let missing = match &sounds {
                Some(sounds) => sounds
                    .keep(&mut file)
                    .map_err(|error| format!("{} cannot be read: {error}", shown(&home.path)))?,
                None => Vec::new(),
            };
            let mut song = Song::new(file.project, Origin::File(home));
            song.missing = missing;
            Ok::<_, String>(Some(Box::new(song)))
        });
        self.reading = Some(cx.spawn_in(window, async move |this, cx| {
            let song = reading.await;
            let _ = this.update_in(cx, |this, window, cx| {
                this.reading = None;
                match song {
                    Ok(Some(song)) => then(this, Next::Show(song), window, cx),
                    Ok(None) => cx.notify(),
                    Err(error) => this.say(error, cx),
                }
            });
        }));
        cx.notify();
    }

    /// Open a built-in song, also while a file is being read.
    pub(super) fn open_song(&mut self, index: usize, window: &mut Window, cx: &mut Context<Self>) {
        self.reading = None;
        let song = self.session.read(cx).song();
        if song.is_some_and(|song| song.origin == Origin::BuiltIn(index)) {
            return;
        }
        match Session::example(index) {
            Ok(song) => self.leave(Next::Show(Box::new(song)), window, cx),
            Err(error) => self.say(error, cx),
        }
    }

    pub(super) fn close(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.leave(Next::Close, window, cx);
    }

    pub fn quit(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.leave(Next::Quit, window, cx);
    }

    /// Whether the window can close at once. Otherwise the user is asked, and the app then ends.
    pub fn may_close(&mut self, window: &mut Window, cx: &mut Context<Self>) -> bool {
        let may = self.writing.is_none() && !self.session.read(cx).is_edited();
        if !may {
            self.quit(window, cx);
        }
        may
    }

    /// Leave the song that is open. Changes are saved or given up only as the user says.
    fn leave(&mut self, next: Next, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(writing) = &mut self.writing {
            writing.next = Some(next);
            return;
        }
        if self.asking.is_some() {
            self.say("Answer the question first.".into(), cx);
            return;
        }
        self.act(cx, Session::settle);
        let session = self.session.read(cx);
        let Some(song) = session.song().filter(|song| song.is_edited()) else {
            self.go(next, cx);
            return;
        };
        let question = format!(
            "Do you want to save the changes to “{}”?",
            song.project.title
        );
        let answer = window.prompt(
            PromptLevel::Warning,
            &question,
            Some("Your changes are lost if you do not save them."),
            &[
                PromptButton::ok("Save"),
                PromptButton::new("Don’t Save"),
                PromptButton::cancel("Cancel"),
            ],
            cx,
        );
        let then =
            |this: &mut Self, answer, window: &mut Window, cx: &mut Context<Self>| match answer {
                Ok(0) => this.save(false, Some(next), window, cx),
                Ok(1) => this.go(next, cx),
                _ => {}
            };
        self.ask(answer, then, window, cx);
    }

    fn go(&mut self, next: Next, cx: &mut Context<Self>) {
        match next {
            Next::Close => self.act(cx, Session::close_song),
            Next::Show(song) => self.act(cx, |session| session.show(*song)),
            Next::Quit => {
                self.act(cx, Session::close_song);
                cx.quit();
            }
        }
    }

    /// Save the song in its file, or in one that the user chooses.
    /// @param next What the user wanted to do when they were asked to save
    pub(super) fn save(
        &mut self,
        elsewhere: bool,
        next: Option<Next>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if self.writing.is_some() || self.asking.is_some() {
            return;
        }
        self.act(cx, Session::settle);
        let session = self.session.read(cx);
        let Some(song) = session.song() else { return };
        let home = session.file().cloned();
        if !elsewhere && let Some(Home { path, stamp }) = home {
            self.write(path, Some(stamp), next, window, cx);
            return;
        }
        let (place, name) = match &home {
            Some(Home { path, .. }) => (path.parent().map(Path::to_path_buf), shown(path)),
            None => {
                let name = aeon_play::wav::file_name(&song.project.title, "aeontune");
                (None, format!("{name}.aeon"))
            }
        };
        let answer = cx.prompt_for_new_path(&place.unwrap_or_else(folder), Some(&name));
        let then = |this: &mut Self, answer, window: &mut Window, cx: &mut Context<Self>| {
            let Some(path) = this.chosen(answer, cx) else {
                return;
            };
            match with_ending(path, "aeon") {
                Ok(path) => this.write(path, None, next, window, cx),
                Err(why) => this.say(why, cx),
            }
        };
        self.ask(answer, then, window, cx);
    }

    /// @param known What the file was when it was read or saved last, or nothing for a new place
    fn write(
        &mut self,
        path: PathBuf,
        known: Option<aeon_files::Stamp>,
        next: Option<Next>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let session = self.session.read(cx);
        let Some(song) = session.song() else { return };
        let project = Arc::clone(song.history.current());
        let sounds = session.sounds.clone();
        let from = session.file().map(|home| home.path.clone());
        let written = cx.background_spawn(async move {
            // A link stays a link, and its file is written.
            let path = path.canonicalize().unwrap_or(path);
            let (sounds, from) = (sounds.as_ref(), from.as_deref());
            let saved = aeon_files::save(&project, &path, known, sounds, from);
            (path, project, saved)
        });
        let task = cx.spawn_in(window, async move |this, cx| {
            let (path, project, saved) = written.await;
            let _ = this.update_in(cx, |this, window, cx| {
                let next = this.writing.take().and_then(|writing| writing.next);
                match saved {
                    Ok(saved) => {
                        // The place has its one name only now that there is a file.
                        let path = path.canonicalize().unwrap_or(path);
                        let stamp = saved.stamp;
                        this.act(cx, |session| {
                            session.was_saved(project, Home { path, stamp }, &saved.missing);
                        });
                        if let Some(next) = next {
                            this.leave(next, window, cx);
                        }
                    }
                    Err(problem) => this.not_saved(path, problem, next, window, cx),
                }
                cx.notify();
            });
        });
        self.writing = Some(Writing { next, _task: task });
        cx.notify();
    }

    /// Say why the song is not in its file, and offer what can be done.
    fn not_saved(
        &mut self,
        path: PathBuf,
        problem: Problem,
        next: Option<Next>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let name = shown(&path);
        let again = problem == Problem::Changed;
        let (message, detail) = match problem {
            Problem::Changed => (
                format!("{name} was changed outside AeonTune."),
                "Save your song under another name, or read the file again and lose your changes.",
            ),
            Problem::Gone => (
                format!("{name} was moved or deleted."),
                "Choose where to save your song.",
            ),
            Problem::ReadOnly => (
                format!("{name} is read-only."),
                "Save your song under another name.",
            ),
            Problem::Because(why) => (why, "Your song is not saved. Try another place."),
        };
        let mut answers = vec![PromptButton::ok("Save As…")];
        if again {
            answers.push(PromptButton::new("Read Again"));
        }
        answers.push(PromptButton::cancel("Cancel"));
        let level = PromptLevel::Warning;
        let answer = window.prompt(level, &message, Some(detail), &answers, cx);
        let then = move |this: &mut Self, answer, window: &mut Window, cx: &mut Context<Self>| {
            match answer {
                Ok(0) => this.save(true, next, window, cx),
                Ok(1) if again => {
                    let show = |this: &mut Self, next, _: &mut Window, cx: &mut Context<Self>| {
                        this.go(next, cx);
                    };
                    this.read(path, None, show, window, cx);
                }
                _ => {}
            }
        };
        self.ask(answer, then, window, cx);
    }

    /// Delete a song that a crash left behind, after a question.
    pub(super) fn forget(&mut self, index: usize, window: &mut Window, cx: &mut Context<Self>) {
        let session = self.session.read(cx);
        let Some(song) = session.left.get(index) else {
            return;
        };
        if self.asking.is_some() {
            return;
        }
        let question = format!("Delete the changes to “{}”?", song.project.title);
        let answer = window.prompt(
            PromptLevel::Warning,
            &question,
            Some("They are in no file and cannot be brought back."),
            &[PromptButton::new("Delete"), PromptButton::cancel("Cancel")],
            cx,
        );
        let then = move |this: &mut Self, answer, _: &mut Window, cx: &mut Context<Self>| {
            if answer == Ok(0) {
                this.act(cx, |session| session.left.remove(index).discard());
            }
        };
        self.ask(answer, then, window, cx);
    }

    /// Look for the missing sounds in files that the user chooses.
    pub(super) fn find_sounds(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let session = self.session.read(cx);
        let (Some(song), Some(sounds)) = (session.song(), session.sounds.clone()) else {
            return;
        };
        if self.asking.is_some() {
            return;
        }
        let (project, open) = (song.project.clone(), session.open());
        let answer = cx.prompt_for_paths(PathPromptOptions {
            files: true,
            directories: false,
            multiple: true,
            prompt: Some("Find".into()),
        });
        let then = move |this: &mut Self,
                         answer: Chosen<Vec<PathBuf>>,
                         _: &mut Window,
                         cx: &mut Context<Self>| {
            let Some(paths) = this.chosen(answer, cx) else {
                return;
            };
            let found = cx.background_spawn(async move { sounds.find(&project, &paths) });
            cx.spawn(async move |this, cx| {
                let found = found.await;
                let _ = this.update(cx, |this, cx| {
                    this.act(cx, |session| {
                        if session.open() == open {
                            session.found(found);
                        }
                    });
                });
            })
            .detach();
        };
        self.ask(answer, then, window, cx);
    }

    /// Write the notes of the song as a MIDI file.
    pub(super) fn export_midi(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.asking.is_some() {
            return;
        }
        self.act(cx, Session::settle);
        let session = self.session.read(cx);
        let Some(song) = session.song() else { return };
        let project = song.project.clone();
        let name = aeon_play::wav::file_name(&project.title, "aeontune");
        let place = session.file().and_then(|home| home.path.parent());
        let place = place.map_or_else(folder, Path::to_path_buf);
        let answer = cx.prompt_for_new_path(&place, Some(&format!("{name}.mid")));
        let then = move |this: &mut Self, answer, _: &mut Window, cx: &mut Context<Self>| {
            let Some(path) = this.chosen(answer, cx) else {
                return;
            };
            let written = with_ending(path, "mid").and_then(|path| {
                let file = aeon_project::midi_file(&project);
                write_file(&path, &file)
                    .map(|()| format!("Saved {}.", shown(&path)))
                    .map_err(|error| format!("{} cannot be written: {error}", shown(&path)))
            });
            this.act(cx, |session| match written {
                Ok(news) => (session.message, session.news) = (None, Some(news)),
                Err(why) => session.message = Some(why),
            });
        };
        self.ask(answer, then, window, cx);
    }
}

fn write_file(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let write = |mut file: std::fs::File| {
        file.write_all(bytes)?;
        Ok((file, ()))
    };
    aeon_files::swap(path, write, || Ok(())).map(|_| ())
}
