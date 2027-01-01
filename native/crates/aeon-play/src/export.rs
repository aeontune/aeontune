//! The files of a song, as `client/wav-export.ts` makes them: their names, their common length and
//! the loudness of a mix. Writing them is left to the caller.

use crate::loudness::{Loudness, measure};
use crate::offline::{Sound, Take, frames};
use crate::plans::{StemMode, mix_plan, stem_plans};
use crate::wav::{Format, encode, file_name};
use aeon_project::{Arrangement, Project};

pub const RATE: u32 = 48_000;
/// The sounds of all files are in memory until the longest one is known.
const MAX_BYTES: usize = 3 << 29;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    /// The song as it plays. 24-bit.
    Mix,
    /// A file for each track that sounds, and for each group, all of one length. 32-bit float.
    Tracks(StemMode),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Failure {
    Cancelled,
    /// A reason for the user
    Because(&'static str),
}

pub struct Export {
    parts: Vec<(String, Sound)>,
    format: Format,
    /// Of a mix
    pub loudness: Option<Loudness>,
}

impl Export {
    /// The name and the bytes of each file, made one after another to save memory
    pub fn files(self) -> impl ExactSizeIterator<Item = (String, Vec<u8>)> {
        let format = self.format;
        self.parts
            .into_iter()
            .map(move |(name, sound)| (name, encode(&sound, RATE, format)))
    }
}

/// @param progress Hears the share that is done, and 1 while the loudness is measured. It says
/// whether to go on.
pub fn export(
    project: &Project,
    arrangement: &Arrangement,
    kind: Kind,
    mut progress: impl FnMut(f64) -> bool,
) -> Result<Export, Failure> {
    let rate = f64::from(RATE);
    let plans = match kind {
        Kind::Mix => vec![mix_plan(project, arrangement)],
        Kind::Tracks(mode) => stem_plans(project, arrangement, mode),
    };
    // A track whose instrument is missing gets no file, and the others keep their numbers.
    let digits = plans.len().to_string().len().max(2);
    let plans: Vec<_> = plans
        .into_iter()
        .enumerate()
        .filter(|(_, plan)| plan.sounds)
        .collect();
    if plans.is_empty() || arrangement.duration == 0 {
        return Err(Failure::Because(
            "Nothing to save: no track of the song makes a sound.",
        ));
    }
    let [song, tail] = frames(arrangement.duration, project.bpm(), project.ppq, rate);
    if kind != Kind::Mix && plans.len() * (song + tail) * 8 > MAX_BYTES {
        return Err(Failure::Because(
            "This song is too long to save as a multitrack. Save a stereo mix, or solo fewer tracks at a time.",
        ));
    }
    let count = plans.len() as f64;
    let mut takes = Vec::with_capacity(plans.len());
    for (done, (number, plan)) in plans.iter().enumerate() {
        let take = plan
            .take(rate, |share| progress((done as f64 + share) / count))
            .ok_or(Failure::Cancelled)?;
        let name = match kind {
            Kind::Mix => file_name(&plan.name, "aeontune"),
            Kind::Tracks(_) => {
                let name = file_name(&plan.name, "Track");
                format!("{:0digits$} {name}", number + 1)
            }
        };
        takes.push((name + ".wav", take));
    }
    if !progress(1.0) {
        return Err(Failure::Cancelled);
    }
    // All files end together, so that they line up in another program.
    let sounding = takes.iter().map(|(_, take)| take.sounding()).max();
    let cut = |(name, take): (String, Take)| (name, take.cut(sounding.unwrap_or(0)));
    let parts: Vec<_> = takes.into_iter().map(cut).collect();
    let (format, loudness) = match kind {
        Kind::Mix => {
            let heard = measure(&parts[0].1, rate, || progress(1.0));
            (Format::Pcm24, Some(heard.ok_or(Failure::Cancelled)?))
        }
        Kind::Tracks(_) => (Format::Float32, None),
    };
    Ok(Export {
        parts,
        format,
        loudness,
    })
}
