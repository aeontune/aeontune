//! A kit that plays recordings. They are taken apart only when a control is turned, and once.

use crate::hat::HatParts;
use crate::shape::{Shape, colored};
use crate::tonal::Parts;
use crate::{Source, shape::PLAIN};

enum Apart {
    Tonal(Box<Parts>),
    Hat(HatParts),
}

struct Kept {
    samples: Vec<f32>,
    apart: Option<Apart>,
}

pub struct RecordedKit {
    rate: f64,
    sources: &'static [Source],
    kept: Vec<Option<Kept>>,
}

impl RecordedKit {
    pub fn new(rate: f64, sources: &'static [Source]) -> Self {
        Self {
            rate,
            sources,
            kept: sources.iter().map(|_| None).collect(),
        }
    }

    pub fn record(&mut self, sound: usize, samples: &[f32]) {
        if let Some(kept) = self.kept.get_mut(sound) {
            *kept = Some(Kept {
                samples: samples.to_vec(),
                apart: None,
            });
        }
    }

    pub fn render(&mut self, sound: usize, shape: &Shape) -> Vec<f32> {
        let Some(Some(kept)) = self.kept.get_mut(sound) else {
            return vec![];
        };
        let source = &self.sources[sound];
        if matches!(source, Source::Plain) || shape.is_plain() || !shape.is_sound() {
            return kept.samples.clone();
        }
        let strike = shape.strike();
        // The body and the tone alone need no new drum, so the recording stays as it is under them.
        if strike == PLAIN {
            return colored(kept.samples.clone(), self.rate, shape);
        }
        let apart = kept.apart.get_or_insert_with(|| match source {
            Source::Tonal(track) => {
                Apart::Tonal(Box::new(Parts::take(&kept.samples, self.rate, track)))
            }
            _ => Apart::Hat(HatParts::take(&kept.samples, self.rate)),
        });
        let struck = match apart {
            Apart::Tonal(parts) => parts.strike_again(strike),
            Apart::Hat(parts) => parts.strike_again(strike),
        };
        colored(struck, self.rate, shape)
    }
}
