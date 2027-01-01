//! `aeon-render <project.json> <folder> [--mix] [--stems raw|dry|mixed]`
//!
//! Renders a song into WAV files with 32-bit floats: `mix.wav`, and a file for each track and group
//! with the number and the name that the web version gives it. Every line that it prints names a
//! file: `ok <file>`, or `silent <file> <tracks>` where the player does not have the instruments
//! that the file needs. `tools/compare-versions.ts` calls it.

use aeon_play::plans::{Plan, StemMode, mix_plan, stem_plans};
use aeon_play::wav::{Format, encode, file_name};
use std::path::{Path, PathBuf};
use std::process::ExitCode;

/// The rate of every saved file
const RATE: u32 = 48_000;

struct Job {
    project: PathBuf,
    folder: PathBuf,
    mix: bool,
    stems: Option<StemMode>,
}

fn job(arguments: impl Iterator<Item = String>) -> Option<Job> {
    let (mut paths, mut mix, mut stems) = (Vec::new(), false, None);
    let mut arguments = arguments.skip(1);
    while let Some(argument) = arguments.next() {
        match argument.as_str() {
            "--mix" => mix = true,
            "--stems" => {
                stems = Some(match arguments.next()?.as_str() {
                    "raw" => StemMode::Raw,
                    "dry" => StemMode::Dry,
                    "mixed" => StemMode::Mixed,
                    _ => return None,
                });
            }
            _ => paths.push(PathBuf::from(argument)),
        }
    }
    let [project, folder] = <[PathBuf; 2]>::try_from(paths).ok()?;
    Some(Job {
        project,
        folder,
        mix,
        stems,
    })
}

fn save(plan: &Plan, folder: &Path) -> Result<(), String> {
    let name = match plan.place {
        Some(place) => format!("{:02} {}.wav", place + 1, file_name(&plan.name, "Track")),
        None => "mix.wav".into(),
    };
    let missing = plan.missing();
    if !missing.is_empty() {
        println!("silent {name}\t{}", missing.join(", "));
        // A file of silence says nothing. The mix is kept for listening.
        if plan.place.is_some() {
            return Ok(());
        }
    }
    let sound = plan.render(f64::from(RATE), |_| true).unwrap_or_default();
    let bytes = encode(&sound, RATE, Format::Float32);
    std::fs::write(folder.join(&name), bytes).map_err(|error| format!("{name}: {error}"))?;
    if missing.is_empty() {
        println!("ok {name}");
    }
    Ok(())
}

fn run(job: &Job) -> Result<(), String> {
    let json = std::fs::read_to_string(&job.project).map_err(|error| error.to_string())?;
    let project = aeon_project::parse(&json).map_err(|error| error.0)?;
    let arrangement = aeon_project::compile(&project);
    std::fs::create_dir_all(&job.folder).map_err(|error| error.to_string())?;
    let mut plans = Vec::new();
    if job.mix {
        plans.push(mix_plan(&project, &arrangement));
    }
    if let Some(mode) = job.stems {
        plans.extend(stem_plans(&project, &arrangement, mode));
    }
    plans.iter().try_for_each(|plan| save(plan, &job.folder))
}

fn main() -> ExitCode {
    let Some(job) = job(std::env::args()) else {
        eprintln!("aeon-render <project.json> <folder> [--mix] [--stems raw|dry|mixed]");
        return ExitCode::from(2);
    };
    match run(&job) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("{error}");
            ExitCode::FAILURE
        }
    }
}
