//! What the screen holds of the sound. No call waits for the audio thread or for a device.

use crate::control::{Control, Request};
use crate::device::{Backend, DeviceInfo, System};
use crate::shared::{Load, Shared};
use aeon_play::Range;
use aeon_play::loudness::Reading;
use aeon_project::Project;
use std::sync::atomic::Ordering;
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Instant;

/// The longest time that the position is guessed ahead for, in seconds. It covers a few buffers.
const AHEAD: f64 = 0.1;

/// Something that the user has to know
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Notice {
    /// Nothing can be heard.
    Silent { why: String },
    /// A device is gone. If a song played, it stopped.
    Unplugged { device: String, played: bool },
}

/// What changes seldom
#[derive(Default)]
pub(crate) struct Info {
    pub device: Option<DeviceInfo>,
    pub rate: f64,
    pub outputs: Vec<DeviceInfo>,
    pub notices: Vec<Notice>,
}

/// What is heard now
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Status {
    /// Also while it is paused
    pub playing: bool,
    pub paused: bool,
    /// The pass of a loop that is heard. It starts from 0 again after a jump.
    pub cycle: u64,
    /// The tick that is heard, or the last one
    pub tick: f64,
    /// Whether the song ran to its end
    pub ended: bool,
}

pub struct Sound {
    requests: Sender<Request>,
    shared: Arc<Shared>,
    info: Arc<Mutex<Info>>,
    /// How many requests to play, move or stop were made, and what should be heard after them
    asked: u64,
    wanted: Status,
}

impl Default for Sound {
    fn default() -> Self {
        Self::new()
    }
}

impl Sound {
    /// It opens a device when something plays for the first time.
    pub fn new() -> Self {
        let (sound, run) = Self::with(System);
        let thread = std::thread::Builder::new().name("aeontune-sound".into());
        if let Err(error) = thread.spawn(run) {
            sound.info().notices.push(Notice::Silent {
                why: error.to_string(),
            });
        }
        sound
    }

    /// A sound that opens no device and answers as if all that was asked for had just happened. It
    /// is for tests of a screen.
    pub fn unheard() -> Self {
        Self::parts(System).0
    }

    /// The sound and what its thread has to run
    fn with<B: Backend>(backend: B) -> (Self, impl FnOnce()) {
        let (sound, mut control, asked) = Self::parts(backend);
        let run = move || {
            loop {
                let first = match asked.recv_timeout(control.pause()) {
                    Ok(request) => Some(request),
                    Err(RecvTimeoutError::Timeout) => None,
                    Err(RecvTimeoutError::Disconnected) => break,
                };
                control.work(first.into_iter().chain(asked.try_iter()), Instant::now());
            }
        };
        (sound, run)
    }

    pub(crate) fn parts<B: Backend>(backend: B) -> (Self, Control<B>, Receiver<Request>) {
        let (shared, info) = (
            Arc::new(Shared::new()),
            Arc::new(Mutex::new(Info::default())),
        );
        let (requests, asked) = channel();
        let sound = Self {
            requests,
            shared: shared.clone(),
            info: info.clone(),
            asked: 0,
            wanted: Status::default(),
        };
        (sound, Control::new(backend, shared, info), asked)
    }

    fn info(&self) -> std::sync::MutexGuard<'_, Info> {
        self.info.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn ask(&self, request: Request) {
        // The thread ends only with this.
        let _ = self.requests.send(request);
    }

    /// Hear this song from now on, also in the middle of playing.
    pub fn set_song(&self, project: Arc<Project>, range: Range) {
        self.ask(Request::Song(project, range));
    }

    pub fn play(&mut self, tick: u32) {
        self.want(true, tick, Request::Play(tick));
    }

    /// Stand still. `resume` goes on with every note and tail as it was.
    pub fn pause(&mut self) {
        let status = self.status();
        self.want(status.playing, status.tick as u32, Request::Pause);
        self.wanted.paused = status.playing;
    }

    pub fn resume(&mut self) {
        let status = self.status();
        self.want(status.playing, status.tick as u32, Request::Resume);
    }

    /// Move to another place while it plays.
    pub fn seek(&mut self, tick: u32) {
        let Status {
            playing, paused, ..
        } = self.status();
        self.want(playing, tick, Request::Seek(tick));
        self.wanted.paused = paused;
    }

    pub fn stop(&mut self) {
        let tick = self.status().tick as u32;
        self.want(false, tick, Request::Stop);
    }

    fn want(&mut self, playing: bool, tick: u32, request: Request) {
        self.asked += 1;
        self.wanted = Status {
            playing,
            paused: false,
            cycle: 0,
            tick: f64::from(tick),
            ended: false,
        };
        self.ask(request);
    }

    pub fn status(&self) -> Status {
        if self.shared.done.load(Ordering::Acquire) < self.asked {
            return self.wanted;
        }
        let heard = self.shared.heard();
        let since = self.shared.now().saturating_sub(heard.at) as f64 / 1e9;
        let ahead = if heard.playing && !heard.paused && heard.seconds_per_tick > 0.0 {
            since.min(AHEAD) / heard.seconds_per_tick
        } else {
            0.0
        };
        Status {
            playing: heard.playing,
            paused: heard.paused,
            cycle: heard.cycle,
            tick: heard.tick + ahead,
            ended: self.shared.ended.load(Ordering::Relaxed),
        }
    }

    /// The loudest sample of a track or a group since the last call. Groups count on after the
    /// tracks.
    pub fn meter(&self, channel: usize) -> f32 {
        self.shared.meter(channel)
    }

    /// The loudest sample of the output since the last call
    pub fn master(&self) -> f32 {
        self.shared.master()
    }

    /// The loudness of the output and the work of its limiter, once it has played for a moment
    pub fn reading(&self) -> Option<Reading> {
        self.shared.reading()
    }

    pub fn load(&self) -> Load {
        self.shared.load()
    }

    /// Play through the device with this ID, or without one through the one that the system uses.
    pub fn set_output(&self, id: Option<String>) {
        self.ask(Request::Output(id));
    }

    /// Look for devices. `outputs` has them soon after.
    pub fn look(&self) {
        self.ask(Request::Look);
    }

    pub fn outputs(&self) -> Vec<DeviceInfo> {
        self.info().outputs.clone()
    }

    /// The device that plays and its sample rate
    pub fn device(&self) -> Option<(DeviceInfo, f64)> {
        let info = self.info();
        Some((info.device.clone()?, info.rate))
    }

    /// What happened since the last call
    pub fn notices(&self) -> Vec<Notice> {
        std::mem::take(&mut self.info().notices)
    }
}
