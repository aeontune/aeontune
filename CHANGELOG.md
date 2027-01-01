# Changelog

## 0.1.125 – 2027-01-01

### Added

- The panels of the native app move ([#233](https://github.com/aeontune/aeontune/issues/233)). Drag the name of Instruments or Mixer to the right edge to dock it beside the timeline, or lower down to dock it below, and drop it above or below another panel to change their order. A button in the bar of the panel docks it too.
- Drag the edge of a panel in the native app to set the height of the instruments or the width of the panels beside the timeline, or use the arrow keys, Home and End.
- The native app remembers the places and sizes of its panels and which instruments are folded.

The web app does not change.

## 0.1.124 – 2027-01-01

### Added

- The native app has automation ([#233](https://github.com/aeontune/aeontune/issues/233)). The curve button of a track or a group shows a lane: click to add a point, drag it, click it twice to remove it, or hold its value until the next one. The arrow keys, H and Delete do the same.
- Arm a track and turn a knob or a fader of the lane, the mixer or the instrument while the song plays to record it. One recording is one step for **Undo**.
- Knobs and faders in the native app follow their lanes, take over when they are turned, and have a button that gives the control back to the lane.
- Groups stand above their tracks in the timeline of the native app and fold them.

The web app does not change.

## 0.1.123 – 2027-01-01

### Added

- The mixer of the native app shapes the sound of tracks and groups ([#233](https://github.com/aeontune/aeontune/issues/233)): the filter, the tone with its curve, and the effects with their order, the vocal processor and the sidechain of a compressor. Everything is heard while it turns and supports Undo.
- The master of the native app shows the loudness of the last 3 seconds and the work of the limiter.
- Groups in the mixer of the native app fold their tracks.

### Fixed

- In the native app, a mouse wheel over the mixer scrolls the page and no longer moves the channels sideways.

The web app does not change.

## 0.1.122 – 2027-01-01

### Added

- The native app has the panels of Kaleva and Tuoni ([#233](https://github.com/aeontune/aeontune/issues/233)): a volume for each sound that the patterns use, and the controls of the kick, the snare and the hi-hats. They turn in the same steps and say the same as in the web version.
- Modules in the native app wear the marks of their skins, such as the stars of Otava and the warning stripes of Ukko, and knobs catch the light.

The web app does not change.

## 0.1.121 – 2027-01-01

### Added

- The native app has the rack of instruments ([#233](https://github.com/aeontune/aeontune/issues/233)). Every control of the instruments that it can play turns, switches or opens a menu, shows its value in the same words as the web version, and is heard at once. One turn is one step for **Undo**.
- Programs are stepped through, chosen from a list and reset, and a track changes its instrument. Instruments that are not in Rust yet keep their place and say so.
- Modules fold, and change their order with the pointer or the arrow keys.
- `npm run build:rack` writes the names, badges and colors of the instruments for the native app. `npm run cases:player` also checks the sections and the words for values.

### Changed

- The native app scrolls below the transport. Command-1 goes to the instruments and Command-2 to the mixer, and folds the panel that is there already.

The controls of the drum machines follow. The web app does not change.

## 0.1.120 – 2027-01-01

### Added

- The native app saves songs ([#233](https://github.com/aeontune/aeontune/issues/233), [ADR 0038](docs/adr/0038-songs-as-files-on-the-desktop.md)) with **Save** and **Save As…**, with their sounds and in the format of the web version. A crash or a full disk while it saves leaves the old file whole.
- Before a song with changes is left, the app asks whether to save it, also on **Quit**. It keeps a copy of the changes, and offers it after a crash.
- A file that something else changed is never written over without a question. The app offers to save under another name or to read the file again.
- **Find Missing Sounds…** takes the sounds that a song lacks from files that you choose.
- **Export MIDI…** writes the same bytes as the web version.

### Changed

- The native app has one song open at a time. It no longer remembers changes of a song that you left without saving.

The web app does not change.

## 0.1.119 – 2027-01-01

### Added

- The native app has **Undo** and **Redo** ([#233](https://github.com/aeontune/aeontune/issues/233)), with Command-Z and Shift-Command-Z. A turn of a knob or a fader in the mixer is one step, as on the web.
- `aeon-project` has all edits of a project in Rust, with the same locks and the same words for what it refuses. `npm run cases:project` also writes 2,200 random edits that both versions have to answer the same. The app uses those of the mixer so far, and its editors follow.

### Fixed

- New random or AI notes for some bars took the words away from the notes that the user wrote there, as in a song for Vipunen or Ilmatar. The words now stay.

## 0.1.118 – 2027-01-01

### Added

- The native app opens `.aeon` files ([#233](https://github.com/aeontune/aeontune/issues/233), [ADR 0038](docs/adr/0038-songs-as-files-on-the-desktop.md)): with **Open…**, by drop, from the last ten files or as an argument of the command. It accepts and refuses the same files as the web version, with the same words. A song that is open stays when another file cannot be read.
- Recordings of a song show in the timeline with their names. They are silent until the app can play them, and say so.
- `npm run cases:files` writes the files that both versions are tested with.

The app does not write into the files yet. The web app does not change.

## 0.1.117 – 2027-01-01

### Added

- The native app plays Ahjo Kantele, Hiisi, Ilmarinen, Kullervo, Louhi and Otava beside Ukko, and the drum machines Tuoni and Kaleva with their levels and controls ([#233](https://github.com/aeontune/aeontune/issues/233)). Warehouse Sunrise plays completely, and its mix differs from the web version by −123 dBFS. Three drum tracks of Pocket Quest and two of Clockwork Picnic are still silent.
- Rust versions of Ahjo Kantele, Hiisi, Ilmarinen, Kullervo, Louhi and Otava beside the one of Ukko, which the studio contains as WebAssembly and plays in TypeScript by default, and the controls of Kaleva in Rust ([#228](https://github.com/aeontune/aeontune/issues/228)).

### Fixed

- Ilmarinen can restart after playback stops during the last few milliseconds of its tail.
- A program sounds the same on every processor. Some values were worked out with a last digit that depends on it, which could move the end of an attack by one frame. Controls that you turned keep their exact value.

## 0.1.116 – 2027-01-01

### Added

- **Save WAV** in the native app ([#233](https://github.com/aeontune/aeontune/issues/233)): a stereo mix with its loudness and true peak, or an archive with a file for each track and group, as in the web version. It shows the progress, can be cancelled, and leaves no half file behind. It saves the song as the mixer has it.
- Tracks whose instrument is not in Rust yet are silent in the mix and get no file in the archive. The dialog says how many.

The web app does not change.

## 0.1.115 – 2027-01-01

### Added

- The native app has a window ([#233](https://github.com/aeontune/aeontune/issues/233)). `npm run start:desktop` opens it. It plays the three example songs, with the transport, the space bar, the loop, the play marker, the timeline with zoom and overview, and the mixer with faders, trim, pan, mute, solo and meters. It follows light and dark mode of the system or a choice, and plays through a chosen audio device.
- Tracks whose instrument is not in Rust yet are silent and say **Not available yet**. So far only Ukko plays, so much of the example songs is missing. Changes in the mixer last until the app is closed.
- The player can pause and go on with every note and tail as it was.

The web app does not change.

## 0.1.114 – 2027-01-01

### Added

- Live sound for the native app, `desktop/devices` ([#233](https://github.com/aeontune/aeontune/issues/233), [ADR 0039](docs/adr/0039-player-of-the-native-app.md)): the choice of a device, position, meters and the load of the audio thread. Songs change while they play. It handles devices that are unplugged, change their sample rate or go quiet. It has no window yet.
- CI checks and tests the native app on macOS.

### Changed

- Filters that move take less time in the player in Rust. The sound is the same.

The web app does not change.

## 0.1.113 – 2027-01-01

### Added

- `npm run compare:versions -- <song> --version rust` compares the sound of the native app with the web version ([#233](https://github.com/aeontune/aeontune/issues/233), [#234](https://github.com/aeontune/aeontune/issues/234)). It lists what needs an instrument that Rust does not have yet instead of comparing it.
- `aeon-render` in `desktop/render`, the command behind it, renders a song into WAV files without a window.

The web app does not change.

## 0.1.112 – 2027-01-01

### Added

- The player and mixer of the native app, `native/crates/aeon-play` ([#233](https://github.com/aeontune/aeontune/issues/233), [ADR 0039](docs/adr/0039-player-of-the-native-app.md)): channels, groups, sidechains, automation, all effects, the limiter, and the mix or tracks as WAV data. It plays Ukko and the plain sound. Tracks with other instruments stay silent until those are ported. It has no window and no audio device yet.
- Tests that hold it to the web version: the nodes of the browser one by one, each effect, and a song that uses the whole mixer, which differs by less than −100 dBFS. Others change songs while they play and look for clicks and for memory that is allocated.
- `npm run mixer-song` writes that song as an `.aeon` file. A [skill for coding agents](.agents/skills/aeontune-player-sync/SKILL.md) describes how to change both players together.

The web app does not change.

## 0.1.111 – 2027-01-01

### Added

- The project model in Rust for the native app, `native/crates/aeon-project` ([#233](https://github.com/aeontune/aeontune/issues/233)). It reads a song, checks it and gives the notes that it plays. It does not edit, save or play yet.
- `npm run cases:project` writes more than 3,600 cases from the TypeScript model, which the Rust model has to answer the same. CI runs both. A [skill for coding agents](.agents/skills/aeontune-project-sync/SKILL.md) describes how to change them together.
- The plan of the native app, which is built before the Tauri version, and decisions for its files ([ADR 0038](docs/adr/0038-songs-as-files-on-the-desktop.md)) and its player ([ADR 0039](docs/adr/0039-player-of-the-native-app.md)).

The web app does not change.

## 0.1.110 – 2027-01-01

### Added

- Decisions for two desktop versions, one around the web studio with Tauri and one in Rust with an interface drawn by the GPU ([#232](https://github.com/aeontune/aeontune/issues/232), [#233](https://github.com/aeontune/aeontune/issues/233), [ADR 0036](docs/adr/0036-two-desktop-versions.md), [ADR 0037](docs/adr/0037-offline-desktop-and-sign-in.md)). Neither can be used yet.
- `npm run compare:features` lists the features of the studio with their state in each desktop version. A test fails when a part of the user interface document has no entry ([#234](https://github.com/aeontune/aeontune/issues/234)).
- Trials of both toolkits in `desktop/`: the studio in a Tauri window, and a timeline, a piano roll and an instrument module in GPUI with light and dark mode. `AEONTUNE_PERF` measures the frames of the second and makes a video of them.
- `npm run compare:versions` renders a song in the web and in the Tauri version and compares the files. A [skill for coding agents](.agents/skills/aeontune-version-comparison/SKILL.md) compares the versions.

The web app does not change.

## 0.1.109 – 2027-01-01

### Added

- **Engine** in the transport bar chooses between the WebAssembly and the TypeScript version of the instruments that have both, so far Ukko. It works while a song plays, holds for saved WAV files too and stays in this browser. `?dsp=ts` or `?dsp=wasm` in the address of the studio chooses for one visit.

### Changed

- **Ukko** runs as WebAssembly from a signal model in Rust, which plugins for a DAW will share ([#228](https://github.com/aeontune/aeontune/issues/228), [ADR 0035](docs/adr/0035-rust-instrument-cores.md)). Every program gives the same samples as before or differs by less than −210 dBFS, and takes less than half of the time to compute in Node. Where a browser refuses WebAssembly, the version in TypeScript plays.
- The content security policy of the app allows WebAssembly. JavaScript `eval` stays refused, and the content site is as before.
- `npm run build:native` builds the instruments in `native/`. CI checks the result.
- A [skill for coding agents](.agents/skills/aeontune-engine-sync/SKILL.md) keeps the Rust and the TypeScript version of an instrument the same.

Songs, programs and the schema version do not change.


### Fixed

- **Previews of pull requests are published again** ([#235](https://github.com/aeontune/aeontune/issues/235)). Since the Instruments page got its samples on 2026-12-31, the check of a preview artifact refused every build, because it did not know `.mp3` files. It accepts them now under `assets/`, with the same rule for names and the same limits of 20 MB and 500 files as for other files. No other kind of file was added.

### Changed

- A preview that is left out is a warning on the summary of the publication run, and the warning names the path that was refused. Before, the run was green and said only that the artifact was missing or invalid.
- CI runs the check of publication on the preview that it builds (`python3 tools/assemble-pages.py --check dist <commit>`), so a pull request that adds a file of an unknown kind fails in its own CI. A test checks every file of `site/src/assets/` against the list of kinds.

## 0.1.108 – 2027-01-01

### Changed

- **The instruments have names of their own** ([#222](https://github.com/aeontune/aeontune/issues/222), part of [#137](https://github.com/aeontune/aeontune/issues/137), [ADR 0034](docs/adr/0034-names-apart-from-ids.md)). Earlier entries of this file use the old names:
  - TB-303 is **Hiisi**.
  - TR-808 is **Tuoni**, TR-909 is **Kaleva**, TR-606 is **Sampsa** and CR-78 is **Mielikki**.
  - C-64 is **Ahjo Kantele**, and the drum kit SID is **Ahjo Vasara**.
  - The knob and the program group Autotune of Ilmatar are **Hard tune**.
- Programs: North Lead of Otava is Northern Lead. Acid 64, Wobble 64 and Clavi 64 of Ahjo Kantele are Acid Bass, Wobble Bass and Clav. Clavinet in the General MIDI list is Clavi, as in the standard.
- The Model switch of Ahjo Kantele says Early and Late in place of 6581 and 8580.
- `npm run aeon` and `npm run match` print the name of a sound beside its ID.
- The Instruments page has new pictures, and its anchors, pictures and samples follow the names. Links to the old anchors still work.
- The guide tells the old names, and the trademark notice covers every product that the site and the documentation name.

Existing songs open and sound the same, because the IDs in them stay. A track keeps the name that its project gave it. Nobody has searched a trademark register for the new names.

## 0.1.107 – 2027-01-01

### Added

- **Louhi**, an organ with nine drawbars that you pull down, a percussion of its own and a rotary speaker, with 25 programs for organ basses, house stabs, chords and techno arpeggios. Drawbars, percussion, cutoff and the speed of the speaker can be automated ([#218](https://github.com/aeontune/aeontune/issues/218), [ADR 0030](docs/adr/0030-louhi-organ.md)).
- **Trim** on every track and group in the mixer raises or lowers it by up to 24 dB in front of its effects and its fader, for sounds that are too quiet with the fader at the top, such as drum kits. Compressors that listen to the track hear it too ([#207](https://github.com/aeontune/aeontune/issues/207), [ADR 0031](docs/adr/0031-trim-of-a-channel.md)).
- **Points that hold.** A point of an automation lane can hold its value until the next one, so a filter can step from note to note with half of the points ([#211](https://github.com/aeontune/aeontune/issues/211), [ADR 0032](docs/adr/0032-held-points-and-lanes-of-the-channel-filter.md)).
- Lanes for the filter of the channel on Turso and TB-303 tracks, beside the lanes of the filter of the instrument ([#214](https://github.com/aeontune/aeontune/issues/214)).
- `npm run filter-lane` writes the filter movement of a stem into a lane of a track or a group, as points that hold, and reports how close it came for each section ([#217](https://github.com/aeontune/aeontune/issues/217)).
- Tune, Length and Tone for the closed and the open hi-hat of every drum machine ([#208](https://github.com/aeontune/aeontune/issues/208), [ADR 0033](docs/adr/0033-hi-hat-controls-and-noise-hats.md)).
- **Kohina**, a drum machine with hi-hats of full noise that stop at once instead of fading ([#213](https://github.com/aeontune/aeontune/issues/213)).

### Changed

- A song with too many points in a lane is refused with the name of the lane, its track and the limit.
- `npm run match -- --drum closed` and `open` try the controls of the hats, and compare hats that sound alone from 300 Hz up.

Existing songs sound the same. The schema version stays 2, but an older version of the app drops a trim and the hold of a point, plays the TR-808 for Kohina, and refuses a project with a turned hat. The owner approved the sound of Louhi with its first eight programs. Its other programs, the hats and Kohina are measured, and nobody has judged them by ear yet.

## 0.1.106 – 2026-12-31

### Added

- A vocal writing skill for Ilmatar and Vipunen covers syllable timing, melody, harmony and listening review ([#137](https://github.com/aeontune/aeontune/issues/137)).
- `npm run say` prints the phones for each onset in all four vocal languages. `npm run voices:stem` flags bursts and prominent partials in an isolated rendered vocal.

## 0.1.105 – 2026-12-31

### Added

- **Groups of tracks** ([#192](https://github.com/aeontune/aeontune/issues/192), [ADR 0029](docs/adr/0029-group-channels.md)). Several tracks play through one channel with one fader, pan, filter, low cut, equalizer, width, inserts and lanes, so one compressor or one filter sweep shapes a layered kick or bass. Every track keeps its own channel, and a new group changes nothing until it is turned.
- The settings of a track on the timeline have a menu for its group. Joining, leaving and making a group are one Undo step each. The tracks of a group stand next to each other below a row with its lanes, and can be folded away on the timeline and in the mixer.
- Mute silences the tracks of a group and solo plays all of them, without a change to their own switches.
- A compressor can listen to a group. One that would hear itself through groups is refused.
- **Save WAV** has a file for each group. The file of a track does not have its group in it, and a raw save leaves the groups out. The dialog says what to use for the mix.
- The song kit writes groups with `song.group`, `npm run aeon` describes them, and `npm run render` takes their names in `--only` and `--mute`.
- Projects save groups in an optional `groups` and an optional `groupId` of each track. The schema version stays 2, and a project without groups gives the same samples as before. An older version of the app drops the groups.

It is checked by measurement and in a browser. Nobody has judged it by ear yet.

## 0.1.104 – 2026-12-31

### Fixed

- **Hi-hats of different drum tracks sound together** ([#203](https://github.com/aeontune/aeontune/issues/203)). A hat cut the last hat of any drum track, so a second hat track could go silent, and even a muted track cut the hats of the others. Now a closed, pedal or open hat cuts only the last hat of its own track, in playback, Save WAV and `npm run render`.

### Changed

- A song with hats on two or more drum tracks sounds different: hats that were cut or missing are heard now, so the hats can be louder and longer. For hats that cut each other, put them on one track. A song with hats on one track sounds exactly as before. Of the example songs, Clockwork Picnic and Pocket Quest change.
- A drum machine that is saved alone no longer renders the hats of the other drum machines.

Nobody has judged the change by ear yet.

## 0.1.103 – 2026-12-31

### Added

- **Tone for each channel** ([#188](https://github.com/aeontune/aeontune/issues/188), [ADR 0024](docs/adr/0024-tone-of-a-channel.md)), with a button beside Filter and Effects. A curve shows what the low cut and the equalizer do.
- **A low cut that opens fully.** It runs from 10 Hz to 10 kHz with a slope of 12, 24 or 48 dB per octave, apart from the channel filter, and at Open the sound is untouched. It has an automation lane on every track, the TB-303 and Turso too.
- **An equalizer of four bands**: a low shelf, two bells and a high shelf of up to 18 dB each.
- **Width and Spread.** Width scales the stereo image of a sound from mono to 200 %, and Spread widens a mono sound. Neither changes what a mono speaker plays.
- The settings are part of the project as `tone`, and playback, Save WAV and `npm run render` follow them. The skills for .aeon files and song conversion describe them. A project without them sounds exactly as before.
- **One Sampo track holds several loops** ([#190](https://github.com/aeontune/aeontune/issues/190), [ADR 0026](docs/adr/0026-several-loops-in-one-sampler.md)). The grooves, fills and endings of a break can be on one track, up to 32 loops, and each pattern plays its own. They share the controls of Sampo, the mixer channel, the effects and the lanes.
- The panel of Sampo has a **Loops** section to choose, name, add and remove loops. Remove says how many patterns play a loop and asks before it takes them too, and Undo brings everything back in one step.
- **Loop of the pattern** above the piano roll chooses the loop that a clip plays. Clips and patterns show the name of their loop on a track with several.
- The song kit writes several loops on one track with `song.loop` and patterns of your own on them with `song.slices`. `npm run aeon` warns of a loop that no note plays and of notes without a slice.
- **Steady filter in Ukko** ([#191](https://github.com/aeontune/aeontune/issues/191), [ADR 0027](docs/adr/0027-steady-filter-and-wobble-patterns.md)), a Behavior switch of its filter. The cutoff can be turned over its whole range under a wobble: the sub goes around the filter and the distortion, and the resonance is limited, so the level stays even. The switch is at Classic by default.
- **Wobble patterns** for LFO 1 of Ukko: seven patterns of one or two bars whose rate, depth and opening change from step to step. They stay on the bars after a seek. Velocity can open the filter, so each written note has an opening of its own.
- **An arpeggiator in Ukko**, as in Otava and Kullervo, and **eleven programs**: six wobble basses and five wobble arpeggios. Older programs and saved patches sound exactly as before.
- **Lanes for the controls of an instrument** ([#189](https://github.com/aeontune/aeontune/issues/189), [ADR 0025](docs/adr/0025-lanes-for-controls-of-an-instrument.md)). A wobble can change its rate and depth from note to note, and a voice its size, breath or brightness within a phrase, on one track. Turso has lanes for the level of the sub and for Depth and Rate of the wobble, Ilmatar for Size, Tension, Breath and Bright, Vipunen for Formant, Noise, Pink noise, Triangle, De-ess, Smooth and Bright, and Ilmarinen for Tone. Ukko has them for the cutoff and the resonance of its filter, the level of the sub, and the depth, rate and pattern of its wobble. The menu calls the two filters of such a track Ukko cutoff and Filter cutoff.
- The menu of lanes has a group for the channel and one for the instrument, and a dot marks the lanes that have points. A switch is drawn and recorded in steps.
- **Four clean vocoder programs for Vipunen** ([#193](https://github.com/aeontune/aeontune/issues/193)) in a new category, House: House lead for one sung line, House chord for full chords, Chrome voice to cut through a mix and Satin voice, soft and dark.
- **De-ess, Smooth and Bright** in Vipunen. De-ess lowers an S without the vowel and lets Sibilance change its sound and not its loudness ([#187](https://github.com/aeontune/aeontune/issues/187)). Smooth takes away the undertone between the notes, and Bright tilts the sound to the treble or away from it. All three are at 0 by default, and the older programs give the same samples as before.
- `npm run voices` measures how clean a program of Vipunen is: dips inside words, sound between the partials and the level of an S.
- **Vocal, an insert for voices** ([#194](https://github.com/aeontune/aeontune/issues/194), [ADR 0028](docs/adr/0028-vocal-processor.md)). It turns an untreated recording of one voice into a finished vocal, and works on Vipunen and Ilmatar too: pitch correction to a key and a scale, from hardly any to hard, a de-esser that leaves the vowels alone, a compressor with one amount, and doubles at the sides that cancel in mono. It has three presets: Natural lead, Hard tuned and Backing vocal.
- Vocal is 36.6 ms late, and every other channel waits for it, so the song stays in time. A saved file leaves the delay out. While a project has the insert, an instrument that is played live answers later by the same time.

### Changed

- A compressor that listens to another track hears the low cut and the equalizer of that track, as it hears its filter.
- Projects save further loops in an optional `moreLoops` of the track and an optional `loopId` of the pattern. The schema version stays 2, and a project with one loop sounds exactly as before. An older version of the app plays only the first loop.
- A change of the pitch, level or pan of a slice no longer writes the pattern of the loop again, so velocities that you changed stay.
- The song conversion skill treats Sampo and drum machine patterns as equal choices for a breakbeat, and the closer one wins. Other drums are still patterns first.

The owner has approved the new sounds of Ukko and Vipunen from listening files. The rest is measured, and nobody has judged it by ear yet. An app from before this version drops the tone, the new lanes and the further loops, and does not open one with Vocal when it opens such a project.

## 0.1.102 – 2026-12-31

### Changed

- **The song conversion skill has the lessons of the first accepted songs** ([#137](https://github.com/aeontune/aeontune/issues/137)): turning a kick before layering it, one Turso track for a bass whose filter moves, overtones that look like major thirds, levels of the vocals for each section, and what AeonTune cannot do yet. A new step describes the rounds with the owner, with one file that plays the original, the last and the new version in turn. The studio has not changed.

## 0.1.101 – 2026-12-31

### Added

- **Ilmatar**, a voice that hums and sings ([#180](https://github.com/aeontune/aeontune/issues/180)). It sings the words of its notes in English, Finnish, French and German, and without words it hums or holds a vowel. It is computed from vocal folds, a mouth and a nose, without recordings, a trained model or a service, and it imitates no singer. It has 21 controls and 24 programs, from Studio voice and Hard tune to Humming and Backing choir.
- **Autotune** goes from hard steps between the notes to free singing with glides and vibrato. **Color** lets held notes swell and change, and **Turns** lets long notes visit a neighbour of the melody. Turns is 0 in the choirs and can be turned off anywhere.
- A track that plays Ilmatar has the **Words** line above its piano roll, as Vipunen has.
- Ilmatar has a skin and a badge of its own: a sky at dawn over the sea, and a singing bird.
- **The kick and the snare of every drum machine have controls** ([#178](https://github.com/aeontune/aeontune/issues/178), [ADR 0023](docs/adr/0023-kick-and-snare-controls.md)). The kick has Tune, Length, Body for the weight under its click and Fall for how long its pitch comes down. The snare has Tune and Length, up to a long tail of noise. One drum track can now do what took several on top of each other. They work on the recorded TR-808 and TR-909 too: the tone is played again under the click as it was recorded. The click itself is not tuned.
- The settings are part of the project as `drumShapes`, and playback, Save WAV and `npm run render` follow them. A project without them sounds exactly as before.
- `npm run match` also turns the controls of the kits that come closest to a kick or a snare, and lists the settings.
- **Turso, a rhythm bass** ([#179](https://github.com/aeontune/aeontune/issues/179)). A sub, a body and an attack in one instrument, with a level for each, 41 controls and 20 programs: rolling, offbeat, plucked, funk, distorted and deep. It reads its playing from ordinary notes: a very short note is damped, a quiet one is a ghost note, an accent opens the filter and a row of accents opens it further, and notes that overlap slide. Velocity changes the tone as well as the level, and the sub stays even under all of it.
- **The filter of Turso has automation lanes.** Cutoff, Resonance, Env mod, Decay and Accent of its panel follow their lanes, take over when turned and record, as on the TB-303. Other engines can take this up later ([ADR 0021](docs/adr/0021-lanes-of-an-instrument-filter.md)). The project format has not changed.
- **The step editor of mono tracks has ghost notes and repeats.** Ghost makes a step quiet, and Repeats plays it up to four times within the step. They are there for every mono sound but the TB-303, with the keys G and R.
- **The Instruments page presents Turso and Ilmatar** with their pictures and four samples each, and shows the drum machines with their new kick and snare sections. The features page mentions all three.

### Changed

- `npm run aeon` no longer warns of missing words on a track of Ilmatar, which can hum.

Vipunen shares its words with Ilmatar and sounds exactly as before. The owner has heard short examples in English and Finnish. Nobody has heard French or German yet.

## 0.1.100 – 2026-12-31

### Added

- **Vipunen speaks and sings German** ([#163](https://github.com/aeontune/aeontune/issues/163)). Choose it with the Language switch. It knows long and short vowels, the umlauts and ß, the two sounds of CH, SCH, ST and SP, Z, the E without stress and the consonants that lose their voice at the end of a word, and the Words line splits German words into syllables. A long word made of several is read as one word, which can come out wrong: spell it as it sounds. Nobody has heard German yet.
- **The Instruments page can be heard** ([#171](https://github.com/aeontune/aeontune/issues/171)). Every instrument that makes a sound of its own has samples to play, 39 in all: a beat for each drum machine, and lines, chords and words for the others, named by their programs. The music is original, and each sample is the instrument alone. Nothing is loaded before the first press, and one sample plays at a time.
- `npm run site:samples` renders the samples with the sound of the studio from the notes in `tools/instrument-samples.ts`. Run it for an instrument whose sound changes. A test fails when an instrument has no sample or a file is missing.
- **The guide shows how to write songs with Claude or Codex** ([#170](https://github.com/aeontune/aeontune/issues/170)): how to set up the agent with the skill for .aeon files, prompts for a new song and for changes, and how to move the file to the studio and back. It says that prompting in the studio itself is planned and not available yet. The features page links to it.
- **A shared link shows a picture of its page** ([#174](https://github.com/aeontune/aeontune/issues/174)). Every page of the site and the studio has a card of its own with its name, a line of text and a picture from the studio, and `npm run social-cards` draws them.
- Every page names itself for search results and has its canonical address, Open Graph tags and schema.org data. The site has an icon for the home screen of a phone and a `robots.txt`.
- A sitemap is ready and is written once search engines are let in. The pages keep their `noindex` until the owner clears the product name.

### Changed

- French and German share one reader of rules. French sounds as before.
- The guide matches the studio again: the Instruments panel with its modules and programs, the drum sequencer, the dice button, the effects and the WAV button. Its pictures are new, and the features page shares them.
- The front page, Features, Instruments, Guide and About have more telling names in the browser tab, and Features, Guide and About have new descriptions.

In the studio itself only Vipunen changes. The rest is on the site.

## 0.1.99 – 2026-12-31

### Added

- **The site has an Instruments page** ([#168](https://github.com/aeontune/aeontune/issues/168)). It presents every instrument of the studio by category, from the drum machines to external MIDI gear, with a picture of its module in the rack, what it is for and its number of programs. The header, the front page and the features page link to it. A test fails when an instrument is missing from the page or a number of programs is old.

## 0.1.98 – 2026-12-31

### Added

- **Every instrument of the rack has a skin of its own** ([#166](https://github.com/aeontune/aeontune/issues/166)). The faceplate of a module shows what the instrument is: the night sky of the Plough for Otava, a storm with lightning yellow for Ukko, a black panel between wooden cheeks for Kullervo, iron, copper and embers for Ilmarinen, the beige case and blue screen of a home computer for the C-64 and the SID kit, a sampler of the 1980s with a floppy drive for Sampo, moss green and gold for Vipunen, a sound module of the 1990s for General MIDI and the GM kit, and a petrol utility box for MIDI. The TB-303 is a glossy silver box with acid yellow, and the TR-808, TR-909, TR-606, CR-78, Chip and Hex each have their own look. A skin sets the colors of the plate, the name strips, the program display and the knobs, and is drawn with gradients alone. Each is an own design and copies the panel of no real device.
- The title strip of a module keeps the color of its track, and a track of recordings and the Glass pluck keep the plain look.

### Accessibility

- A test measures every skin: text keeps a contrast of at least 4.5 to 1 on its plate, under the gloss too, and the focus ring, the edges of controls and the pointers of knobs keep 3 to 1. With `prefers-contrast: more` or forced colors the modules show the plain look of the studio.

The skins are checked in Chromium only, below and beside the timeline and at the width of a phone.

## 0.1.97 – 2026-12-31

### Added

- **The Save WAV dialog shows the loudness of a stereo mix.** After the save it stays open with the loudness in LUFS and the true peak in dBTP of the file, measured by ITU-R BS.1770-4.
- **The master strip shows two numbers** under the meter: the loudness of the last 3 seconds in LUFS and how much the limiter takes off, in dB.

### Changed

- **The limiter of the output is a true-peak limiter of AeonTune's own** in place of the compressor node of the browser ([#158](https://github.com/aeontune/aeontune/issues/158), [ADR 0020](docs/adr/0020-master-bus.md), proposed). It keeps the output under a ceiling of −1 dBTP with a look-ahead of 1.5 ms, leaves what is under the ceiling untouched, and gives the same result in every browser and in a saved file. The gain of 3.23 dB that the old limiter added stays, so the example songs keep their loudness and peak within 0.01 dB. The play marker, the lyrics, recorded takes and MIDI output count the 2 ms of the limiter.
- **A saved mix starts on the first tick**, as the files of a multitrack save do. It was 6 ms late, which was the delay of the old limiter. Its first 100 ms no longer rise by 2.5 dB either: the old limiter started under its gain.
- Where the browser cannot load the limiter, playback uses the old one, and a stereo mix is not saved: the dialog shows an error instead of a file with another limiter. Tracks saved one by one have no limiter, as before.

This is phase 1 of the master bus ([#164](https://github.com/aeontune/aeontune/pull/164)). It is verified by measurement in Chromium, and nobody has judged it by ear yet.

## 0.1.96 – 2026-12-31

### Added

- **Vipunen has a Low cut.** A control in the Amp group takes the bottom out of the voice, 24 dB for each octave under a frequency from 50 Hz to 800 Hz, before the compressor. At 0 it is off, and a project without it sounds as before.
- **Announcer**, a program of Vipunen in the Robot category: a thin and bright machine voice for short phrases over a track, with nothing under 250 Hz, where the kick and the bass are. Write a syllable for each note and keep most of them on one pitch ([#160](https://github.com/aeontune/aeontune/issues/160)).

## 0.1.95 – 2026-12-31

### Added

- `npm run loudness` measures WAV files by ITU-R BS.1770-4: loudness in LUFS, the loudest 3 seconds, the true peak and the samples at full scale. The meter is `shared/loudness.ts`, for the studio and the tools alike.
- `npm run render -- <song.aeon> --float` writes the mix with floats, which keep what is louder than full scale.
- [WAV export](docs/WAV_EXPORT.md) has the baseline of the saved mix before the work on the master bus ([#158](https://github.com/aeontune/aeontune/issues/158)): the example songs are at −17.2 to −18.5 LUFS and peak at −4.8 dBTP without a clipped sample, and the limiter of the output adds 3.23 dB and a delay of 6 ms.

The app does not change.

## 0.1.94 – 2026-12-31

### Added

- **Tools that turn stems into a song.** `npm run transcribe` writes the drums, a line or the chords of a recording as notes, with patterns, swing, accents and slides. `npm run match` ranks the programs and drum machines of the studio against a stem.
- `npm run render` saves an .aeon file as WAV without opening the studio, whole or track by track. `npm run compare` measures the result against another recording, part by part: level, bands, width, attacks and notes.
- The song kit in `tools/` places recordings with gain and fades, plays transcriptions, slices loops and reads lyrics from SRT files.
- The skill for song conversion covers these tools and the lessons of the first whole songs.

### Changed

- The song kit and `npm run aeon` share one check of the names of sounds and controls.

The app does not change.

## 0.1.93 – 2026-12-31

### Changed

- The documents of Vipunen say that the owner has heard and approved French, and what is still open. The app does not change.

## 0.1.92 – 2026-12-31

### Added

- **Vipunen speaks and sings French.** Choose it with the Language switch. It knows nasal vowels, silent endings, accents and words such as "l'eau", and the Words line splits French words into syllables. The E at the end of a word is sung where it has a note of its own, as in "lu-ne". Liaison is not made.

## 0.1.91 – 2026-12-31

### Added

- **Vipunen has a mixer for its carrier.** Triangle adds a triangle at the pitch of each note, and Pink noise adds noise without turning the notes down.
- **Compress**, one control in Vipunen that evens out the syllables of the voice, with automatic make-up gain.
- Nine programs for Vipunen: soft, feminine machine voices (**Silk voice**, **Velvet voice**, **Breath voice**, **Night voice**), leads for a full mix (**Clear lead**, **Warm lead**, **High lead**) and two choirs (**Air choir**, **Silk choir**).

Songs and programs that do not use the new controls sound exactly as before.

## 0.1.90 – 2026-12-31

### Added

- **A skill for coding agents to write .aeon files**, with the project format, how to write for each instrument and a generated list of every drum machine, program and control.
- `npm run aeon` checks a song and writes, packs or describes an .aeon file, recordings included. It names programs and controls that the studio does not have, which an import accepts in silence.
- The song kit in `tools/` writes for every instrument of the studio, with turned controls, words on notes, lyrics and all channel effects.

## 0.1.89 – 2026-12-30

### Added

- **Ilmarinen**, a machine guitar: a hard, distorted guitar that is played from notes, computed without recordings of a guitar. It has 35 controls and 23 programs, from Tight riff and Machine chug to Singing lead, Open chords and Flanger wall.
- Notes shorter than a sixteenth are played **muted** and longer ones ring. The Mute switch of the instrument moves the limit or turns it off.
- **Bends and slides:** a note that starts before the one before it ends moves the string to its pitch without a new pick.
- **Scrapes of the pick** on the keys below E1: even keys rise and odd keys fall.
- **Power chords** from single notes, and **chords of up to six strings** through one amplifier.
- A **flanger** and a **wah** in the instrument, each before or after its drive. The wah can follow how hard you play.

## 0.1.88 – 2026-12-30

### Fixed

- **Saved WAV files have every synth note at its place.** The notes of the synth engines and the TB-303 in the first seconds of a song could be late or missing in the file. Save a song again if its synths play from the start.
- Two WAV saves of the same project have the same samples.
- Simple drum sounds with noise sound the same each time.

## 0.1.87 – 2026-12-30

### Added

- **Automation of volume and pan** on every track, audio tracks included. Draw the lanes on the timeline, or arm the track and move its fader or pan in the mixer while the song plays. A lane takes the place of the fader or the pan from its first point on. Playback, loops, seeks and saved WAV files follow it.
- A fader or pan with automation follows its lane and shows a dot. Move it to take over, and return with **Back to volume automation** or **Back to pan automation**.
- The curve of a track names the values of its points: dB for volume, left and right for pan, and percent for the others.

### Changed

- The track shows the lane that is being recorded.
- Knobs that follow their automation move smoothly in place of once per beat.

## 0.1.86 – 2026-12-30

### Added

- **Gain and fades for audio clips.** Drag the round handles at the upper corners of a clip, or set the gain and the seconds in the Note editor panel. Fades stay at the edges of a clip when it is moved or cut.
- **Import of several recordings at once.** Choose or drop the stems of a song, and each gets an audio track with its name, all from the same bar. Files that cannot be imported are named, and the others still come in.
- **Reverb** as a channel effect, with decay, damping, pre-delay and wet mix.
- **Compressor** as a channel effect, with threshold, ratio, attack, release and make-up. It can listen to another track as its sidechain, so a pad ducks under the kick, also while the kick is muted.
- A WAV save of single tracks keeps the ducking of the mix.
- **Lyrics** of a song as timed lines, with a lane on the timeline and a Lyrics panel that follows playback. Time a pasted text by tapping along while the song plays, and import and export SRT files with an offset for the recording.
- The section roles verse, pre-chorus, chorus and bridge, and a **Role** menu for sections.

### Changed

- A WAV file can be up to 256 MB, in place of 64 MB. An import stops before the sounds of a project exceed 1 GB, or 3 GB of memory.
- The waveform of a clip has the full width of the clip.

### Fixed

- The first sample of an audio clip no longer plays at full level before its fade.

## 0.1.85 – 2026-12-30

### Added

- **Remove unused sounds** in Projects frees the browser storage of recordings and imported sounds that no saved project uses, in any account of the browser, and that the open project and its Undo do not need. It shows how many sounds go and their size, and asks first. While AeonTune is open in another tab it removes nothing. Recordings from before version 0.1.83, which no project can open any more, go with it.

## 0.1.84 – 2026-12-30

### Added

- `npm run analyze:stems` reads the structure of a song from a folder of multitrack stems: tempo and drift, bar lines, an estimate of the key, and which stem plays in which bar. It needs `ffmpeg` and runs on the computer only.
- A skill for coding agents that describes how a finished song becomes an AeonTune project, with the steps that still need tools and what the studio cannot do yet.

## 0.1.83 – 2026-12-30

### Changed

- **An .aeon file carries the sounds of the song.** It is a ZIP archive with the project and the files of its audio clips and sampler loops, so a song opens on another computer with everything it plays. Sounds that are missing are named on export and import, and the rest of the song still opens.
- Imported files are kept as they are, also REX files, which were turned into WAV files before. The browser keeps each file once, also when several projects use it.
- A take at a high sample rate ends earlier than 10 minutes, at about 7 minutes and 45 seconds at 96 kHz, so that its file stays below 256 MB.
- The privacy page says that an exported .aeon file contains your recordings and imported files.

### Removed

- **Breaking:** .aeon and .json files and projects saved in the browser before this version no longer open, and there is no migration. The project schema version is 2. The example songs are written again.

## 0.1.82 – 2026-12-30

### Added

- **Vipunen**, a machine voice that speaks and sings through a vocoder. It says words in English or Finnish by rule, without samples or a service, and the notes of its track give it the pitch. It has 16 controls and 9 programs, from Speaking machine to Machine choir and Whisper. This is a spike, and nobody has listened to it yet.
- A **Words** line above the piano roll of a track that plays Vipunen. Write the words of the pattern there: every note gets a syllable in the order the notes start, and the notes show their words. A hyphen splits a word where you want it, `_` lets a note carry on the vowel before it, `+` keeps words on one note, and the last note takes every word that is left, which is how one long note says a sentence.
- Projects keep the words in an optional `lyric` of a note. The schema version stays 1, and MIDI export leaves the words out.

## 0.1.81 – 2026-12-30

### Added

- **C-64**, an instrument that models the SID sound chip of the Commodore 64 in its two versions, the 6581 and the 8580: three oscillators with sync and ring modulation, one filter, wave tables, pulse-width sweeps, hard restart and chord arpeggios of one note a frame. It has a panel of 69 controls and 57 programs: leads, basses, chord arpeggios, keys, pads, drums and effects. The chip model is written for AeonTune and plays no samples.

## 0.1.80 – 2026-12-30

### Added

- **Sampo**, a sampler for sliced loops. Every slice of a loop has a key, and a pattern of notes plays them, so the loop follows the tempo of the song, can be transposed without a change of its timing and can have its slices in another order. It has a tail that fills the holes at slower tempos, a filter, envelopes, reverse play, 13 programs, and a pitch, level and pan for each slice.
- Import of REX loops with their own slices: REX2 (.rx2) in mono and stereo with 16 or 24 bits, and the older .rex and .rcy files. WAV and MP3 loops are cut at their hits, or on every 1/4, 1/8 or 1/16.
- The piano roll of a sampler track has a row for each slice.
- Projects save the loop in an optional `sampler` of the track. The schema version stays 1, and the sound stays in the browser as for audio tracks.

## 0.1.79 – 2026-12-30

### Added

- **Sync** in the transport bar, for MIDI sync with hardware. **Clock source** is AeonTune, which then is the master at the tempo of the project, or a MIDI input whose clock the studio follows: Start, Continue and Stop of the device start and stop the song, its song position sets the place, and the tempo in the display is the tempo of the device. **Send clock to** has a box for every MIDI output, and each chosen one gets clock, start, stop and the place of the song, also while the studio follows a device. The choice stays in this browser under `aeontune.midi-sync.v1` and is not part of a project. Audio clips and tempo-synced sounds keep the tempo of the project. It needs a browser with Web MIDI and has not yet been tested with hardware.

## 0.1.78 – 2026-12-30

### Added

- **Save WAV** beside the .aeon and MIDI buttons saves the sound of the song ([#126](https://github.com/aeontune/aeontune/issues/126)). **Stereo mix** is one 24-bit file with the song as it plays. **Multitrack** is a ZIP archive with a 32-bit float file for each track that sounds, all of the same length: as in the mix, without its effects, or raw, which is the instrument alone without automation, filter, effects, fader and pan. The song renders in the browser faster than it plays, with a progress bar and **Cancel**, and nothing is uploaded. Tracks of the MIDI instrument are left out.
- The note editor has a button that saves the pattern as a raw WAV file.

### Changed

- A mixer channel that is new to a playing song starts at its level, pan and filter and no longer fades to them from full level.

## 0.1.77 – 2026-12-30

### Changed

- Git ignores a `work/` folder at the root, for source material that stays out of the repository.

## 0.1.76 – 2026-12-30

### Security

- The app and the content pages carry a content security policy. Scripts, style sheets, images and fonts come from the site only, with the analytics script as the one exception on the public content pages. Inline scripts, `eval` and style attributes in markup are refused, and pages connect to the site and the API only, and content pages to the analytics collector.
- The app no longer loads the Umami analytics script, so no script of another party runs where people are signed in. Content pages still count page views, and the privacy page says so.
- The app does not start inside a frame of another page.
- Every answer of the API forbids framing, type sniffing and embedding by other sites, and tells browsers to keep to HTTPS.
- A frontend security review in `docs/SECURITY.md`, with what is fixed and what the owner still decides.

### Changed

- On content pages the analytics script loads at the end of the page in place of the head, after the policy.
- Updated `minimatch`, which the linter uses, for a moderate security advisory.

## 0.1.75 – 2026-12-30

### Added

- Three example songs in `examples/songs` to open with **Import project**: Clockwork Picnic, Pocket Quest and Warehouse Sunrise. They are original pieces that use Otava, Ukko, Kullervo, seven drum machines and the TB-303, and they are built from sources with `npm run examples:songs`.
- The space bar plays and pauses: it starts the song or the loop, whichever played last, and pauses and resumes it.
- A play marker on the timeline: a line over the tracks at the place that plays, with a grip in the ruler. Drag the grip or select a place on the ruler to choose where the song starts to play, also while it plays. **Stop** returns the marker to where the song started, and a second **Stop** to the start.
- New songs use the new instruments. The drums of the local generator and of a described song play one of five drum machines, and the bass, chords and lead each get an Otava or Ukko program that suits the part. Every generated song draws a seed of its own. Random Acid picks TR-909, TR-808 or TR-606 from its seed, and the same seed still gives the same song.
- A dice button in the note editor writes random notes for a piano-roll or chord track: a bass line, chords or a melody on the key and the chords of the selected clip, or of the loop. In the pattern workflow the dice of a bar does the same. Notes that you wrote or locked stay, and one Undo takes it back.
- **Instruments** is a new panel with a module for each track: its instrument, its programs and its own controls. Fold a module, drag it by its grip to change the order of the tracks, and resize or collapse the whole rack.
- **Otava**, a seven-saw polysynth with a filter, chorus, echo and arpeggiator, and 36 programs, 17 of them arpeggio sounds.
- **Ukko**, a wavetable synth for wobble basses and build-up effects, with tempo-synced LFOs, a Ramp for risers and 47 programs.
- **Kullervo**, an analog-style polysynth for massive pads, brass swells and ladder basses, with unison, drifting voices, a string ensemble, echo and reverb, and 84 programs, among them 17 string sounds from plain analog strings to a string machine, 9 filter sweeps and 22 arpeggio sounds at every rate from quarter notes to thirty-seconds.
- Five synthesised drum machines without samples: **CR-78**, **TR-606**, **Chip**, **SID** and **Hex**.
- **General MIDI**, an instrument with the 128 standard programs in their 16 families, from Acoustic Grand Piano to Gunshot. The sounds are simple synthesised approximations without samples. MIDI export writes the program of such a track as a Program Change, so another player picks the same instrument.
- **GM**, a drum kit with a sound for every key of the General MIDI percussion map, 35 to 81.
- **MIDI**, an instrument that plays external synths and drum machines through Web MIDI in place of a sound of the browser, on melodic and drum tracks. Its module has the output port, the channel, the input port of a keyboard that plays through to the output, **Panic** and the state of the connection. The channel is saved with the project, and the ports stay in this browser. It needs Chrome, Edge or Firefox, and it has not yet been tested with hardware.
- Arpeggios can play in random order and at 1/4, 1/32 and triplet rates.
- A sidebar for the assistant with the conversation, a prompt and earlier chats of the visit. It holds AI edit where that is available.
- Projects save the program and controls of a synth engine in an optional `patch` of the track.
- **Env mod**, **Decay** and **Accent** of the TB-303 have automation lanes beside Cutoff and Resonance. Their knobs in the instrument module follow, take over and record the lanes.
- The curve button of a track is filled and coloured when the track has automation, and its tooltip counts the lanes.
- A proposal in **Describe a song** plays with the synth engines and the drum machine that the song gets in the studio.
- **Audio tracks**. An empty track becomes one from **Audio** in its instrument menu. Import MP3 and WAV files up to 64 MB and 10 minutes from the module of the track, from an empty bar or by dropping a file on the track, or choose an input and record a take while the song plays. Clips show their waveforms, move by their grip, also between audio tracks, and are cut at both edges. They play through the mixer channel of the track with its filter, effects, mute and solo. Recordings stay in the browser: a project and an .aeon file have their names and places without their sound, and a clip whose sound is missing is marked and silent. MIDI export and the AI assistant leave audio tracks out.
- Projects describe audio tracks with `kind: 'audio'` and the optional lists `audio` and `audioClips`. The schema version stays 1.

### Changed

- A pattern can be longer than its bars: the length menu of the pattern workflow goes on in whole bars up to 8, and a longer pattern takes the free bars after its placements.
- An empty track that becomes a TB-303 opens in the step sequencer, as a generated TB-303 track does.
- **Delete track** in the settings of a track takes the track away with its clips and the patterns that no other track plays. Undo brings it back, and a locked track or a track with a locked note stays. Projects get the edit `delete-track`.
- **+** next to **Track** adds an empty track at once and opens its settings, in place of a form. An empty track can become a drum track or a melodic track from its instrument menu.
- Tracks keep the order that you give them on the timeline, in the mixer, in the rack and in exported MIDI. Drum tracks no longer move to the top.
- Below the timeline the instrument modules wrap to rows, so the rack no longer scrolls sideways. A module that is wider than the rack takes a row of its own and wraps its sections.
- Menus open as lists in the look of the studio in place of the menus of the system, with the arrow keys, typing, Enter and Escape as before.
- The TB-303 panel and Drum volumes moved from the mixer to the instrument rack.
- **Sub bass**, **Deep sub**, **Bright arp** and **Warm pad** are now programs of the synth engines: Sub Bass and Sub Sine of Ukko, and Bright Arp and Warm Pad of Otava. A project that used the old sounds opens with these programs, and so does a bass or chord track without a sound. The arpeggiator settings of Bright Arp are saved with the project.

### Fixed

- A held note no longer goes missing when the page hangs past its start while the song plays. It starts as soon as the page is back, with what is left of it, and notes are queued 180 ms ahead in place of 120 ms.
- A track that changes from an arpeggio program to a sustained one while the song plays sounds its held chord at once, in place of silence until the next note starts.
- The studio no longer draws the timeline, the mixer and every instrument again on each beat while a song plays, which made edits and program changes stutter in songs with many instruments. Only the bar display follows the beat, and the knobs of an instrument are drawn again only when its own sound changes.
- The play marker moves without laying out and painting the timeline again on every frame.
- The **Bars** menu of the assistant stays inside the sidebar.
- The note editor no longer adds a note when a note is dragged or stretched and released over the grid. A note is added only by a press and a release on the same empty place, and the edge that stretches a note is easier to grab.
- An automated knob shows its own value before the first point of its lane, as playback uses it, and no longer zero.

## 0.1.74 – 2026-12-30

### Added

- A proposal in **Describe a song** can be heard before it becomes a project. The play button plays the song from the start, and each section plays it from there.

## 0.1.73 – 2026-12-29

### Added

- Each version in **AI edit** has a play button that loops its bars with the other tracks. A button beside **Current** plays the bars as they are now. Switching while the loop plays keeps the place.

## 0.1.72 – 2026-12-29

### Added

- **Administration** shows the AI requests and cost of the month, by account, and has a **Stop AI** button. Only the database owner can turn AI on again.
- Acceptance checks and recovery steps for AI in `docs/AI_ACCEPTANCE.md`.

## 0.1.71 – 2026-12-29

### Added

- The test service can offer **AI edit** and **Describe a song** with the test generator to signed-in beta testers. The server checks the session, the permission and every limit before each request, and the studio says which limit was reached. Production still has no AI.
- Output token limits and the highest cost of each AI request, for the budget of a later live provider.
- Database operations that turn AI requests on and off in the test database.

### Changed

- Deployment checks fail if the server may not call the AI limit functions.
- The privacy page describes what the test service records about AI requests.

## 0.1.70 – 2026-12-29

### Added

- Limits for AI requests in the database: requests of each user in a day and in a minute, running requests, the cost of one request, a monthly budget and an emergency stop. Nothing uses them yet, and AI stays disabled.

## 0.1.69 – 2026-12-29

### Added

- **AI edit** in local development proposes three versions at once and shows them side by side. Switch between the current notes and each version while the song plays, and accept the one you like. **Another version** adds more, up to six, and earlier versions stay.

## 0.1.68 – 2026-12-29

### Added

- **Describe a song** in local development: write what kind of song you want, see the proposed key, tempo, chords and sections, ask for another version, and create the project when you like it. The plan comes from a test generator, not from AI.
- The song generator can build songs from 1–16 sections in any order, including builds, drops and outros. Songs of the **Local generator** are unchanged.

## 0.1.67 – 2026-12-29

### Added

- **AI edit** in local development can change several tracks at once, and the chord progression with them. The proposal shows the old and new chords and the changes of each track. Accepting is still one Undo step.
- A request about one part, such as the bass, leaves the other chosen tracks as they are. The panel warns about tracks whose old notes may not fit new chords.

## 0.1.66 – 2026-12-29

### Added

- **AI edit** in local development: describe new notes for one track in up to 16 bars, compare the proposal with the current notes by eye and ear, then accept or reject it. Accepting is one Undo step. Notes that you wrote or locked stay as they are, and so do other tracks and bars.
- The proposals come from a test generator without network calls. The hosted service does not offer them, and live AI stays disabled.

## 0.1.65 – 2026-12-29

### Changed

- Delay and overdrive have knobs in place of number fields. They are heard while they turn, and each turn is one Undo step. Bypass is a button, and the buttons for order and removal have the icons of the other editors.

## 0.1.64 – 2026-12-29

### Fixed

- Turning an automated knob in the mixer no longer rearranges the knobs or pushes them past the edge of the channel.

## 0.1.63 – 2026-12-29

### Added

- Create reference MIDI and .aeon files for DAW acceptance and listening reviews with `npm run reference:midi`. CI checks the exported notes and metadata with an independent MIDI parser.

### Fixed

- Generated songs play the bass one octave lower, but no lower than E1. Existing projects keep their notes.

## 0.1.62 – 2026-12-28

### Added

- A pattern can be 1–16 steps long, and starts again after its last step. A 12-step line moves against 16-step drums until its run of bars ends. Steps that a shorter pattern cuts off come back when it gets longer again.
- The bin next to an unused pattern deletes it. The other patterns keep their numbers.

## 0.1.61 – 2026-12-28

### Added

- The TB-303 editor saves a bar as a `.seq` pattern file for a Behringer TD-3, and tells what the TD-3 plays differently. The file has not been tried on a real TD-3 yet.
- [A study of Behringer hardware](docs/BEHRINGER.md) lists what patterns of the TD-3, RD-6, RD-8 and RD-9 hold, and how to synchronize with them.

## 0.1.60 – 2026-12-28

### Changed

- The pictures on the front page, in Features and in the guide show the current studio, also on a phone. The guide names the current buttons.

### Fixed

- On a phone, high notes no longer cover the step numbers of the TB-303 editor.

## 0.1.59 – 2026-12-28

### Added

- Write TB-303 lines step by step. Select a step and tap a key, and set a note, tie or rest, accent, slide and octave with buttons. **Auto next** moves on after each key. The keys cover one, two or three octaves, depending on the width of the editor.
- See a line at a glance: notes sit at their pitch, and ties and slides are joined.
- Shift a line one step earlier or later, transpose it, and copy it to another bar or track.

### Changed

- The earlier mono grid is under **Note grid**.

## 0.1.58 – 2026-12-28

### Added

- Write drums on rows of 16 large steps. Tap a step to switch it on or off, or swipe across steps to paint or clear them.
- Accent drum steps with the **Accent** button, by tap or swipe. No right-click is needed.
- See the step that plays in the drum editor.
- Clear, copy, paste and randomize the steps of one drum sound.

### Changed

- The drum editor shows the main sounds and the used ones. **All sounds** shows the rest. On a phone, the selected sound has large steps and the others show their rhythm in small.
- The earlier drum grid is under **Note grid**, for notes between the steps.

## 0.1.57 – 2026-12-28

### Added

- Write notes on an empty bar to make a pattern there, and drag the edge of a pattern to repeat it. **Make unique** separates one bar from the others. An empty bar lists the patterns of the track, with the unused ones apart.
- See the notes of each pattern on the timeline.
- Hear the pattern of a bar alone in a loop from the note editor, while you edit it.
- See the whole song in small below the timeline. Drag the window on it to scroll and its edges to zoom, down to 8 pixels for each bar.
- Choose a color for each track. Its patterns, notes and mixer channel use it, and patterns differ by number and shade.
- Click the name of a drum in the note editor to hear it.
- Set the volume of each drum sound that a track uses with knobs under **Drum volumes** in the mixer.

### Changed

- Choose the drum machine only on its track. The project kit is gone, and drum tracks that followed it use the TR-808.
- The drum editor shows only the sounds of the drum machine, with kick, snare, clap and hi-hats first.
- The timeline no longer has heading rows for drums and instruments.
- Choose patterns by selecting bars on the timeline. The separate pattern list is gone, and the note editor now comes before the mixer.
- Click the name of a track to open it. Rename it in its settings.
- The app has a new look with square controls, clear boxes and one transport bar that stays in view, in the style of a modern DAW.
- Playback, Undo, Redo, Save and pattern actions are icon buttons with names and tooltips.
- Sections, bar numbers and the loop and end markers share one ruler. The markers are pins: **L**, **R** and **E**. Drag the name of a section to move it.
- A track takes one row. Its editor and workflow menus open with an arrow, like an accordion. On a phone, its sound, recording and automation open there too.
- The app has one bar for its pages in place of the menu of the content site.

## 0.1.56 – 2026-12-28

### Added

- Zoom the timeline from 50% to 800% with buttons, a two-finger pinch, the mouse wheel with Ctrl, or the keyboard. Automation lanes show beats and sixteenth notes when they have room.

## 0.1.55 – 2026-12-28

### Changed

- Set the cutoff and resonance of a channel filter with knobs in place of number fields. They follow, take over and record automation like the knobs of the TB-303.
- Choose between low-pass (LPF) and high-pass (HPF) with a slide switch in place of a menu.
- Turning a filter knob, or recording with it, switches the filter on.
- A fully open filter stays open when its mode changes, instead of silencing the channel.

## 0.1.54 – 2026-12-28

### Added

- Show the automation of a track as a curve on the timeline. Tap to add a point, drag to move it and double tap to remove it, or use the keyboard.

### Changed

- Recorded automation keeps only the points that its shape needs, so that they are easier to edit.
- The automation button of a track shows a curve instead of the letter W.

## 0.1.53 – 2026-12-28

### Added

- Pictures from the studio and fuller text on the features and guide pages.

### Fixed

- The features page no longer mentions track locking, which has no control in the studio yet.

### Changed

- Privacy requests and other messages go to aeontune@aeontune.com instead of public GitHub issues.

## 0.1.52 – 2026-12-28

### Added

- Sign out from the top menu on every page. Signing out with unsaved changes asks for confirmation first.

### Changed

- The production address is https://aeontune.com. The API, sign-in return and Umami use it. Projects saved in the browser at www.aeontune.com do not appear at the new address.
- The content pages, the sign-in page and the studio share the same top menu and footer. The studio's own menu is below it.

## 0.1.51 – 2026-12-28

### Added

- Content site with a front page, features, a first-track guide, author details, privacy, terms and licenses. The pages are written in Markdown and built with Astro.
- Umami counts each content page and the app separately.

### Changed

- The studio moves to `/app/`. The front page opens it with one button, and Google sign-in is asked for only there. Projects saved in the browser are kept.
- Link to the source code of the exact deployed version.

## 0.1.50 – 2026-12-28

### Added

- Count page views on the production site with Umami. Previews and local builds load no analytics, and query strings are left out.

## 0.1.49 – 2026-12-28

### Added

- Take over cutoff or resonance automation by turning the TB-303 knob, and return to it with one button. Any lane can be bypassed for the session.
- Knobs follow their automation during playback and show whether it is active, bypassed or armed.

### Changed

- Record automation straight from the TB-303 knobs or the knob in the lane. The recording is saved when the knob is released.
- A recording replaces the lane while the knob is held, instead of mixing its points with the earlier ones.

## 0.1.48 – 2026-12-28

### Changed

- Turn the TB-303, pan, arpeggiator gate and automation recording with knobs in place of sliders. Drag up or right to raise a value and double tap to restore it.
- Show the volume faders with a slot, a scale and a square cap, and the level meters as rows of lamps.

## 0.1.47 – 2026-12-28

### Added

- Play acid lines with a TB-303 model that has a saw or square wave, a diode ladder filter, slides without a new attack and accents that build up over consecutive steps.
- Set the waveform, Tuning, Cutoff, Resonance, Env mod, Decay and Accent of a TB-303 track. The settings are saved with the project, with Undo and Redo.

### Changed

- The TB-303 replaces the Acid bass sound. Cutoff and resonance automation turns its own knobs.
- Random Acid plays its bass and lead with the TB-303.

## 0.1.46 – 2026-12-28

### Changed

- Show more tracks at once on a phone. The sound, editor and workflow menus of a track open with one button.

## 0.1.45 – 2026-12-28

### Added

- Choose a pattern or timeline workflow for each track and switch between them without changing the music.
- Write numbered patterns for each track and choose which one each bar plays. Edits apply everywhere a pattern plays.
- Add a random drum bar or acid line in the key of the project to a pattern bank.

### Changed

- Random Acid tracks use the pattern workflow and keep every generated pattern in the banks.

### Fixed

- Keep the master channel from covering other channels on narrow screens.

## 0.1.44 – 2026-12-28

### Added

- Drag the Mixer and Note editor to the bottom or side of the timeline without interrupting playback. The browser remembers the layout.
- Save volume, pan, mute, solo and master level with the project, with Undo and Redo. Moving a fader is one Undo step.
- See fader levels in dB and peak meters for every channel and the master.

### Fixed

- Play sound on an iPhone or iPad in silent mode. Requires iOS 16.4 or newer.

## 0.1.43 – 2026-12-28

### Added

- Start a project with Random Acid: seeded drum, bass and lead patterns with accents, slides, sections and filter automation. The same seed recreates the same song.

## 0.1.41 – 2026-12-28

### Changed

- Delete expired sign-in sessions and login transactions hourly while the API runs, in addition to startup.

## 0.1.40 – 2026-12-28

### Added

- Add, reorder, bypass and remove Delay and Overdrive on mixer channels. Effect settings and order are saved with the project and support Undo and Redo.

## 0.1.39 – 2026-12-28

### Added

- Shape each mixer channel with a saved low-pass or high-pass filter, cutoff, resonance and bypass. Record cutoff and resonance automation and undo filter edits. Existing projects keep their voice filter automation until the channel filter is edited.

## 0.1.38 – 2026-12-14

### Studio

- Drag-scroll the timeline and full pattern grids. Move and resize notes directly, toggle mono slides and accents, and open clip actions from the context menu. Resize sections from their right edge.

- Play the song or loop from separate controls. Move the end and loop markers on the timeline and add or edit section markers above the ruler.
- Show notes inside colored clips, resize and duplicate clips on the timeline, and choose a note editor per track. Generate one drum-machine track and audition pitches on the piano keys.

### Changed

- Group drums and instruments in a horizontally scrolling timeline. Rename and arm tracks from their headers and open automation on the track. Use channel faders and pan controls in the mixer below the timeline.

### Added

- Open recently saved projects from Home, browse the local project library in Projects, and export JSON-based .aeon files from Studio.
- Start from an empty timeline or generate a local arrangement. Add tracks, choose sounds, place new or existing patterns and drag clips between compatible tracks.
- Edit drum, mono and piano patterns. Record cutoff, resonance and velocity automation into project tracks.
- Use Play, Pause, Resume and Stop with a loop range adjustable on the timeline.

## 0.1.37 – 2026-12-13

### Fixed

- Show a startup message during slow sign-in checks and offer Retry after a timeout or connection failure.

## 0.1.36 – 2026-12-13

### Added

- Audition Acid bass with accent, slide and a resonant filter, or switch to Deep sub.
- Play held notes through Bright arp with direction, rate, octave and gate controls. Keep source notes intact for MIDI export.

## 0.1.35 – 2026-12-13

### Added

- Start a loop from the transport, choose its length and keep editing without restarting playback.
- Keep the current range, bar, beat and playback controls visible above the editors.

## 0.1.34 – 2026-12-13

### Added

- Play, pause, seek and loop arrangements or excerpts with the Web Audio clock.
- Switch between two compact owner-supplied drum kits with velocity-sensitive playback and shared hi-hat choke.
- Audition three melodic presets and adjust track gain, pan, mute, solo and master level in the mixer.

## 0.1.33 – 2026-12-12

### Changed

- Introduce the light homepage teaser with an AeonTune arrangement on the laptop display, and distinguish current studio tools from planned AI-assisted editing.

## 0.1.32 – 2026-12-12

### Added

- Use the approved Steps mark in lavender and teal in the site and studio headers and as the favicon.
- Include outlined SVG masters for the Steps mark, AeonTune wordmark and combined logo, with monochrome and reversed versions.

## 0.1.31 – 2026-12-12

### Changed

- Apply the Vector visual direction across the landing page and studio with light gray surfaces, Space Grotesk headings, and lavender and teal controls.
- Place project files and composition controls alongside the editor on wide screens. Bring the arrangement into focus when a project is created or opened.

## 0.1.30 – 2026-12-12

### Changed

- Keep the active studio editor, track and clip visible, with shortcuts to create or open a clip from either note editor.
- Edit clip and note timing in bars and beats with an exact ticks option, and nudge selected notes in sixteenth-note steps.
- Jump between beats in the mobile piano and drum grids while keeping keyboard grid navigation available.
- Open Piano roll at the pattern’s first note and show the chord progression for the selected clip.

## 0.1.29 – 2026-12-12

### Added

- Arrange reusable clips and start blank projects in the signed-in studio.
- Edit notes with a piano roll, program MIDI drums, and write selected chords to clips manually.
- Undo and redo editor transactions while preserving locked tracks and notes.

## 0.1.28 – 2026-12-12

### Added

- Open the offline composer in the signed-in workspace. Save and reopen projects in browser storage scoped to each account.
- Import and export validated native project JSON, preserving project identity, revisions and locks.

## 0.1.27 – 2026-12-12

### Added

- Define a versioned project model with patterns, clips, harmony and validated native JSON.
- Add revision-checked note editing, locks, copy-on-edit of shared patterns, and undo and redo.

### Changed

- Generate local arrangements as projects and compile them for browser playback and MIDI export.

## 0.1.26 – 2026-12-11

### Changed

- Publish PR preview links and test requirements through managed comments without creating per-PR GitHub Deployments or environments.

## 0.1.25 – 2026-12-11

### Changed

- Organize the hosted workspace into Home, Account and User administration views and keep the prototype composer available in local development.

## 0.1.24 – 2026-12-11

### Added

- Add a protected operation to prepare and verify a dedicated production API database role.

## 0.1.23 – 2026-12-11

### Added

- Prepare production Google sign-in and a protected first-administrator operation. Production sign-in remains off until explicitly enabled.

### Changed

- Start Google sign-in on the reviewed test deployment without a separate test sign-in flag.

## 0.1.22 – 2026-12-11

### Added

- Add a read-only check for the production authentication database runtime role.

## 0.1.21 – 2026-12-11

### Changed

- Publish PR previews separately from production at `previews.aeontune.com` and return test Google sign-ins to the isolated preview.

## 0.1.20 – 2026-12-11

### Changed

- Publish a production landing page while sign-in and the studio are available only in the reviewed test environment.

## 0.1.19 – 2026-12-10

### Added

- Return test Google sign-in to the reviewed Pages preview and serve the test backend as an API only.
- Add an administrator console to browse accounts, manage administrator and service OpenAI key access, and block or restore sign-in. Blocking revokes active sessions.

## 0.1.18 – 2026-12-10

### Added

- Configure the exact PR number for reviewed test builds and verify API-only preview sign-in deployments.

## 0.1.17 – 2026-12-10

### Added

- Add a protected operation to grant the first test administrator to an existing verified account.

## 0.1.16 – 2026-12-10

### Fixed

- Authorize the exact reviewed commit from a manual test deployment without a separate Render environment edit.

## 0.1.15 – 2026-12-10

### Added

- Publish the production backend after successful CI on the current main commit. Run post-deployment checks for the production frontend and API.
- Reserve the shared Render test backend for one eligible PR with the `test-backend` label. Deploy its successful CI head automatically when a reviewed database migration is unnecessary. Keep manual deployment and post-deployment API checks.

## 0.1.14 – 2026-12-10

### Added

- Session-aware workspace, sign-out, and an administrator console to find users who have signed in and grant or revoke AI beta access.
- Optional Google sign-in for invited testers on the existing Render test service, using the `ALLOWED_EMAILS` allowlist.

## 0.1.13 – 2026-12-08

### Added

- Add a manually triggered workflow to configure a restricted database runtime role for the verified Render test service.

## 0.1.12 – 2026-12-08

### Added

- Add manual production database creation from trusted main and apply pending production migrations before the Render API deployment.

## 0.1.11 – 2026-12-08

### Added

- Durable administrator and AI beta grants, with server-side access lookup and administrator-only beta grant and revocation.
- An additive PostgreSQL migration for user access. Hosted authentication, access management and live AI remain disabled.

## 0.1.10 – 2026-12-08

### Added

- Report whether the current PR preview needs a test API deployment or SQL migration in its GitHub Actions comment.

## 0.1.9 – 2026-12-08

### Fixed

- Accept the existing `aeontune-staging` name when verifying the deployed test API.

## 0.1.8 – 2026-12-07

### Added

- Explicit test authentication database migration and runtime access checks. The application still starts with Google sign-in and AI disabled.
- An opt-in migration step for the manual Render test deployment workflow. It applies reviewed PR migrations and deploys the same commit before merge. The Render testing skill documents the workflow.

## 0.1.7 – 2026-12-07

### Added

- PostgreSQL storage for Google user identities, single-use login transactions and revocable sessions, with a SQL migration and database integration tests.

### Security

- Hosted login and live AI remain disabled. Backend database configuration and frontend origin isolation remain pending.

## 0.1.6 – 2026-12-07

### Added

- Publish a single GitHub Actions comment with the current frontend preview link after a successful Pages deployment.
- Server-side Google OpenID Connect adapter with discovery, authorization code flow, S256 PKCE and signed ID-token validation. Mocked discovery, token and key endpoints exercise the adapter in CI.

### Security

- Restrict credentialed CORS to the configured frontend origin and return generic errors when authentication storage fails.
- Hosted Google sign-in stays disabled pending durable storage, frontend isolation and owner approval. AI composition remains disabled.

## 0.1.5 – 2026-12-07

### Added

- Server-managed authentication foundation with a provider and session-store interface, one-time login transactions, secure host-only cookies, session lookup and origin-checked logout.
- Mock authentication integration tests; the Google sign-in button remains disabled until a real adapter and deployment isolation are approved.

## 0.1.4 – 2026-12-07

### Added

- Display the package version in the frontend header, with a six-character commit suffix in PR previews.
- Record PR-specific GitHub deployment statuses after successful Pages publication.
- Create immutable version tags after successful main CI.

### Fixed

- Use the same styled React frontend in production and PR previews; publish only after successful CI for main, and preserve the preview index.
- Retrieve the exact Render custom domain by name from the selected service; report safe identity and verification metadata.
- Accept an omitted optional server field on the scoped endpoint, but reject conflicting IDs, missing domains and unverified domains.

## 0.1.3 – 2026-12-07

### Added

- Same-site GitHub Pages development preview assembly with a fail-closed sign-in placeholder.
- Commit manifest and safe static artifact extraction.

### Fixed

- Render management validates the service ID and verified custom domain instead of a hard-coded display name.

## 0.1.2 – 2026-12-07

### Fixed

- Replace restricted pull_request_target cleanup with a secret-free PR-close signal and trusted workflow_run reconciliation.
- Scope Render management credentials to a main-only Actions environment; document public artifact visibility.

## 0.1.1 – 2026-12-07

### Added

- Private CI preview builds for verified same-repository pull requests.
- Reviewed commit pinning for test API deployments and conditional cleanup of closed PR deployments.
- Deployment smoke checks for the disabled AI gate and a standalone public landing page.

### Security

- Public Pages publication is limited to the landing page until authentication and security acceptance.

## 0.1.0 – 2026-12-07

### Added

- Foundation prototype with an offline composition generator, arrangement preview and Type 1 MIDI export.
- AI adapter foundation (live AI disabled), basic audio preview and local development configuration.
- Mandatory Google sign-in and approved beta access security requirements.
- Initial unit and HTTP integration tests.
- AGPL-3.0-only community licensing and a separate commercial licensing policy.

## 0.0.1 – 2026-12-07

### Added

- Initial project vision, architecture, development conventions and implementation plan.
