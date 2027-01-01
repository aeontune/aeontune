//! Renders a desk into memory, for a file. The same code as live playback, without a device.

use crate::block::{BLOCK, Block};
use crate::desk::Desk;
use crate::limiter::limiter_latency;
use crate::player::{LEAD, Player, Tap};
use aeon_dsp::math::js_round;

/// Seconds that a render goes on behind the end of the song, for echoes and releases
const TAIL: f64 = 12.0;
/// A sound below this level, -80 dBFS, has ended.
const SILENCE: f32 = 1e-4;
/// Seconds that are kept behind the last sound
const PAD: f64 = 0.1;
/// Seconds of the fade where a sound is cut that has not ended
const FADE: f64 = 0.05;

/// The two sides of a sound
pub type Sound = [Vec<f32>; 2];

/// Everything that was rendered, with the whole time that a tail may take
pub struct Take {
    sound: Sound,
    /// The frames of the song alone
    song: usize,
    rate: f64,
}

/// The frames of a song and of the time for its tail
pub fn frames(ticks: u32, bpm: f64, ppq: u32, rate: f64) -> [usize; 2] {
    let seconds = 60.0 / bpm / f64::from(ppq);
    let song = js_round(f64::from(ticks) * seconds * rate) as usize;
    [song, js_round(TAIL * rate) as usize]
}

impl Take {
    /// The frames up to the last one that can be heard
    pub fn sounding(&self) -> usize {
        let last = |side: &Vec<f32>| side.iter().rposition(|x| x.abs() > SILENCE);
        let ends = self.sound.iter().filter_map(last);
        ends.max().map_or(0, |last| last + 1)
    }

    /// Cut it behind the last sound, but not before the end of the song.
    /// @param sounding The frames of this sound, or of the longest one that it has to line up with
    pub fn cut(self, sounding: usize) -> Sound {
        let Self {
            mut sound,
            song,
            rate,
        } = self;
        let own = sound[0].len();
        let end = own.min(song.max(sounding + js_round(PAD * rate) as usize));
        for side in &mut sound {
            side.truncate(end);
            if sounding > end {
                let fade = end.min(js_round(FADE * rate) as usize);
                for index in 0..fade {
                    side[end - 1 - index] *= index as f32 / fade as f32;
                }
            }
        }
        sound
    }
}

/// Render the range of a desk from its first tick to the end of its tails.
/// @param progress Hears the share that is done, from 0 to 1, and says whether to go on
/// @returns Nothing if it was told to stop
pub fn render(
    desk: Box<Desk>,
    tap: Tap,
    rate: f64,
    mut progress: impl FnMut(f64) -> bool,
) -> Option<Take> {
    let range = desk.range;
    let [song, tail] = frames(range.end - range.start, desk.bpm, desk.ppq, rate);
    let length = song + tail;
    // The lead, the limiter and the inserts delay the sound, and the file leaves that out.
    let late = match tap {
        Tap::Master => desk.late + limiter_latency(rate),
        Tap::Channel(index) => {
            js_round(desk.input_late[index] * rate) as usize + desk.channels[index].late
        }
        Tap::Raw(_) => 0,
    };
    let skipped = js_round(LEAD * rate) as usize + late;
    let mut player = Player::with_tap(rate, desk, tap, true);
    player.play(range.start);
    let mut sound = [(); 2].map(|()| Vec::with_capacity(skipped + length + BLOCK));
    let mut block = Block::default();
    while sound[0].len() < skipped + length {
        if sound[0].len() % (BLOCK * 256) == 0
            && !progress(sound[0].len() as f64 / (skipped + length) as f64)
        {
            return None;
        }
        player.render(&mut block);
        sound[0].extend(block.left);
        sound[1].extend(block.right);
    }
    for side in &mut sound {
        side.truncate(skipped + length);
        side.drain(..skipped);
    }
    Some(Take { sound, song, rate })
}
