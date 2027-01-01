//! Plays a desk, block by block. Nothing that runs while sound goes on allocates or frees memory,
//! waits or can fail, so it may run on the audio thread.

use crate::block::{BLOCK, Block};
use crate::channel::Strip;
use crate::desk::{Desk, Instrument, Player as Sounds, Slot, Step};
use crate::drums::DrumNote;
use crate::glide::Glide;
use crate::inserts::{Stage, Wait};
use crate::lanes::{ENDLESS, Timing};
use crate::limiter::{Limiter, MASTER_GAIN_DB, limiter_latency};
use crate::pluck::PluckNote;
use aeon_dsp::Note;

/// Seconds from the start to the first tick
pub const LEAD: f64 = 0.05;
/// Seconds from a jump to the first sound of the new place
const JUMP_LEAD: f64 = 0.025;
/// Seconds in which everything fades out before a jump, a stop or a change that would click
const FADE: f64 = 0.005;

/// What is heard
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tap {
    /// The song behind the master fader and the limiter
    Master,
    /// A track or a group alone, behind its fader and pan. Groups count on after the tracks.
    Channel(usize),
    /// A track alone, as its instrument gives it
    Raw(usize),
}

pub struct Player {
    rate: f64,
    desk: Box<Desk>,
    tap: Tap,
    /// Frames that were rendered, which is the clock
    frame: u64,
    timing: Timing,
    /// The tick that playback begins or goes on from, and the time when it sounds
    entry: (u32, f64),
    playing: bool,
    /// Whether the clock stands still in the middle of the song
    paused: bool,
    /// Whether the song ran to its end
    ended: bool,
    /// Whether the sound goes on behind the end, for a file
    tails: bool,
    /// The level of everything in front of the limiter, and whether it goes down
    fade: f64,
    fades: bool,
    stops: bool,
    /// When the state of the place before is cleared
    clears: Option<f64>,
    next: Option<Box<Desk>>,
    used: Option<Box<Desk>>,
    master: Glide,
    limiter: Limiter,
    peak: f32,
    /// What is left of a block that was larger than what was asked for
    rest: Block,
    rest_at: usize,
}

impl Player {
    pub fn new(rate: f64, desk: Box<Desk>) -> Self {
        Self::with_tap(rate, desk, Tap::Master, false)
    }

    /// A player for a file, which goes on behind the end of the song
    pub(crate) fn with_tap(rate: f64, desk: Box<Desk>, tap: Tap, tails: bool) -> Self {
        let timing = timing(&desk, 0.0);
        Self {
            rate,
            entry: (desk.range.start, 0.0),
            desk,
            tap,
            frame: 0,
            timing,
            playing: false,
            paused: false,
            ended: false,
            tails,
            fade: 1.0,
            fades: false,
            stops: false,
            clears: None,
            next: None,
            used: None,
            master: Glide::new(rate),
            limiter: Limiter::new(rate),
            peak: 0.0,
            rest: Block::default(),
            rest_at: BLOCK,
        }
    }

    fn time(&self) -> f64 {
        self.frame as f64 / self.rate
    }

    pub fn playing(&self) -> bool {
        self.playing && !self.stops
    }

    /// Whether a song that plays stands still
    pub fn paused(&self) -> bool {
        self.paused
    }

    /// Stand still, with every note and every tail as it is.
    pub fn pause(&mut self) {
        if self.playing() && !self.paused {
            self.paused = true;
            self.fades = true;
        }
    }

    /// Go on from where `pause` stood still.
    pub fn resume(&mut self) {
        if self.paused {
            self.paused = false;
            // After a jump, what is left of the place before stays silent until it is cleared.
            self.fades = self.clears.is_some();
        }
    }

    /// Whether the song ran to its end since `play`
    pub fn ended(&self) -> bool {
        self.ended
    }

    /// Frames between the clock of the player and what is heard
    pub fn latency(&self) -> usize {
        self.desk.late + limiter_latency(self.rate)
    }

    /// The tick that plays
    pub fn position(&self) -> u32 {
        let time = self.time();
        if time < self.entry.1 {
            return self.entry.0;
        }
        (self.timing.tick(time) as u32).min(self.timing.end - 1)
    }

    /// The tick that is heard, when the sound takes so many seconds from here to the ear
    pub fn heard(&self, delay: f64) -> f64 {
        self.heard_in_pass(delay).1
    }

    /// The pass of a loop that is heard, counted from where the range began, and the tick
    pub fn heard_in_pass(&self, delay: f64) -> (u64, f64) {
        // A song that stands still does so in whole blocks.
        let still = self.paused && self.fade == 0.0;
        let rest = if still { 0 } else { BLOCK - self.rest_at };
        let waiting = rest + self.latency();
        let time = self.time() - waiting as f64 / self.rate - delay;
        if time < self.entry.1 {
            return (0, f64::from(self.entry.0));
        }
        let tick = self.timing.tick(time).min(f64::from(self.timing.end));
        let cycle = self.timing.cycle(time).min(self.timing.last_cycle);
        (cycle, tick)
    }

    pub fn seconds_per_tick(&self) -> f64 {
        self.timing.seconds_per_tick
    }

    /// The loudest sample of a channel in the last block, behind its fader and pan
    pub fn peak(&self, channel: usize) -> f32 {
        self.desk.peaks.get(channel).copied().unwrap_or(0.0)
    }

    /// The lowest gain of the limiter in the last block, from 0 to 1
    pub fn limiter_gain(&self) -> f64 {
        self.limiter.gain
    }

    /// The loudest sample of the output in the last block
    pub fn master_peak(&self) -> f32 {
        self.peak
    }

    /// Play from a tick of the range. A song that plays goes on from there.
    pub fn play(&mut self, tick: u32) {
        let sounds = self.playing;
        self.playing = true;
        self.stops = false;
        self.paused = false;
        self.ended = false;
        self.place(tick, if sounds { JUMP_LEAD } else { LEAD });
    }

    /// Move the playhead. A song that is stopped or paused stays so.
    pub fn seek(&mut self, tick: u32) {
        if self.playing() {
            let paused = self.paused;
            self.play(tick);
            self.paused = paused;
        }
    }

    pub fn stop(&mut self) {
        if self.playing {
            self.stops = true;
            self.paused = false;
            self.fades = true;
            self.clears = None;
        }
    }

    fn place(&mut self, tick: u32, lead: f64) {
        let time = self.time();
        let range = self.desk.range;
        let tick = tick.min(range.end - 1).max(range.start);
        self.entry = (tick, time + lead);
        self.timing = timing(&self.desk, 0.0);
        let before = f64::from(tick - range.start) * self.timing.seconds_per_tick;
        self.timing.anchor = self.entry.1 - before;
        // What is left of the place before stays silent until it is cleared.
        self.fades = self.frame > 0;
        self.clears = (self.frame > 0).then_some(self.entry.1);
        if self.frame > 0 {
            for slot in &mut self.desk.slots {
                if let Some(Sounds::Kind(voice)) = &mut slot.voice {
                    voice.silence();
                }
            }
        }
        self.locate();
    }

    /// Find the next event of every track.
    fn locate(&mut self) {
        // Notes before the first tick stay silent.
        let first = self.entry.1 - self.timing.seconds_per_tick / 2.0;
        let from = self.time().max(first);
        let timing = self.timing;
        let cycle = timing.cycle(from);
        for (slot, track) in self.desk.slots.iter_mut().zip(&self.desk.tracks) {
            let events = &track.events;
            slot.cycle = cycle;
            slot.cursor = events.partition_point(|event| timing.when(cycle, event.tick) < from);
        }
    }

    /// Take over another desk of the same arranger. Returns it where the one before is not done:
    /// then `used` has to be taken first, or the next block to be rendered.
    pub fn replace(&mut self, desk: Box<Desk>) -> Result<(), Box<Desk>> {
        if !self.takes() {
            return Err(desk);
        }
        // A change that would click waits until everything has faded out.
        self.fades |= self.playing && !desk.smooth;
        self.next = Some(desk);
        Ok(())
    }

    /// Whether `replace` would take another desk now
    pub fn takes(&self) -> bool {
        self.next.is_none() && self.used.is_none()
    }

    /// The tracks and groups of the desk that plays
    pub fn channels(&self) -> usize {
        self.desk.channels.len()
    }

    /// The desk from before, to be freed away from the audio thread
    pub fn used(&mut self) -> Option<Box<Desk>> {
        self.used.take()
    }

    fn take_over(&mut self, mut desk: Box<Desk>) {
        let time = self.time();
        let old = &mut *self.desk;
        let tick = if time < self.entry.1 {
            f64::from(self.entry.0)
        } else {
            self.timing.tick(time)
        };
        for (index, slot) in desk.slots.iter_mut().enumerate() {
            let Some(from) = slot.from else { continue };
            let before = &mut old.slots[from];
            if slot.strip.is_none() {
                slot.strip = before.strip.take();
            }
            if slot.wait.is_none() {
                slot.wait = before.wait.take();
            }
            for (place, stage) in &mut slot.stages {
                if let Some(place) = place {
                    *stage = before.stages[*place].1.take();
                }
            }
            let kept = slot.voice.is_none();
            if kept {
                slot.voice = before.voice.take();
            }
            if desk.channels[index] != old.channels[from] {
                slot.strip.as_deref_mut().map(Strip::change);
                let stages = slot.stages.iter_mut();
                stages
                    .filter_map(|(_, stage)| stage.as_mut())
                    .for_each(Stage::change);
            }
            let tracks = (desk.tracks.get(index), old.tracks.get(from));
            if let (Some(Sounds::Kind(voice)), (Some(new), Some(before))) =
                (&mut slot.voice, tracks)
                && let (
                    Instrument::Kind { values, .. },
                    Instrument::Kind {
                        values: turned,
                        lanes,
                        ..
                    },
                ) = (&new.instrument, &before.instrument)
                && kept
            {
                if desk.bpm != old.bpm {
                    voice.set_bpm(desk.bpm);
                }
                for (index, (value, turned)) in values.iter().zip(turned).enumerate() {
                    if value != turned || lanes.iter().any(|lane| lane.index == index) {
                        voice.set(index, *value);
                    }
                }
            }
        }
        if desk.master != old.master {
            self.master.change();
        }
        let (before, after) = (old.range, desk.range);
        let moved = (before.start, before.end) != (after.start, after.end)
            || (old.bpm, old.ppq) != (desk.bpm, desk.ppq);
        self.used = Some(std::mem::replace(&mut self.desk, desk));
        if moved {
            let inside = tick >= f64::from(after.start) && tick < f64::from(after.end);
            if self.playing && !inside {
                self.place(after.start, JUMP_LEAD);
                return;
            }
            self.timing = timing(&self.desk, 0.0);
            let now = time.max(self.entry.1);
            let gone = (tick - f64::from(after.start)).max(0.0) * self.timing.seconds_per_tick;
            self.timing.anchor = now - gone;
        } else if before.repeat != after.repeat {
            self.timing.last_cycle = if after.repeat {
                ENDLESS
            } else {
                self.timing.cycle(time)
            };
        }
        self.locate();
    }

    /// Render the next block.
    pub fn render(&mut self, output: &mut Block) {
        let time = self.time();
        let until = (self.frame + BLOCK as u64) as f64 / self.rate;
        let silent = !self.playing || self.fade == 0.0;
        if let Some(desk) = self.next.take_if(|desk| desk.smooth || silent) {
            let smooth = desk.smooth;
            self.take_over(desk);
            if !smooth && !self.stops && self.clears.is_none() {
                self.fades = false;
            }
        }
        if self.stops && self.fade == 0.0 {
            (self.playing, self.stops) = (false, false);
            // The next place clears what is left.
            for slot in &mut self.desk.slots {
                if let Some(Sounds::Kind(voice)) = &mut slot.voice {
                    voice.silence();
                }
            }
        }
        output.clear();
        if self.paused && self.fade == 0.0 {
            // The limiter still gives what it held when everything had faded out.
            self.desk.peaks.fill(0.0);
            self.limiter.process(output, MASTER_GAIN_DB);
            self.peak = output.peak();
            return;
        }
        if self.playing {
            if self.clears.is_some_and(|at| until > at) {
                self.clears = None;
                self.clear();
            }
            self.start_notes(until);
            self.mix(output, time);
            let late = self.desk.late as f64 / self.rate;
            if !self.tails && !self.stops && self.timing.over(time - late) {
                self.ended = true;
                self.stop();
            }
        } else {
            self.desk.peaks.fill(0.0);
        }
        if self.tap == Tap::Master {
            let step = 1.0 / (FADE * self.rate);
            let master = self.desk.master;
            output.each(|_, left, right| {
                let way = if self.fades { -step } else { step };
                self.fade = (self.fade + way).clamp(0.0, 1.0);
                let gain = (self.master.next(master) * self.fade) as f32;
                *left *= gain;
                *right *= gain;
            });
            self.limiter.process(output, MASTER_GAIN_DB);
        }
        self.peak = output.peak();
        self.frame += BLOCK as u64;
    }

    /// Fill two channels of any length, for a device that asks for blocks of its own size.
    pub fn fill(&mut self, left: &mut [f32], right: &mut [f32]) {
        for (left, right) in left.iter_mut().zip(right) {
            if self.rest_at == BLOCK {
                let mut block = std::mem::take(&mut self.rest);
                self.render(&mut block);
                self.rest = block;
                self.rest_at = 0;
            }
            *left = self.rest.left[self.rest_at];
            *right = self.rest.right[self.rest_at];
            self.rest_at += 1;
        }
    }

    /// Forget what sounded at the place before, which has faded out.
    fn clear(&mut self) {
        for slot in &mut self.desk.slots {
            slot.strip.as_deref_mut().map(Strip::reset);
            slot.wait.as_mut().map(Wait::reset);
            let stages = slot.stages.iter_mut();
            stages
                .filter_map(|(_, stage)| stage.as_mut())
                .for_each(Stage::reset);
            match &mut slot.voice {
                Some(Sounds::Pluck(pluck)) => pluck.silence(),
                Some(Sounds::Drums(drums)) => drums.silence(),
                _ => {}
            }
        }
        (self.fade, self.fades) = (1.0, false);
    }

    /// Give the instruments the notes that start in this block.
    fn start_notes(&mut self, until: f64) {
        let Self { desk, timing, .. } = self;
        let Desk {
            tracks,
            slots,
            range,
            ppq,
            ..
        } = &mut **desk;
        let seconds = timing.seconds_per_tick;
        for (track, slot) in tracks.iter().zip(slots) {
            let events = &track.events;
            loop {
                if slot.cursor >= events.len() {
                    if events.is_empty() || slot.cycle >= timing.last_cycle {
                        break;
                    }
                    slot.cursor = 0;
                    slot.cycle += 1;
                }
                let event = events[slot.cursor];
                let start = timing.when(slot.cycle, event.tick);
                if start >= until {
                    break;
                }
                slot.cursor += 1;
                let left = f64::from(range.end - event.tick) * seconds;
                let end = start + left.min(f64::from(event.end - event.tick) * seconds);
                match &mut slot.voice {
                    Some(Sounds::Kind(voice)) => {
                        let note = Note {
                            id: 0,
                            start,
                            end,
                            pitch: f64::from(event.pitch),
                            velocity: event.velocity,
                            slide_from: event.slide_from.map(f64::from),
                            beat: Some(f64::from(event.tick) / f64::from(*ppq)),
                        };
                        voice.add(note, event.stroke);
                    }
                    Some(Sounds::Drums(drums)) => {
                        if let Instrument::Drums { hits, .. } = &track.instrument
                            && let Some(hit) = hits.get(&event.pitch)
                        {
                            let note = DrumNote {
                                start,
                                end: start + left,
                                velocity: event.velocity,
                                tick: event.tick,
                                seconds_per_tick: seconds,
                            };
                            drums.add(note, hit);
                        }
                    }
                    Some(Sounds::Pluck(pluck)) => pluck.add(PluckNote {
                        start,
                        end,
                        pitch: f64::from(event.pitch),
                        slide_from: event.slide_from.map(f64::from),
                        velocity: event.velocity,
                        tick: event.tick,
                        seconds_per_tick: seconds,
                    }),
                    Some(Sounds::Silent) | None => {}
                }
            }
        }
    }

    /// Compute every channel and add up the song.
    fn mix(&mut self, output: &mut Block, time: f64) {
        let Self {
            desk,
            timing,
            tap,
            rate,
            ..
        } = self;
        let Desk {
            tracks,
            channels,
            slots,
            inputs,
            toned,
            steps,
            input_late,
            peaks,
            ..
        } = &mut **desk;
        for input in &mut inputs[tracks.len()..] {
            input.clear();
        }
        // The lanes of the instruments are a block ahead, so that a note starts with the value at
        // its own tick.
        let early = timing.later(-(BLOCK as f64) / *rate);
        for step in steps {
            match *step {
                Step::Front(index) => {
                    let mut filtered = None;
                    if let Some(track) = tracks.get(index) {
                        let input = &mut inputs[index];
                        let clocks = (&early, &*timing);
                        filtered = play(&mut slots[index], &track.instrument, input, clocks, time);
                    }
                    let input = &inputs[index];
                    if *tap == Tap::Raw(index) {
                        output.add(input);
                    }
                    toned[index].clone_from(input);
                    let Some(strip) = &mut slots[index].strip else {
                        continue;
                    };
                    let timing = timing.later(input_late[index]);
                    let block = &mut toned[index];
                    strip.front(block, filtered.as_ref(), &channels[index], &timing, time);
                }
                Step::Back(index) => {
                    let Slot {
                        strip: Some(strip),
                        stages,
                        wait,
                        ..
                    } = &mut slots[index]
                    else {
                        continue;
                    };
                    let mut block = toned[index].clone();
                    let timing = timing.later(input_late[index]);
                    let stages = stages.iter_mut().filter_map(|(_, stage)| stage.as_mut());
                    strip.back(&mut block, stages, &channels[index], toned, &timing, time);
                    let track = tracks.get(index);
                    let heard = track.is_none_or(|track| !track.unheard);
                    peaks[index] = if heard { block.peak() } else { 0.0 };
                    if *tap == Tap::Channel(index) {
                        output.add(&block);
                    }
                    if let Some(wait) = wait {
                        wait.process(&mut block);
                    }
                    match track.and_then(|track| track.group) {
                        Some(group) => inputs[group].add(&block),
                        None if *tap == Tap::Master => output.add(&block),
                        None => {}
                    }
                }
            }
        }
    }
}

/// Render the instrument of a track. Returns what plays in behind the filter of its channel.
fn play(
    slot: &mut Slot,
    instrument: &Instrument,
    input: &mut Block,
    (early, heard): (&Timing, &Timing),
    time: f64,
) -> Option<Block> {
    match (&mut slot.voice, instrument) {
        (
            Some(Sounds::Kind(voice)),
            Instrument::Kind {
                kind,
                values,
                lanes,
            },
        ) => {
            let timing = if kind.ahead() { early } else { heard };
            if time >= timing.anchor && !lanes.is_empty() {
                let tick = timing.tick(time);
                for lane in lanes {
                    voice.set(lane.index, lane.at(tick, values[lane.index]));
                }
            }
            voice.render(input, time);
        }
        (Some(Sounds::Pluck(pluck)), Instrument::Pluck(filter)) => {
            pluck.render(input, time, filter.as_ref());
            if filter.is_some() {
                let filtered = input.clone();
                input.clear();
                return Some(filtered);
            }
        }
        (Some(Sounds::Drums(drums)), Instrument::Drums { filter, .. }) => {
            drums.render(input, time, filter.as_ref());
            if filter.is_some() {
                let filtered = input.clone();
                input.clear();
                return Some(filtered);
            }
        }
        _ => input.clear(),
    }
    None
}

fn timing(desk: &Desk, anchor: f64) -> Timing {
    let range = desk.range;
    Timing {
        anchor,
        start: range.start,
        end: range.end,
        seconds_per_tick: 60.0 / desk.bpm / f64::from(desk.ppq),
        last_cycle: if range.repeat { ENDLESS } else { 0 },
    }
}
