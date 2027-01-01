//! A song of the largest size that the studio takes, made of numbers from a seed.

pub const TRACKS: usize = 128;
pub const BARS: usize = 200;

pub struct Note {
    /// In sixteenths from the start of the clip
    pub step: f32,
    pub length: f32,
    /// From 0 to 1, low to high
    pub pitch: f32,
}

pub struct Clip {
    pub id: usize,
    pub track: usize,
    pub bar: f32,
    pub bars: f32,
    pub notes: Vec<Note>,
}

struct Random(u32);

impl Random {
    fn next(&mut self) -> f32 {
        // Xorshift, whose sequence is the same on every computer
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        self.0 as f32 / u32::MAX as f32
    }
}

pub fn clips() -> Vec<Clip> {
    let mut random = Random(20_270_101);
    let mut clips = Vec::new();
    for track in 0..TRACKS {
        for bar in (0..BARS).step_by(4) {
            if random.next() < 0.2 {
                continue;
            }
            let notes = (0..32)
                .map(|at| Note {
                    step: at as f32 * 2.0,
                    length: 1.0 + random.next() * 2.0,
                    pitch: random.next(),
                })
                .collect();
            clips.push(Clip {
                id: clips.len(),
                track,
                bar: bar as f32,
                bars: 4.0,
                notes,
            });
        }
    }
    clips
}
