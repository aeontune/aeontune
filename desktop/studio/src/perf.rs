//! Measures how smoothly the interface draws, and makes a video of it.
//!
//! A video that is taken while the interface runs would slow it down. So there are two runs:
//!
//! - `AEONTUNE_PERF=live AEONTUNE_PERF_LOG=<file>` moves through the song on the clock, writes down
//!   when each frame began and what it cost, and prints the sums.
//! - `AEONTUNE_PERF=replay` with the same file draws the frames of that run again, one for each
//!   frame of the video, and sends them to ffmpeg (`AEONTUNE_PERF_VIDEO=<file.mp4>`). A frame that
//!   was late in the live run stays as long in the video. The numbers are those of the live run.

use crate::demo::{BARS, TRACKS};
use crate::studio::{ROW, Studio};
use gpui_kit::*;
use std::io::Write;
use std::process::{Child, Command, Stdio};
use std::time::Instant;

const SECONDS: f32 = 24.0;
const VIDEO_RATE: usize = 60;
/// Frames at the start that open the window and fill the caches
const WARM: usize = 30;

#[derive(Clone, Copy)]
struct Sample {
    /// Seconds from the start of the run
    at: f32,
    /// Milliseconds since the frame before
    between: f32,
    /// Milliseconds that the main thread computed for the frame. Waiting for the display is none.
    work: f32,
    clips: usize,
}

enum Mode {
    Live,
    Replay {
        encoder: Option<Child>,
        frame: usize,
    },
}

pub struct Perf {
    mode: Mode,
    warm: usize,
    started: Option<Instant>,
    last: Instant,
    /// Seconds that the thread had computed at the start of the last frame
    cpu: f64,
    samples: Vec<Sample>,
    /// Samples that the display shows
    shown: usize,
    now: f32,
}

fn variable(name: &str) -> String {
    std::env::var(name).unwrap_or_else(|_| panic!("{name} is not set"))
}

impl Perf {
    pub fn asked() -> Option<Self> {
        let (mode, samples) = match std::env::var("AEONTUNE_PERF").ok()?.as_str() {
            "live" => (Mode::Live, Vec::new()),
            "replay" => {
                let log = std::fs::read_to_string(variable("AEONTUNE_PERF_LOG")).expect("the log");
                let samples = log
                    .lines()
                    .map(|line| {
                        let field: Vec<f32> = line.split(',').flat_map(str::parse).collect();
                        Sample {
                            at: field[0],
                            between: field[1],
                            work: field[2],
                            clips: field[3] as usize,
                        }
                    })
                    .collect();
                let mode = Mode::Replay {
                    encoder: None,
                    frame: 0,
                };
                (mode, samples)
            }
            other => panic!("AEONTUNE_PERF is live or replay and not {other}"),
        };
        Some(Self {
            mode,
            warm: 0,
            started: None,
            last: Instant::now(),
            cpu: 0.0,
            samples,
            shown: 0,
            now: 0.0,
        })
    }
}

/// The time that this thread has computed, without the time that it waited
fn thread_seconds() -> f64 {
    let mut time = libc::timespec {
        tv_sec: 0,
        tv_nsec: 0,
    };
    // SAFETY: `time` is a valid place for the answer.
    let failed = unsafe { libc::clock_gettime(libc::CLOCK_THREAD_CPUTIME_ID, &mut time) };
    assert_eq!(failed, 0, "the clock of the thread can be read");
    time.tv_sec as f64 + time.tv_nsec as f64 / 1e9
}

fn blend(from: f32, to: f32, share: f32) -> f32 {
    let share = share.clamp(0.0, 1.0);
    from + (to - from) * share * share * (3.0 - 2.0 * share)
}

fn act(at: f32) -> &'static str {
    match at {
        0.0..5.0 => "Scrolling across the song and down the tracks",
        5.0..8.0 => "Zooming out",
        8.0..11.0 => "Scrolling 128 tracks with the song zoomed out",
        11.0..15.0 => "Zooming in and out again",
        15.0..19.0 => "Dragging a clip, with the piano roll",
        _ => "Turning 12 knobs and changing programs",
    }
}

/// Dark from the end of the zooming, and light again for the last seconds
fn is_dark(at: f32) -> bool {
    (9.5..21.5).contains(&at)
}

/// Where everything is at a time of the run
fn place(studio: &mut Studio, at: f32) {
    // The bar in the middle of the view once the scrolling ends
    const MIDDLE: f32 = 110.5;
    const HALF: f32 = 630.0;
    studio.zoom = match at {
        0.0..5.0 => 60.0,
        5.0..11.0 => 60.0 * (9.0_f32 / 60.0).powf(blend(0.0, 1.0, (at - 5.0) / 3.0)),
        11.0..13.0 => 9.0 * (400.0_f32 / 9.0).powf(blend(0.0, 1.0, (at - 11.0) / 2.0)),
        _ => 400.0 * (60.0_f32 / 400.0).powf(blend(0.0, 1.0, (at - 13.0) / 2.0)),
    };
    studio.scroll.x = if at < 5.0 {
        at * 1200.0
    } else {
        (MIDDLE * studio.zoom - HALF).clamp(0.0, BARS as f32 * studio.zoom)
    };
    studio.scroll.y = match at {
        0.0..5.0 => at * 300.0,
        5.0..8.0 => 1500.0,
        _ => blend(1500.0, 4200.0, (at - 8.0) / 3.0),
    };
    if (15.0..19.0).contains(&at) {
        let turn = (at - 15.0) * std::f32::consts::PI;
        let row = ((studio.scroll.y / ROW) as usize + 6).min(TRACKS - 5);
        let id = *studio.held.get_or_insert_with(|| {
            let near = |clip: &&std::rc::Rc<crate::demo::Clip>| {
                clip.track == row && clip.bar >= MIDDLE - 6.0
            };
            studio.clips.iter().find(near).map_or(0, |clip| clip.id)
        });
        studio.selected = id;
        let track = row as f32 + (turn * 0.5).sin() * 4.0;
        studio.move_clip(id, MIDDLE - 2.0 + turn.cos() * 7.0, track.round() as usize);
    }
    if at >= 19.0 {
        for (index, knob) in studio.knobs.iter_mut().enumerate() {
            *knob = 0.5 + 0.48 * ((at - 19.0) * 3.0 + index as f32 * 0.5).sin();
        }
        studio.program = ((at - 19.0) * 3.0) as usize % 6;
    }
}

fn sum_up(name: &str, mut values: Vec<f32>) {
    values.sort_by(f32::total_cmp);
    let at = |share: f32| values[((values.len() - 1) as f32 * share) as usize];
    println!(
        "{name}: median {:.2} ms, 95 % {:.2}, 99 % {:.2}, longest {:.2}",
        at(0.5),
        at(0.95),
        at(0.99),
        at(1.0)
    );
}

fn finish(samples: &[Sample]) {
    let lines: String = samples
        .iter()
        .map(|x| format!("{},{},{},{}\n", x.at, x.between, x.work, x.clips))
        .collect();
    std::fs::write(variable("AEONTUNE_PERF_LOG"), lines).expect("the log is written");
    for from in [0.0, 5.0, 8.0, 11.0, 15.0, 19.0] {
        let part: Vec<_> = samples.iter().filter(|x| act(x.at) == act(from)).collect();
        let seconds: f32 = part.iter().map(|x| x.between / 1000.0).sum();
        let clips = part.iter().map(|x| x.clips).max().unwrap_or(0);
        println!(
            "{}: {:.1} fps, {clips} clips",
            act(from),
            part.len() as f32 / seconds
        );
    }
    sum_up(
        "Between frames",
        samples.iter().map(|x| x.between).collect(),
    );
    sum_up("Main thread", samples.iter().map(|x| x.work).collect());
}

/// Called at the start of every frame
pub fn frame(studio: &mut Studio, window: &mut Window, cx: &mut Context<Studio>) {
    let Some(mut perf) = studio.perf.take() else {
        return;
    };
    let (now, cpu) = (Instant::now(), thread_seconds());
    perf.warm += 1;
    if perf.warm > WARM {
        match &perf.mode {
            Mode::Live => {
                perf.now = now
                    .duration_since(*perf.started.get_or_insert(now))
                    .as_secs_f32();
                // The frame before took what the thread has computed since it began.
                if let Some(before) = perf.samples.last_mut() {
                    before.work = ((cpu - perf.cpu) * 1000.0) as f32;
                    before.clips = studio.drawn;
                }
                perf.samples.push(Sample {
                    at: perf.now,
                    between: (now - perf.last).as_secs_f32() * 1000.0,
                    work: 0.0,
                    clips: 0,
                });
                perf.shown = perf.samples.len();
            }
            Mode::Replay { frame, .. } => {
                let time = *frame as f32 / VIDEO_RATE as f32;
                // What the display showed at that time: the last frame that had begun
                perf.shown = perf.samples.partition_point(|x| x.at <= time).max(1);
                perf.now = perf.samples[perf.shown - 1].at;
            }
        }
    }
    (perf.last, perf.cpu) = (now, cpu);
    place(studio, perf.now);
    studio.show(is_dark(perf.now), cx);
    if matches!(perf.mode, Mode::Live) && perf.now >= SECONDS {
        finish(&perf.samples);
        cx.quit();
        return;
    }
    studio.perf = Some(perf);

    let this = cx.entity().downgrade();
    window.on_next_frame(move |window, cx| {
        let _ = this.update(cx, |studio, cx| {
            if let Some(perf) = &mut studio.perf
                && perf.warm > WARM
                && let Mode::Replay { encoder, frame } = &mut perf.mode
                && (*frame as f32) < SECONDS * VIDEO_RATE as f32
            {
                let picture = window.render_to_image().expect("a picture of the frame");
                let (width, height) = picture.dimensions();
                let child = encoder.get_or_insert_with(|| ffmpeg(width, height));
                let pipe = child.stdin.as_mut().expect("ffmpeg listens");
                pipe.write_all(picture.as_raw())
                    .expect("ffmpeg takes the frame");
                *frame += 1;
                if *frame as f32 >= SECONDS * VIDEO_RATE as f32 {
                    drop(child.stdin.take());
                    child.wait().expect("ffmpeg ends");
                    cx.quit();
                }
            }
            cx.notify();
        });
    });
}

fn ffmpeg(width: u32, height: u32) -> Child {
    Command::new("ffmpeg")
        .args([
            "-y",
            "-loglevel",
            "error",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgba",
        ])
        .args([
            "-s",
            &format!("{width}x{height}"),
            "-r",
            &VIDEO_RATE.to_string(),
            "-i",
            "-",
        ])
        .args([
            "-vf",
            "pad=ceil(iw/2)*2:ceil(ih/2)*2",
            "-c:v",
            "libx264",
            "-crf",
            "16",
        ])
        .args([
            "-preset",
            "slow",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
        ])
        .arg(variable("AEONTUNE_PERF_VIDEO"))
        .stdin(Stdio::piped())
        .spawn()
        .expect("ffmpeg is installed")
}

/// The display over the timeline: the frame rate and a bar for each of the last frames
pub fn display(studio: &Studio) -> Option<impl IntoElement + use<>> {
    let perf = studio.perf.as_ref()?;
    let seen = &perf.samples[..perf.shown.min(perf.samples.len())];
    let current = *seen.last()?;
    let second: Vec<_> = seen.iter().filter(|x| x.at > current.at - 1.0).collect();
    let passed: f32 = second.iter().map(|x| x.between / 1000.0).sum();
    let rate = second.len() as f32 / passed.max(0.001);
    let longest = second.iter().map(|x| x.between).fold(0.0, f32::max);
    // The cost of the frame that is being drawn is not known yet.
    let done = seen
        .iter()
        .rev()
        .find(|x| x.work > 0.0)
        .copied()
        .unwrap_or(current);
    let bars: Vec<f32> = seen.iter().rev().take(300).map(|x| x.between).collect();
    let source = match perf.mode {
        Mode::Live => "Live",
        Mode::Replay { .. } => "Measured live at 120 Hz. This 60 fps video replays that run.",
    };
    let line = |text: String| div().text_size(px(12.0)).child(text);
    Some(
        div()
            .absolute()
            .top(px(12.0))
            .right(px(12.0))
            .w(px(340.0))
            .p_3()
            .bg(rgba(0x10131af2))
            .text_color(rgb(0xf1f2f6))
            .child(
                div()
                    .flex()
                    .items_end()
                    .justify_between()
                    .child(
                        div()
                            .text_size(px(34.0))
                            .text_color(rgb(0x5fe08a))
                            .child(format!("{rate:.0} fps")),
                    )
                    .child(line(format!("longest frame in 1 s: {longest:.1} ms"))),
            )
            .child(
                canvas(
                    |_, _, _| (),
                    move |bounds, (), window, _| {
                        let scale = bounds.size.height / 34.0;
                        for (at, time) in bars.iter().enumerate() {
                            let height = (scale * *time).min(bounds.size.height);
                            let place = Bounds::new(
                                point(
                                    bounds.right() - px(at as f32 + 1.0),
                                    bounds.bottom() - height,
                                ),
                                size(px(1.0), height),
                            );
                            let color = match time {
                                ..9.5 => 0x5fe08a,
                                9.5..18.0 => 0xffd23e,
                                _ => 0xff5d5d,
                            };
                            window.paint_quad(fill(place, rgb(color)));
                        }
                        for time in [8.33, 16.67] {
                            let top = bounds.bottom() - scale * time;
                            let line = Bounds::new(
                                point(bounds.left(), top),
                                size(bounds.size.width, px(1.0)),
                            );
                            window.paint_quad(fill(line, rgba(0xffffff80)));
                        }
                    },
                )
                .h(px(68.0))
                .w_full(),
            )
            .child(line("Lines: 8.3 ms (120 fps) and 16.7 ms (60 fps)".into()))
            .child(line(format!(
                "Main thread {:.1} ms, {} of {} clips in view",
                done.work,
                done.clips,
                studio.clips.len()
            )))
            .child(div().pt_1().text_size(px(13.0)).child(format!(
                "{} ({} mode)",
                act(perf.now),
                if studio.dark { "dark" } else { "light" }
            )))
            .child(
                div()
                    .text_size(px(10.0))
                    .text_color(rgb(0xa9aebd))
                    .child(source),
            ),
    )
}
