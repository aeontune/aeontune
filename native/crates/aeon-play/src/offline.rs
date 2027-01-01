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

/// Render the range of a desk from its first tick to the end of its tails.
/// @param progress Hears the share that is done, from 0 to 1, and says whether to go on
/// @returns Nothing if it was told to stop
pub fn render(
    desk: Box<Desk>,
    tap: Tap,
    rate: f64,
    mut progress: impl FnMut(f64) -> bool,
) -> Option<Sound> {
    let range = desk.range;
    let seconds = 60.0 / desk.bpm / f64::from(desk.ppq);
    let song = js_round(f64::from(range.end - range.start) * seconds * rate) as usize;
    let length = song + js_round(TAIL * rate) as usize;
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
    let last = |side: &Vec<f32>| side.iter().rposition(|x| x.abs() > SILENCE);
    let sounding = sound.iter().filter_map(last).max().map_or(0, |x| x + 1);
    let end = length.min(song.max(sounding + js_round(PAD * rate) as usize));
    for side in &mut sound {
        side.truncate(end);
        if sounding > end {
            let fade = end.min(js_round(FADE * rate) as usize);
            for index in 0..fade {
                side[end - 1 - index] *= index as f32 / fade as f32;
            }
        }
    }
    Some(sound)
}
