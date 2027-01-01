//! Plays into a device that is not there, whose plug can be pulled

use crate::callback::Callback;
use crate::control::{Control, Request};
use crate::device::{Backend, DeviceInfo, Report, Start, Trouble};
use crate::shared::Shared;
use crate::sound::{Notice, Sound};
use aeon_play::Range;
use aeon_project::Project;
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::{Cell, RefCell};
use std::rc::Rc;
use std::sync::Arc;
use std::sync::mpsc::Receiver;
use std::time::{Duration, Instant};

const SONG: &str = include_str!("../../../native/crates/aeon-play/tests/mixer-song.json");
/// Frames of a buffer of the device, which are no whole blocks
const BUFFER: usize = 500;

thread_local! {
    /// Counts what is allocated and freed while it is not negative
    static COUNT: Cell<i64> = const { Cell::new(-1) };
}

struct Counting;

fn count() {
    COUNT.with(|count| {
        if count.get() >= 0 {
            count.set(count.get() + 1);
        }
    });
}

// SAFETY: it passes everything on to the allocator of the system.
unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        count();
        unsafe { System.alloc(layout) }
    }
    unsafe fn dealloc(&self, place: *mut u8, layout: Layout) {
        count();
        unsafe { System.dealloc(place, layout) }
    }
}

#[global_allocator]
static ALLOCATOR: Counting = Counting;

#[derive(Default)]
struct Room {
    outputs: Vec<DeviceInfo>,
    rate: f64,
    channels: usize,
    callback: Option<(Callback, Report)>,
    /// How often a device was opened, and through which it was last
    opened: usize,
    last: String,
    resting: bool,
}

#[derive(Clone)]
struct Fake(Rc<RefCell<Room>>);

/// Closes the device when it is dropped
struct FakeStream(Rc<RefCell<Room>>);

impl Drop for FakeStream {
    fn drop(&mut self) {
        let callback = self.0.borrow_mut().callback.take();
        drop(callback);
    }
}

impl Backend for Fake {
    type Stream = FakeStream;

    fn outputs(&self) -> Vec<DeviceInfo> {
        self.0.borrow().outputs.clone()
    }

    fn default_output(&self) -> Option<DeviceInfo> {
        self.0.borrow().outputs.first().cloned()
    }

    fn open(
        &self,
        id: Option<&str>,
        start: Start,
        report: Report,
        _: Arc<Shared>,
    ) -> Result<(FakeStream, f64), String> {
        let mut room = self.0.borrow_mut();
        assert!(room.callback.is_none(), "the device before is still open");
        let found = match id {
            Some(id) => room.outputs.iter().find(|x| x.id == id),
            None => room.outputs.first(),
        };
        room.last = found.ok_or("nothing there")?.id.clone();
        room.opened += 1;
        room.resting = false;
        let (rate, channels) = (room.rate, room.channels);
        room.callback = Some((start(rate, channels), report));
        Ok((FakeStream(self.0.clone()), rate))
    }

    fn rest(&self, _: &FakeStream, rest: bool) -> Result<(), String> {
        self.0.borrow_mut().resting = rest;
        Ok(())
    }
}

struct Studio {
    room: Rc<RefCell<Room>>,
    sound: Sound,
    control: Control<Fake>,
    requests: Receiver<Request>,
    now: Instant,
    project: Project,
}

fn device(id: &str) -> DeviceInfo {
    DeviceInfo {
        id: id.into(),
        name: format!("The {id}"),
    }
}

impl Studio {
    fn new() -> Self {
        let room = Rc::new(RefCell::new(Room {
            outputs: vec![device("speaker"), device("headphones")],
            rate: 48_000.0,
            channels: 2,
            ..Room::default()
        }));
        let (sound, control, requests) = Sound::parts(Fake(room.clone()));
        let mut studio = Self {
            room,
            sound,
            control,
            requests,
            now: Instant::now(),
            project: aeon_project::parse(SONG).unwrap(),
        };
        studio.send_song();
        studio
    }

    fn send_song(&mut self) {
        let range = Range {
            start: 0,
            end: self.project.duration_ticks,
            repeat: false,
        };
        self.sound.set_song(Arc::new(self.project.clone()), range);
    }

    fn work(&mut self) {
        self.control.work(self.requests.try_iter(), self.now);
    }

    /// Let the device play so many buffers.
    fn hear(&mut self, buffers: usize) -> Vec<f32> {
        let mut heard = Vec::new();
        for _ in 0..buffers {
            self.work();
            let mut room = self.room.borrow_mut();
            self.now += Duration::from_secs_f64(BUFFER as f64 / room.rate);
            let (channels, resting) = (room.channels, room.resting);
            if let Some((callback, _)) = room.callback.as_mut().filter(|_| !resting) {
                let mut buffer = vec![9.0; BUFFER * channels];
                callback.fill(&mut buffer, 0.01);
                heard.extend(buffer);
            }
        }
        self.work();
        heard
    }

    fn trouble(&mut self, trouble: Trouble) {
        let room = self.room.borrow();
        room.callback.as_ref().unwrap().1.send(trouble).unwrap();
        drop(room);
        self.work();
    }
}

fn loudest(sound: &[f32]) -> f32 {
    sound.iter().fold(0.0, |peak, x| peak.max(x.abs()))
}

#[test]
fn it_plays_moves_and_stops() {
    let mut studio = Studio::new();
    studio.work();
    assert_eq!(studio.room.borrow().opened, 0, "nothing plays yet");
    studio.sound.play(480);
    // What was asked for shows at once.
    let status = studio.sound.status();
    assert!(status.playing && status.tick == 480.0);
    assert!(loudest(&studio.hear(96)) > 0.1);
    let status = studio.sound.status();
    // One second, less the lead, the limiter and the way through the device
    let ticks = 480.0 + 127.0 / 60.0 * 480.0;
    assert!(status.playing && (ticks - 120.0..ticks).contains(&status.tick));
    assert!(studio.sound.meter(0) > 0.1 && studio.sound.master() > 0.1);
    assert_eq!(studio.sound.meter(0), 0.0, "the last call took it");

    studio.sound.seek(7200);
    assert_eq!(studio.sound.status().tick, 7200.0);
    studio.hear(20);
    assert!((7200.0..7500.0).contains(&studio.sound.status().tick));
    studio.sound.stop();
    assert!(!studio.sound.status().playing);
    studio.hear(5);
    assert!(!studio.sound.status().playing && !studio.sound.status().ended);
    assert_eq!(loudest(&studio.hear(5)), 0.0);

    studio.sound.play(studio.project.duration_ticks - 480);
    studio.hear(150);
    let status = studio.sound.status();
    assert!(status.ended && !status.playing);
}

#[test]
fn it_counts_the_passes_of_a_loop() {
    let mut studio = Studio::new();
    let range = Range {
        start: 0,
        end: 480,
        repeat: true,
    };
    let project = Arc::new(studio.project.clone());
    studio.sound.set_song(project, range);
    studio.sound.play(0);
    studio.hear(20);
    assert_eq!(studio.sound.status().cycle, 0);
    // A pass is a beat of 0.47 seconds.
    studio.hear(75);
    let status = studio.sound.status();
    assert!((1..=2).contains(&status.cycle), "{}", status.cycle);
    assert!(status.tick < 480.0);
}

#[test]
fn it_pauses_and_goes_on() {
    let mut studio = Studio::new();
    studio.sound.play(0);
    studio.hear(50);
    studio.sound.pause();
    assert!(studio.sound.status().paused);
    studio.hear(5);
    let place = studio.sound.status().tick;
    assert_eq!(loudest(&studio.hear(50)), 0.0);
    let status = studio.sound.status();
    assert!(status.playing && status.paused && status.tick == place);
    // The device rests, and another one that opens in between is paused too.
    studio.now += Duration::from_secs(6);
    studio.work();
    assert!(studio.room.borrow().resting);
    studio.room.borrow_mut().rate = 44_100.0;
    studio.trouble(Trouble::Changed);
    studio.hear(5);
    assert!(studio.sound.status().paused);
    assert_eq!(loudest(&studio.hear(20)), 0.0);
    studio.sound.resume();
    assert!(loudest(&studio.hear(50)) > 0.1);
    let status = studio.sound.status();
    assert!(!status.paused && status.tick > place);
}

#[test]
fn the_output_is_measured_from_each_start() {
    let mut studio = Studio::new();
    studio.sound.play(0);
    assert_eq!(studio.sound.reading(), None);
    studio.hear(96);
    let reading = studio.sound.reading().unwrap();
    assert!((-60.0..0.0).contains(&reading.short_term));
    assert!((-20.0..=0.0).contains(&reading.reduction));
    studio.sound.play(0);
    studio.hear(1);
    assert_eq!(studio.sound.reading(), None);
}

#[test]
fn a_song_changes_while_it_plays() {
    let mut studio = Studio::new();
    studio.sound.play(0);
    assert!(loudest(&studio.hear(50)) > 0.1);
    // A knob that turns faster than the device asks for sound
    for step in (0..200).rev() {
        studio.project.master_gain = Some(f64::from(step) / 200.0);
        studio.send_song();
        studio.work();
    }
    // The newest one arrives all the same.
    studio.hear(20);
    assert!(loudest(&studio.hear(20)) < 1e-6);
    assert!(studio.sound.status().playing);
    assert_eq!(studio.room.borrow().opened, 1);
}

#[test]
fn it_stops_when_the_plug_is_pulled() {
    let mut studio = Studio::new();
    studio.sound.set_output(Some("headphones".into()));
    studio.sound.play(0);
    studio.hear(50);
    assert_eq!(studio.room.borrow().last, "headphones");
    studio.room.borrow_mut().outputs.pop();
    studio.trouble(Trouble::Gone);
    assert!(!studio.sound.status().playing);
    assert!(studio.sound.device().is_none());
    let notice = Notice::Unplugged {
        device: "The headphones".into(),
        played: true,
    };
    assert_eq!(studio.sound.notices(), [notice]);
    assert!(studio.room.borrow().callback.is_none());

    // The next start takes what there is, and the one after the chosen device again.
    studio.sound.play(0);
    assert!(loudest(&studio.hear(50)) > 0.1);
    assert_eq!(studio.room.borrow().last, "speaker");
    studio.sound.stop();
    studio.hear(5);
    studio.room.borrow_mut().outputs.push(device("headphones"));
    studio.sound.play(960);
    assert!(loudest(&studio.hear(50)) > 0.1);
    assert_eq!(studio.room.borrow().last, "headphones");
    assert!(studio.sound.status().tick > 960.0);
}

#[test]
fn it_goes_on_when_the_system_chooses_another_device() {
    let mut studio = Studio::new();
    studio.sound.play(0);
    studio.hear(50);
    let place = studio.sound.status().tick;
    studio.room.borrow_mut().outputs.reverse();
    studio.trouble(Trouble::Moved);
    assert!(loudest(&studio.hear(50)) > 0.1);
    assert_eq!(studio.room.borrow().last, "headphones");
    assert!(studio.sound.status().playing && studio.sound.status().tick > place);
    assert!(studio.sound.notices().is_empty());

    // Where the one before is gone, its sound does not go on in the room.
    studio.room.borrow_mut().outputs.remove(0);
    studio.trouble(Trouble::Moved);
    assert!(!studio.sound.status().playing);
    assert_eq!(studio.sound.notices().len(), 1);
}

#[test]
fn it_follows_another_sample_rate() {
    let mut studio = Studio::new();
    studio.sound.play(0);
    studio.hear(50);
    let place = studio.sound.status().tick;
    studio.room.borrow_mut().rate = 96_000.0;
    studio.trouble(Trouble::Changed);
    assert!((studio.sound.status().tick - place).abs() < 60.0);
    // One second
    studio.hear(192);
    let moved = studio.sound.status().tick - place;
    assert!((900.0..1020.0).contains(&moved), "{moved}");
    assert_eq!(studio.sound.device().unwrap().1, 96_000.0);
}

#[test]
fn it_says_when_there_is_no_device() {
    let mut studio = Studio::new();
    studio.room.borrow_mut().outputs.clear();
    studio.sound.play(0);
    studio.work();
    assert!(!studio.sound.status().playing);
    let notices = studio.sound.notices();
    assert!(matches!(&notices[..], [Notice::Silent { .. }]));
}

#[test]
fn it_opens_a_device_again_that_went_quiet() {
    let mut studio = Studio::new();
    studio.sound.play(0);
    studio.hear(50);
    studio.now += Duration::from_millis(900);
    studio.work();
    assert_eq!(studio.room.borrow().opened, 1);
    studio.now += Duration::from_millis(200);
    studio.work();
    assert_eq!(studio.room.borrow().opened, 2);
    assert!(loudest(&studio.hear(50)) > 0.1);
}

#[test]
fn the_device_rests_while_nothing_plays() {
    let mut studio = Studio::new();
    studio.sound.play(0);
    studio.hear(50);
    studio.sound.stop();
    studio.hear(50);
    assert!(!studio.room.borrow().resting);
    studio.now += Duration::from_secs(6);
    studio.work();
    assert!(studio.room.borrow().resting);
    studio.project.tracks[0].gain = 0.5;
    studio.send_song();
    studio.sound.play(0);
    assert!(loudest(&studio.hear(50)) > 0.1);
    assert!(!studio.room.borrow().resting);
    assert_eq!(studio.room.borrow().opened, 1);
}

#[test]
fn devices_with_other_channels_play_too() {
    for channels in [1, 6] {
        let mut studio = Studio::new();
        studio.room.borrow_mut().channels = channels;
        studio.sound.play(0);
        let heard = studio.hear(50);
        assert!(loudest(&heard) > 0.1);
        let rest = heard
            .chunks(channels)
            .flat_map(|x| x.get(2..).unwrap_or(&[]));
        assert!(rest.into_iter().all(|x| *x == 0.0));
    }
}

#[test]
fn the_audio_thread_allocates_nothing() {
    let mut studio = Studio::new();
    studio.sound.play(0);
    studio.hear(20);
    let mut buffer = vec![0.0; BUFFER * 2];
    for step in 0..60 {
        studio.project.tracks[1].gain = f64::from(step) / 60.0;
        // A change that cannot glide
        studio.project.tracks[2].effects.clear();
        studio.send_song();
        match step {
            20 => studio.sound.seek(960),
            40 => studio.sound.stop(),
            50 => studio.sound.play(0),
            _ => {}
        }
        studio.work();
        let mut room = studio.room.borrow_mut();
        let (callback, _) = room.callback.as_mut().unwrap();
        COUNT.set(0);
        callback.fill(&mut buffer, 0.01);
        assert_eq!(COUNT.replace(-1), 0, "buffer {step}");
    }
}

#[test]
fn the_thread_of_the_sound_ends_with_it() {
    let (ended, wait) = std::sync::mpsc::channel();
    let thread = std::thread::spawn(move || {
        let fake = Fake(Rc::default());
        let (sound, mut control, requests) = Sound::parts(fake);
        drop(sound);
        control.work(requests.iter(), Instant::now());
        ended.send(()).unwrap();
    });
    wait.recv_timeout(Duration::from_secs(5)).unwrap();
    thread.join().unwrap();
}
