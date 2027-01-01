//! Plays a song through a real device and says how much of its time the audio thread needs:
//!
//! `cargo run --release -p aeon-devices --example check -- <project.json> [seconds] [copies] [aloud]`
//!
//! With copies, every track is there that many times. It is silent unless the last word is `aloud`.

use aeon_devices::Sound;
use aeon_play::Range;
use aeon_project::parse;
use std::sync::Arc;
use std::time::Duration;

fn main() {
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    let number = |at: usize, other| {
        arguments
            .get(at)
            .and_then(|x| x.parse().ok())
            .unwrap_or(other)
    };
    let json = std::fs::read_to_string(&arguments[0]).expect("a project.json");
    let mut project = parse(&json).expect("a song");
    let (seconds, copies) = (number(1, 5), number(2, 1));
    let (tracks, clips) = (project.tracks.clone(), project.clips.clone());
    for copy in 1..copies {
        for track in &tracks {
            let mut track = track.clone();
            track.id = format!("{}-{copy}", track.id);
            project.tracks.push(track);
        }
        for clip in &clips {
            let mut clip = clip.clone();
            clip.id = format!("{}-{copy}", clip.id);
            clip.track_id = format!("{}-{copy}", clip.track_id);
            project.clips.push(clip);
        }
    }
    if arguments.last().is_none_or(|last| last != "aloud") {
        project.master_gain = Some(0.0);
    }
    let range = Range {
        start: 0,
        end: project.duration_ticks,
        repeat: true,
    };
    let mut sound = Sound::new();
    sound.look();
    let count = project.tracks.len();
    sound.set_song(Arc::new(project.clone()), range);
    sound.play(0);
    for second in 1..=seconds {
        // A fader that moves, 60 times a second
        for step in 0..60 {
            project.tracks[0].gain = f64::from(step) / 60.0;
            sound.set_song(Arc::new(project.clone()), range);
            std::thread::sleep(Duration::from_micros(16_667));
        }
        let (status, load) = (sound.status(), sound.load());
        println!(
            "{second} s: tick {:.0}, {count} tracks, load {:.0} %, late {}",
            status.tick,
            load.peak * 100.0,
            load.late
        );
    }
    println!(
        "{:?}\n{:?}\n{:?}",
        sound.device(),
        sound.outputs(),
        sound.notices()
    );
}
