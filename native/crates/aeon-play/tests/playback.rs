//! What the player does while a song plays, for which the web version is no reference

use aeon_play::block::{BLOCK, Block};
use aeon_play::{Arranger, Desk, Player, Range};
use aeon_project::{
    Arrangement, Effect, EffectKind, Filter, FilterMode, Patch, Project, VocalScale, compile,
};
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;
use std::sync::Arc;

const RATE: f64 = 48_000.0;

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

/// How often a piece of code allocates or frees memory
fn allocations(run: impl FnOnce()) -> i64 {
    COUNT.set(0);
    run();
    COUNT.replace(-1)
}

fn song() -> Project {
    aeon_project::parse(include_str!("mixer-song.json")).unwrap()
}

/// Leave out the tracks behind the first ones, with their clips.
fn keep_tracks(song: &mut Project, count: usize) {
    song.tracks.truncate(count);
    song.clips.truncate(count);
    song.patterns.truncate(count);
}

/// One track that holds a pure tone over the whole song, in which every click stands out
fn tone() -> Project {
    let mut song = song();
    song.groups.clear();
    keep_tracks(&mut song, 1);
    let track = &mut song.tracks[0];
    track.preset_id = Some("ukko".into());
    track.patch = Some(Patch {
        program: "sub-sine".into(),
        values: Default::default(),
    });
    let length = song.duration_ticks;
    let pattern = Arc::make_mut(&mut song.patterns[0]);
    pattern.length_ticks = length;
    pattern.notes.truncate(1);
    let note = &mut pattern.notes[0];
    (note.pitch, note.duration_ticks) = (45, length);
    song.clips[0].repeat = false;
    song
}

struct Studio {
    arranger: Arranger,
    project: Project,
    arrangement: Arc<Arrangement>,
    range: Range,
}

impl Studio {
    fn new(project: Project) -> Self {
        let arrangement = Arc::new(compile(&project));
        Self {
            arranger: Arranger::new(RATE),
            range: Range {
                start: 0,
                end: arrangement.duration,
                repeat: false,
            },
            project,
            arrangement,
        }
    }

    fn desk(&mut self) -> Box<Desk> {
        self.arranger
            .desk(&self.project, &self.arrangement, self.range)
    }

    fn player(&mut self) -> Player {
        let mut player = Player::new(RATE, self.desk());
        player.play(self.range.start);
        player
    }
}

fn run(player: &mut Player, blocks: usize) -> Vec<f32> {
    let mut output = Vec::with_capacity(blocks * BLOCK);
    let mut block = Block::default();
    for _ in 0..blocks {
        player.render(&mut block);
        output.extend(block.left);
    }
    output
}

/// How sharp the sharpest corner of a sound is. A click is one, and a low tone has none.
fn corner(sound: &[f32]) -> f32 {
    sound
        .windows(3)
        .map(|x| (x[0] - 2.0 * x[1] + x[2]).abs())
        .fold(0.0, f32::max)
}

fn loudest(sound: &[f32]) -> f32 {
    sound.iter().fold(0.0, |peak, x| peak.max(x.abs()))
}

fn effect(id: &str, kind: EffectKind) -> Effect {
    Effect {
        id: id.into(),
        bypass: false,
        mix: 50.0,
        kind,
    }
}

#[test]
fn the_size_of_the_blocks_changes_nothing() {
    let whole = run(&mut Studio::new(song()).player(), 800);
    let mut player = Studio::new(song()).player();
    let (mut left, mut right) = (vec![0.0; whole.len()], vec![0.0; whole.len()]);
    let (mut at, mut size) = (0, 1);
    while at < whole.len() {
        let end = whole.len().min(at + size);
        player.fill(&mut left[at..end], &mut right[at..end]);
        at = end;
        size = (size * 7 + 3) % 1100 + 1;
    }
    assert!(loudest(&whole) > 0.1);
    assert!(whole == left);
}

#[test]
fn nothing_is_allocated_while_it_plays() {
    let mut studio = Studio::new(song());
    studio.range.repeat = true;
    studio.range.end = 3840;
    let mut player = studio.player();
    studio.project.tracks[1].gain = 0.2;
    let quieter = studio.desk();
    keep_tracks(&mut studio.project, 9);
    studio.project.groups.pop();
    for track in &mut studio.project.tracks {
        track.group_id = track.group_id.take().filter(|id| id == "group-a");
    }
    studio.project.groups[0].effects.clear();
    studio.arrangement = Arc::new(compile(&studio.project));
    let smaller = studio.desk();
    let mut block = Block::default();
    let mut play = |player: &mut Player, blocks: usize| {
        allocations(|| (0..blocks).for_each(|_| player.render(&mut block)))
    };
    // Two passes of the loop
    assert_eq!(play(&mut player, 1500), 0);
    assert_eq!(allocations(|| player.seek(2000)), 0);
    assert_eq!(play(&mut player, 100), 0);
    for desk in [quieter, smaller] {
        let mut desk = Some(desk);
        let replaced = allocations(|| {
            assert!(player.replace(desk.take().unwrap()).is_ok());
        });
        assert_eq!(replaced, 0);
        assert_eq!(play(&mut player, 100), 0);
        assert!(player.used().is_some());
    }
    assert_eq!(allocations(|| player.stop()), 0);
    assert_eq!(play(&mut player, 100), 0);
}

#[test]
fn the_same_desk_again_changes_nothing() {
    let untouched = run(&mut Studio::new(song()).player(), 900);
    let mut studio = Studio::new(song());
    let mut player = studio.player();
    let mut output = Vec::new();
    for _ in 0..9 {
        output.extend(run(&mut player, 100));
        player.used();
        assert!(player.replace(studio.desk()).is_ok());
    }
    let first = (0..output.len()).find(|at| untouched[*at] != output[*at]);
    assert_eq!(first, None, "the first frame that differs");
}

#[test]
fn a_desk_waits_until_the_one_before_is_taken() {
    let mut studio = Studio::new(tone());
    let mut player = studio.player();
    let (first, second) = (studio.desk(), studio.desk());
    assert!(player.replace(first).is_ok());
    let second = player.replace(second).unwrap_err();
    run(&mut player, 1);
    let second = player.replace(second).unwrap_err();
    assert!(player.used().is_some());
    assert!(player.replace(second).is_ok());
}

/// Play a tone, do something, and listen for a click.
#[track_caller]
fn no_click(name: &str, act: impl FnOnce(&mut Studio, &mut Player)) -> Vec<f32> {
    let mut studio = Studio::new(tone());
    let mut player = studio.player();
    run(&mut player, 400);
    let before = run(&mut player, 100);
    act(&mut studio, &mut player);
    let after = run(&mut player, 200);
    let (steady, changed) = (corner(&before), corner(&after));
    println!("{name}: {steady:.6} {changed:.6}");
    assert!(loudest(&before) > 0.1);
    // A straight fade over 5 ms bends the tone by 1/240 of its level at both ends. A step of one
    // percent would be above this.
    let fade = loudest(&before) / 240.0;
    assert!(changed < steady * 2.0 + fade, "{name}: {steady} {changed}");
    after
}

#[test]
fn nothing_clicks() {
    let change = |name: &str, edit: &dyn Fn(&mut Project)| {
        no_click(name, |studio, player| {
            edit(&mut studio.project);
            let desk = studio.desk();
            assert!(player.replace(desk).is_ok());
        })
    };
    let low_pass = |cutoff| Filter {
        enabled: true,
        mode: FilterMode::LowPass,
        cutoff,
        resonance: 0.3,
    };
    change("fader", &|song| song.tracks[0].gain = 0.1);
    change("master", &|song| song.master_gain = Some(0.1));
    change("pan", &|song| song.tracks[0].pan = -0.9);
    change("trim", &|song| song.tracks[0].trim_db = Some(-12.0));
    change("filter", &|song| {
        song.tracks[0].filter = Some(low_pass(0.1))
    });
    let muted = change("mute", &|song| song.tracks[0].muted = true);
    assert!(loudest(&muted[muted.len() / 2..]) < 1e-6);
    change("overdrive", &|song| {
        let kind = EffectKind::Overdrive { drive_db: 1.0 };
        song.tracks[0].effects.push(effect("new", kind));
    });
    change("reverb", &|song| {
        let kind = EffectKind::Reverb {
            decay_ms: 800.0,
            damping: 50.0,
            pre_delay_ms: 10.0,
        };
        song.tracks[0].effects.push(effect("new", kind));
    });
    change("echo", &|song| {
        let kind = EffectKind::Delay {
            time_ms: 200.0,
            feedback: 40.0,
        };
        song.tracks[0].effects.push(effect("new", kind));
    });
    change("vocal", &|song| {
        let kind = EffectKind::Vocal {
            root: 0,
            scale: VocalScale::Chromatic,
            tune: 0.0,
            speed_ms: 50.0,
            de_ess: 0.0,
            compress: 0.0,
            double: 0.0,
        };
        song.tracks[0].effects.push(effect("new", kind));
    });
    change("instrument", &|song| {
        song.tracks[0].preset_id = Some("acid".into())
    });
    let gone = no_click("track", |studio, player| {
        let track = studio.project.tracks.pop();
        studio.project.clips.clear();
        studio.arrangement = Arc::new(compile(&studio.project));
        assert!(track.is_some());
        let desk = studio.desk();
        assert!(player.replace(desk).is_ok());
    });
    assert_eq!(loudest(&gone[gone.len() / 2..]), 0.0);
    let stopped = no_click("stop", |_, player| player.stop());
    assert_eq!(loudest(&stopped[stopped.len() / 2..]), 0.0);
    no_click("pause", |_, player| player.pause());
    no_click("pause and back", |_, player| {
        player.pause();
        run(player, 100);
        player.resume();
    });
    no_click("jump", |_, player| player.seek(1000));
}

#[test]
fn a_pause_keeps_everything_as_it_is() {
    let untouched = run(&mut Studio::new(song()).player(), 900);
    let mut player = Studio::new(song()).player();
    let before = run(&mut player, 500);
    player.pause();
    assert!(player.playing() && player.paused());
    run(&mut player, 20);
    let place = player.position();
    assert_eq!(loudest(&run(&mut player, 300)), 0.0);
    assert_eq!(player.position(), place);
    player.resume();
    let after = run(&mut player, 300);
    assert_eq!(untouched[..before.len()], before);
    // The song faded out over two blocks. Behind the fade it is where it would have been.
    let at = 502 * BLOCK;
    let pairs = untouched[at + 1000..].iter().zip(&after[1000..]);
    let worst = pairs.fold(0.0_f32, |worst, (a, b)| worst.max((a - b).abs()));
    // The limiter did not hear the same just before.
    assert!(worst < 0.02, "{worst}");

    // A jump and a stop while it is paused
    player.pause();
    run(&mut player, 20);
    player.seek(7680);
    assert_eq!(loudest(&run(&mut player, 50)), 0.0);
    assert!(player.paused() && player.position() == 7680);
    player.resume();
    assert!(loudest(&run(&mut player, 100)) > 0.1);
    player.pause();
    run(&mut player, 20);
    player.stop();
    run(&mut player, 1);
    assert!(!player.playing() && !player.paused());
}

#[test]
fn a_loop_repeats_to_the_frame() {
    let mut project = song();
    // Hits without tails, so that every pass sounds alike
    keep_tracks(&mut project, 1);
    project.groups.clear();
    // A pass is 48,000 frames, which are whole blocks. The plain sound begins a little differently
    // inside a block, as in the browser.
    project.tempo_map[0].bpm = 120.0;
    let mut studio = Studio::new(project);
    studio.range = Range {
        start: 1920,
        end: 2880,
        repeat: true,
    };
    let output = run(&mut studio.player(), 48_000 * 5 / BLOCK);
    let pass = |index: usize| &output[2400 + index * 48_000..][..48_000];
    assert!(loudest(pass(0)) > 0.05);
    for index in 2..4 {
        let pairs = pass(1).iter().zip(pass(index));
        let worst = pairs.fold(0.0_f32, |worst, (a, b)| worst.max((a - b).abs()));
        assert!(worst < 1e-4, "pass {index} differs by {worst}");
    }
}

#[test]
fn the_playhead_follows_the_song() {
    let mut studio = Studio::new(tone());
    let mut player = studio.player();
    assert!(player.playing());
    assert_eq!(player.position(), 0);
    // 127 beats of 480 ticks a minute
    let ticks = |seconds: f64| seconds * 127.0 / 60.0 * 480.0;
    run(&mut player, 375);
    let played = ticks(1.0 - 0.05);
    assert!((f64::from(player.position()) - played).abs() < 2.0);
    player.seek(5000);
    assert_eq!(player.position(), 5000);
    run(&mut player, 375);
    let played = 5000.0 + ticks(1.0 - 0.025);
    assert!((f64::from(player.position()) - played).abs() < 2.0);

    player.seek(studio.range.end - 100);
    run(&mut player, 375);
    assert!(player.ended() && !player.playing());
    assert_eq!(loudest(&run(&mut player, 10)), 0.0);
    player.play(0);
    assert!(player.playing() && !player.ended());
    assert!(loudest(&run(&mut player, 400)) > 0.1);
}

#[test]
fn a_range_or_a_tempo_that_changes_keeps_the_place() {
    let mut studio = Studio::new(tone());
    let mut player = studio.player();
    run(&mut player, 375);
    let place = player.position();
    studio.range = Range {
        start: 480,
        end: 3840,
        repeat: true,
    };
    studio.project.tempo_map[0].bpm = 90.0;
    studio.arrangement = Arc::new(compile(&studio.project));
    assert!(player.replace(studio.desk()).is_ok());
    run(&mut player, 1);
    assert!(player.position().abs_diff(place) < 5);
    // A range elsewhere starts from its beginning.
    studio.range.start = 1920;
    player.used();
    assert!(player.replace(studio.desk()).is_ok());
    run(&mut player, 1);
    assert_eq!(player.position(), 1920);
}

#[test]
fn meters_show_what_is_heard() {
    let mut studio = Studio::new(song());
    let mut player = studio.player();
    let (mut kick, mut muted, mut master) = (0.0_f32, 0.0_f32, 0.0_f32);
    for _ in 0..60 {
        run(&mut player, 1);
        kick = kick.max(player.peak(0));
        muted = muted.max(player.peak(9));
        master = master.max(player.master_peak());
    }
    assert!(kick > 0.01 && master > 0.01, "{kick} {master}");
    assert_eq!(muted, 0.0);
}

#[test]
fn other_rates_play_too() {
    for rate in [44_100.0, 88_200.0, 96_000.0, 192_000.0] {
        let project = song();
        let arrangement = Arc::new(compile(&project));
        let range = Range {
            start: 0,
            end: arrangement.duration,
            repeat: false,
        };
        let desk = Arranger::new(rate).desk(&project, &arrangement, range);
        let mut player = Player::new(rate, desk);
        player.play(0);
        let output = run(&mut player, 2000);
        assert!(output.iter().all(|x| x.is_finite()), "{rate}");
        assert!((0.1..=1.0).contains(&loudest(&output)), "{rate}");
    }
}

/// A song of one track with two notes
fn two_notes(preset: &str, channel: u8, notes: [(u32, u32, u8); 2]) -> Project {
    let mut song = tone();
    let track = &mut song.tracks[0];
    track.preset_id = Some(preset.into());
    track.patch = None;
    track.channel = channel;
    let pattern = Arc::make_mut(&mut song.patterns[0]);
    let first = pattern.notes[0].clone();
    pattern.notes = notes
        .into_iter()
        .map(|(tick, length, velocity)| {
            let mut note = first.clone();
            (note.start_tick, note.duration_ticks, note.velocity) = (tick, length, velocity);
            note.pitch = 36;
            note
        })
        .collect();
    song
}

fn peak_of(player: &mut Player, seconds: f64) -> f32 {
    let mut block = Block::default();
    (0..(seconds * RATE) as usize / BLOCK).fold(0.0, |peak: f32, _| {
        player.render(&mut block);
        peak.max(block.peak())
    })
}

#[test]
fn a_drum_is_not_struck_again_in_the_middle_of_its_note() {
    let song = two_notes("tr-909", 9, [(0, 960, 100), (1920, 960, 100)]);
    let mut studio = Studio::new(song);
    let mut player = studio.player();
    player.play(0);
    assert!(peak_of(&mut player, 0.3) > 0.01);
    let mut player = studio.player();
    player.play(480);
    assert_eq!(peak_of(&mut player, 0.3), 0.0);
}

#[test]
fn hiisi_plays_an_accent_louder() {
    let peak = |velocity| {
        let song = two_notes("acid", 0, [(0, 240, velocity), (1920, 240, velocity)]);
        let mut player = Studio::new(song).player();
        player.play(0);
        peak_of(&mut player, 0.3)
    };
    let (soft, accent) = (peak(109), peak(110));
    assert!(soft > 0.01 && accent > soft * 1.1, "{soft} {accent}");
}

#[test]
fn turned_drums_play_without_memory_from_the_audio_thread() {
    let mut song = two_notes("tr-909", 9, [(0, 240, 100), (480, 240, 100)]);
    let mut studio = Studio::new(song.clone());
    let mut player = studio.player();
    player.play(0);
    peak_of(&mut player, 0.1);
    song.tracks[0].drum_shapes = [(36, [("tune", 5.0)].into())].into();
    studio.project = song;
    let desk = studio.desk();
    assert!(player.replace(desk).is_ok());
    assert_eq!(
        allocations(|| {
            peak_of(&mut player, 2.0);
        }),
        0
    );
}
