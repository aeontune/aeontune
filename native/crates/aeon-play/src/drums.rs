//! The hits of a drum track, as `Transport.schedule` in `client/preview.ts` plays them

use crate::block::{BLOCK, Block};
use crate::kits::Hit;
use crate::nodes::{Biquad, EARLY, Shape};
use crate::pluck::{NoteFilter, VOICES};
use aeon_dsp::math::pow;
use std::sync::Arc;

const ATTACK: f64 = 0.001;
/// Seconds in which a recording fades at its end
const FADE: f64 = 0.025;
/// The level that a hit ends at
const END: f64 = 0.0001;

pub struct DrumNote {
    pub start: f64,
    /// Where the song or its loop ends
    pub end: f64,
    /// From 0 to 1
    pub velocity: f64,
    /// Where the lanes are read
    pub tick: u32,
    pub seconds_per_tick: f64,
}

struct Sounding {
    note: DrumNote,
    samples: Arc<[f32]>,
    peak: f64,
    duration: f64,
    rises: bool,
    hat: bool,
    lanes: Biquad,
}

/// The hits of one track
pub struct Drums {
    rate: f64,
    sounding: Vec<Sounding>,
}

impl Drums {
    pub fn new(rate: f64) -> Self {
        Self {
            rate,
            sounding: Vec::with_capacity(VOICES),
        }
    }

    pub fn add(&mut self, note: DrumNote, hit: &Hit) {
        if hit.hat {
            // A hi-hat cuts the one before it.
            for before in self.sounding.iter_mut().filter(|x| x.hat) {
                before.note.end = before.note.end.min(note.start);
            }
        }
        let length = hit.samples.len() as f64 / self.rate;
        let duration = length.min(note.end - note.start);
        if self.sounding.len() == VOICES || duration <= 0.0 {
            return;
        }
        self.sounding.push(Sounding {
            peak: hit.level * note.velocity,
            samples: hit.samples.clone(),
            duration,
            rises: hit.rises,
            hat: hit.hat,
            lanes: Biquad::new(Shape::LowPass, self.rate),
            note: DrumNote {
                end: note.start + duration,
                ..note
            },
        });
    }

    /// Forget every hit. The player has faded them out.
    pub fn silence(&mut self) {
        self.sounding.clear();
    }

    /// Replace the block, whose first frame is at `time` seconds.
    pub fn render(&mut self, block: &mut Block, time: f64, filter: Option<&NoteFilter>) {
        block.clear();
        let rate = self.rate;
        for hit in &mut self.sounding {
            hit.add_to(&mut block.left, time, rate, filter);
        }
        block.right = block.left;
        let until = time + BLOCK as f64 / rate;
        self.sounding.retain(|hit| hit.note.end > until);
    }
}

impl Sounding {
    fn level(&self, since: f64) -> f64 {
        let (peak, duration) = (self.peak, self.duration);
        if peak <= 0.0 {
            return 0.0;
        }
        let attack = ATTACK.min(duration / 4.0);
        let fall = if self.rises {
            if since < attack {
                return peak * since / attack;
            }
            attack
        } else {
            duration - FADE.min(duration / 3.0)
        };
        if since < fall {
            peak
        } else {
            peak * pow(END / peak, (since - fall) / (duration - fall))
        }
    }

    fn add_to(
        &mut self,
        output: &mut [f32; BLOCK],
        time: f64,
        rate: f64,
        filter: Option<&NoteFilter>,
    ) {
        for (frame, output) in output.iter_mut().enumerate() {
            let now = time + frame as f64 / rate;
            let since = now - self.note.start;
            if since * rate < -EARLY {
                continue;
            }
            if (self.note.end - now) * rate <= EARLY {
                break;
            }
            let since = since.max(0.0);
            // A hit that starts between two frames is read between two samples.
            let place = since * rate;
            let first = (place + EARLY) as usize;
            let share = (place - first as f64).max(0.0) as f32;
            let Some(&near) = self.samples.get(first) else {
                break;
            };
            let far = self.samples.get(first + 1).copied().unwrap_or(near);
            let mut sample = near + (far - near) * share;
            if let Some(filter) = filter {
                let note = (self.note.tick, self.note.seconds_per_tick);
                filter.tune(&mut self.lanes, note, since, self.duration, rate);
                sample = self.lanes.next(0, sample);
            }
            *output += sample * self.level(since) as f32;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: f64 = 48_000.0;

    fn hit(samples: Vec<f32>, hat: bool) -> Hit {
        Hit {
            samples: samples.into(),
            level: 1.0,
            rises: false,
            hat,
        }
    }

    fn note(start: f64) -> DrumNote {
        DrumNote {
            start: start / RATE,
            end: 10.0,
            velocity: 1.0,
            tick: 0,
            seconds_per_tick: 0.001,
        }
    }

    fn play(drums: &mut Drums, blocks: usize) -> Vec<f32> {
        let mut block = Block::default();
        let sound = (0..blocks).flat_map(|index| {
            drums.render(&mut block, (index * BLOCK) as f64 / RATE, None);
            block.left
        });
        sound.collect()
    }

    /// `npm run cases:nodes` records how the browser places a sound.
    #[test]
    fn a_hit_starts_between_two_frames() {
        let cases: serde_json::Value =
            serde_json::from_str(include_str!("../tests/nodes.json")).unwrap();
        let mut state = 7_u32;
        let mut random = || {
            state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            ((f64::from(state) / 2_147_483_648.0 - 1.0) * 0.5) as f32
        };
        let noise: Vec<f32> = (0..500).map(|_| random()).collect();
        for case in cases["placed"].as_array().unwrap() {
            let start = case["start"].as_f64().unwrap();
            let mut drums = Drums::new(RATE);
            drums.add(note(start), &hit(noise.clone(), false));
            let ours = play(&mut drums, 2);
            // Before the hit fades
            for (frame, sample) in ours.iter().enumerate() {
                let web = case["output"][frame].as_f64().unwrap();
                assert!((f64::from(*sample) - web).abs() < 1e-5, "{start}: {frame}");
            }
        }
    }

    #[test]
    fn a_hat_cuts_the_one_before_it_and_nothing_else() {
        let sound = |hat| {
            let mut drums = Drums::new(RATE);
            drums.add(note(0.0), &hit(vec![0.25; 48_000], hat));
            drums.add(note(256.0), &hit(vec![0.5; 48_000], true));
            play(&mut drums, 4)
        };
        assert_eq!(sound(true)[255..258], [0.25, 0.5, 0.5]);
        assert_eq!(sound(false)[255..258], [0.25, 0.75, 0.75]);
    }

    #[test]
    fn a_hit_fades_at_its_end_and_is_over() {
        let mut drums = Drums::new(RATE);
        drums.add(note(0.0), &hit(vec![1.0; 4800], false));
        let sound = play(&mut drums, 40);
        assert_eq!(sound[3500], 1.0);
        assert!(sound[4200] < 0.2 && sound[4799] < 0.001);
        assert!(sound[4800..].iter().all(|x| *x == 0.0));
        assert!(drums.sounding.is_empty());
    }
}
