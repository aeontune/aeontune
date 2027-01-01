//! The patterns that LFO 1 can follow in place of a steady rate. They are written in `motion.ts`
//! in beats from the start of a bar, and the spec has them as numbers.

/// One cycle of a pattern
pub struct Move {
    pub from: f64,
    pub cycle: f64,
    /// How far the LFO swings, and the middle that it swings around, of the depth of the LFO
    pub depth: f64,
    pub middle: f64,
}

pub struct Motion {
    /// Length in beats, a whole number of bars
    pub beats: f64,
    pub moves: &'static [Move],
}

/// Where a pattern is at a beat of the song
pub struct Place {
    /// The part of the cycle, from 0 to 1
    pub phase: f64,
    pub depth: f64,
    pub middle: f64,
}

impl Motion {
    pub fn at(&self, beat: f64) -> Place {
        let at = beat - (beat / self.beats).floor() * self.beats;
        let mut found = &self.moves[0];
        for next in self.moves {
            if next.from > at + 1e-6 {
                break;
            }
            found = next;
        }
        let cycles = (at - found.from).max(0.0) / found.cycle;
        Place {
            phase: cycles - cycles.floor(),
            depth: found.depth,
            middle: found.middle,
        }
    }
}
