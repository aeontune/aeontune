//! The files that a song is saved as

use aeon_play::export::{Export, Failure, Kind, RATE, export};
use aeon_play::plans::{Counts, StemMode, counts};
use aeon_project::{Arrangement, Project};

fn song(change: impl FnOnce(&mut Project)) -> (Project, Arrangement) {
    let mut project = aeon_project::parse(include_str!("mixer-song.json")).unwrap();
    change(&mut project);
    let arrangement = aeon_project::compile(&project);
    (project, arrangement)
}

fn save((project, arrangement): &(Project, Arrangement), kind: Kind) -> Result<Export, Failure> {
    export(project, arrangement, kind, |_| true)
}

const TRACKS: Kind = Kind::Tracks(StemMode::Mixed);

fn u32_at(bytes: &[u8], at: usize) -> u32 {
    u32::from_le_bytes(bytes[at..at + 4].try_into().unwrap())
}

#[test]
fn a_mix_is_one_file_with_its_loudness() {
    let song = song(|_| ());
    let mut shares = Vec::new();
    let saved = export(&song.0, &song.1, Kind::Mix, |share| {
        shares.push(share);
        true
    })
    .ok()
    .unwrap();
    assert!(shares.is_sorted() && shares[0] == 0.0 && shares.ends_with(&[1.0]));
    let loudness = saved.loudness.unwrap();
    assert!((-40.0..-5.0).contains(&loudness.integrated));
    assert!((-30.0..-0.9).contains(&loudness.true_peak));
    let files: Vec<_> = saved.files().collect();
    assert_eq!(files.len(), 1);
    assert_eq!(files[0].0, format!("{}.wav", song.0.title));
    // 24-bit, at the sample rate
    assert_eq!(files[0].1[34], 24);
    assert_eq!(u32_at(&files[0].1, 24), RATE);
}

#[test]
fn tracks_and_groups_have_numbers_and_one_length() {
    let song = song(|_| ());
    let saved = save(&song, TRACKS).ok().unwrap();
    assert!(saved.loudness.is_none());
    let files: Vec<_> = saved.files().collect();
    let heard = counts(&song.0, &song.1);
    assert_eq!(files.len(), heard.tracks + heard.groups);
    for (index, (name, bytes)) in files.iter().enumerate() {
        assert!(name.starts_with(&format!("{:02} ", index + 1)), "{name}");
        assert_eq!(bytes.len(), files[0].1.len(), "{name}");
        assert_eq!(bytes[34], 32);
    }
    let raw = save(&song, Kind::Tracks(StemMode::Raw)).ok().unwrap();
    assert_eq!(raw.files().len(), heard.tracks);
}

#[test]
fn a_track_without_its_instrument_gets_no_file_and_the_others_keep_their_numbers() {
    let whole: Vec<_> = save(&song(|_| ()), TRACKS).ok().unwrap().files().collect();
    let song = song(|project| project.tracks[0].preset_id = Some("turso".into()));
    let heard = counts(&song.0, &song.1);
    assert_eq!(heard.silent, 1);
    assert_eq!(heard.tracks + heard.groups, whole.len() - 1);
    let names: Vec<_> = save(&song, TRACKS)
        .ok()
        .unwrap()
        .files()
        .map(|x| x.0)
        .collect();
    assert_eq!(
        names,
        whole[1..].iter().map(|x| x.0.clone()).collect::<Vec<_>>()
    );
}

#[test]
fn a_save_can_be_cancelled_at_any_point() {
    let song = song(|_| ());
    for kind in [Kind::Mix, TRACKS] {
        for end in [0.0, 0.5, 1.0] {
            let result = export(&song.0, &song.1, kind, |share| share < end);
            assert_eq!(result.err(), Some(Failure::Cancelled));
        }
    }
}

#[test]
fn a_song_without_a_sound_says_why() {
    let muted = song(|project| project.tracks.iter_mut().for_each(|x| x.muted = true));
    assert_eq!(counts(&muted.0, &muted.1), Counts::default());
    let missing = song(|project| {
        for track in &mut project.tracks {
            track.preset_id = Some("turso".into());
        }
    });
    let heard = counts(&missing.0, &missing.1);
    assert!(heard.tracks == 0 && heard.groups == 0 && heard.silent > 0);
    for song in [muted, missing] {
        for kind in [Kind::Mix, TRACKS] {
            let Err(Failure::Because(why)) = save(&song, kind) else {
                panic!("a file without a sound");
            };
            assert!(why.starts_with("Nothing to save"));
        }
    }
}
