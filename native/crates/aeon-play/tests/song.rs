//! Compares whole songs with the WAV export of the web version. `npm run cases:mixer` writes them.

use aeon_play::plans::{Plan, StemMode, mix_plan, stem_plans};
use serde_json::Value;

const RATE: f64 = 48_000.0;

fn compare(plan: &Plan, name: &str, web: &Value) {
    let every = web["every"].as_u64().unwrap() as usize;
    let web = &web["files"][name];
    let sound = plan.render(RATE, |_| true).unwrap();
    assert_eq!(web["frames"], sound[0].len(), "the length of {name}");
    let (mut sum, mut count) = (0.0, 0);
    for (ours, web) in sound.iter().zip(web["kept"].as_array().unwrap()) {
        for (ours, web) in ours.iter().step_by(every).zip(web.as_array().unwrap()) {
            sum += (f64::from(*ours) - web.as_f64().unwrap()).powi(2);
            count += 1;
        }
    }
    let level = 10.0 * (sum / f64::from(count)).max(1e-24).log10();
    println!("{name}: {level:.1} dBFS");
    // The limit for what went through the mixer, as in `tools/version-sound.ts`, is -60.
    assert!(level < -90.0, "{name} differs by {level:.1} dBFS");
}

#[test]
fn a_song_that_uses_the_whole_mixer_sounds_the_same() {
    let web: Value = serde_json::from_str(include_str!("mixer-web.json")).unwrap();
    let project = aeon_project::parse(include_str!("mixer-song.json")).unwrap();
    let arrangement = aeon_project::compile(&project);
    compare(&mix_plan(&project, &arrangement), "mix", &web);
    let stems = stem_plans(&project, &arrangement, StemMode::Mixed);
    assert_eq!(stems.len() + 1, web["files"].as_object().unwrap().len());
    for plan in stems {
        let name = format!("{:02} {}", plan.place.unwrap() + 1, plan.name);
        compare(&plan, &name, &web);
    }
}
