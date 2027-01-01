# Product plan

## Vision

An AI-assisted composition workstation for electronic music, not a finished-audio generator. Every generated note can be edited. The DAW remains the final production environment.

## First release

- Progressive House, Melodic House & Techno, Trance. Style profiles are defaults, not restrictions.
- Generate a complete arrangement or develop an approved loop into a song. Inputs include BPM, key, instruments, duration, mood, chord progression, motifs, groove and section structure.
- Full arrangement editor, piano roll, drum step sequencer, chord editor, transport, mixer, mute/solo and high-quality browser audition.
- Write melodies from scratch by hand; lock motifs or tracks and ask AI to harmonize or arrange around them.
- Prompt-based edits scoped to selections, sections, tracks or the whole song; preview proposed changes, undo/redo and alternatives. Branching is a candidate beyond simple revision history.
- 808/909 kits provided by the owner; curated electronic bass, lead, pad, pluck, chord and arpeggio presets.
- Type 1 MIDI and separate track MIDI files, section/pattern exports and a project bundle. DAW acceptance: Reason, REAPER, GarageBand and Renoise.
- Local project persistence, import/export of native project format, no MIDI file import.
- WAV export of the stereo mix, of each track and of a pattern ([#126](https://github.com/aeontune/aeontune/issues/126), [WAV export](WAV_EXPORT.md)), built and checked in Chromium only.
- Live MIDI input and output through Web MIDI as an instrument of a track ([ADR 0006](adr/0006-web-midi-instrument.md)), built in the instrument rack spike and not yet tested with hardware.
- MIDI sync: the studio follows the clock of a MIDI input or is the master, and sends its clock to chosen outputs ([ADR 0010](adr/0010-midi-sync.md), [issue 122](https://github.com/aeontune/aeontune/issues/122)). Built in the MIDI sync spike and not yet tested with hardware.

## Mandatory security milestone

Google sign-in is required for the hosted workspace. Non-AI features are available to all authenticated users. During beta, only explicitly approved users may use the service OpenAI key. Signed-in users may use their own key once the user-funded mode and shared AI security gate are ready. Complete the security gate in [SECURITY.md](SECURITY.md) before any live OpenAI request or public beta deployment; use mock providers until then.

## Implementation order

1. Establish the production landing page. Prepare invite-only production Google sign-in and agree on preview origin isolation before activation ([#41](https://github.com/aeontune/aeontune/issues/41)). Recover from slow or failed hosted sign-in checks ([#75](https://github.com/aeontune/aeontune/issues/75)).
2. Verify Foundation MIDI exports in the target DAWs ([#2](https://github.com/aeontune/aeontune/issues/2)), evaluate musical quality and playback ([#4](https://github.com/aeontune/aeontune/issues/4)) with the [listening review](LISTENING.md), and implement the versioned project model ([#3](https://github.com/aeontune/aeontune/issues/3)).
3. Save and exchange native project files in the signed-in workspace ([#40](https://github.com/aeontune/aeontune/issues/40)). Support manual arrangement, note, drum and chord editing ([#42](https://github.com/aeontune/aeontune/issues/42)). Audition arrangements using the compact Tuoni and Kaleva kits and browser mixer ([#43](https://github.com/aeontune/aeontune/issues/43)). Keep the transport running while editing a repeating range ([#71](https://github.com/aeontune/aeontune/issues/71)). Audition acid bass, deep sub and tempo-synced arpeggios ([#72](https://github.com/aeontune/aeontune/issues/72)).
4. Put manual composition, local generation, pattern placement and track automation around the timeline ([#77](https://github.com/aeontune/aeontune/issues/77)).
5. Build scoped AI composition against a mock provider ([#39](https://github.com/aeontune/aeontune/issues/39)). Edits of several tracks and the chords in up to 16 bars work in local development. Songs from a description and several versions side by side work there too, and the owner has listened to the results. The scope of #39 with a mock provider is complete. The database part of the quota and cost controls ([#44](https://github.com/aeontune/aeontune/issues/44)) exists, and the AI routes check the session, grant and limits before the mock provider on the test service. Administrators see the usage and can stop AI. The frontend review is done, and the pages have a content security policy ([SECURITY.md](SECURITY.md#frontend-review-2026-12-30)). The [acceptance record](AI_ACCEPTANCE.md) lists what is still open: hosted checks with the mock and a live provider with its own limits. Complete them and obtain owner approval before any live calls. Track user-funded access separately ([#27](https://github.com/aeontune/aeontune/issues/27)).

The instrument spike adds a rack where each track has its instrument with its own controls ([ADR 0008](adr/0008-instrument-engines.md)), the Otava, Ukko and Kullervo synth engines, a General MIDI instrument and kit as a compatibility layer whose program goes into exported MIDI, five synthesised drum machines, audio tracks whose sound stays in the browser ([ADR 0009](adr/0009-audio-tracks-in-browser-storage.md)), a play marker that can be dragged, empty tracks that then get their instrument, a free order of tracks and a sidebar for the assistant. The owner reviews it by ear and by hand before any of it is merged. Every synth, Hiisi and every drum machine has since got a skin of its own on its module ([#166](https://github.com/aeontune/aeontune/issues/166)), checked in Chromium only.

Ukko has a steady filter that can be turned over its whole range under a wobble, wobble patterns that follow the bars and an arpeggiator, with eleven programs that use them ([#191](https://github.com/aeontune/aeontune/issues/191), [ADR 0027](adr/0027-steady-filter-and-wobble-patterns.md)). The owner has approved the sounds from a listening file, and they have not been tried in a full song yet.

The slice sampler spike ([#125](https://github.com/aeontune/aeontune/issues/125)) adds Sampo, a sampler whose slices are played by notes, with import of REX, WAV and MP3 loops ([ADR 0011](adr/0011-slice-sampler.md)). Before a release the owner listens to it, clears the legal side of reading REX files and decides on the use of the name. One Sampo track holds several loops, and each pattern names the one that it plays ([#190](https://github.com/aeontune/aeontune/issues/190), [ADR 0026](adr/0026-several-loops-in-one-sampler.md)). Three loops on one track give the samples of three tracks. The owner has not reviewed the decision or the panel yet.

The Ahjo Kantele spike (`c64`) adds an instrument that models the SID sound chip of the Commodore 64 with an implementation of its own ([ADR 0012](adr/0012-original-sid-model.md), [#123](https://github.com/aeontune/aeontune/issues/123)): a chip model, a player with wave tables, hard restart and chord arpeggios, 69 controls and 57 programs. Its sound is verified by numbers only, and the owner reviews it by ear before it is merged.

The vocoder speech spike ([#124](https://github.com/aeontune/aeontune/issues/124)) adds Vipunen, an engine that speaks and sings the words of its notes through a channel vocoder, in English, Finnish, French and German, without samples or a service. Words are a field of a note ([ADR 0013](adr/0013-words-on-notes.md)), and the piano roll takes them as a line for a pattern. A triangle, pink noise and a compressor in the engine bring the voice forward in a mix, and the owner has approved them and French from short examples. A French speaker has yet to judge the pronunciation. German ([#163](https://github.com/aeontune/aeontune/issues/163)) is read by rule for the songs that need it; the owner has not heard it yet, and long words made of several are read as one word. A low cut and the program Announcer make a thin voice that speaks over a track ([#160](https://github.com/aeontune/aeontune/issues/160)), matched to a reference by measurement and not yet judged by the owner. Four House programs sing clean lines and chords over a beat, with De-ess, Bright and Smooth as new controls ([#193](https://github.com/aeontune/aeontune/issues/193)). They are tuned by measurement, and the owner has approved them.

The machine guitar ([#151](https://github.com/aeontune/aeontune/issues/151)) adds Ilmarinen, a synthesised distorted guitar for riffs with muted notes, power chords, leads with bends, scrapes and open chords through a flanger or a wah. It reads all of that from notes as they are, without a change to the project model ([ADR 0019](adr/0019-ilmarinen-machine-guitar.md)). The owner approved the sound from renders of the prototype and has not yet heard the programs one by one. A bend lane for vibrato, and a flanger and an auto-wah as channel effects, are later candidates.

The singing voice ([#180](https://github.com/aeontune/aeontune/issues/180)) adds Ilmatar, a modelled voice that hums and sings the words of its notes, from hard tuning to free singing, beside Vipunen and with its languages ([ADR 0022](adr/0022-ilmatar-singing-voice.md)). There is no trained model and no recording. The owner approved the sound and the look from short examples in English and Finnish and has not yet heard the programs one by one, or French and German. If the words do not convince in songs, the next route is a recorded hum of the owner with modelled words.

The rhythm bass ([#179](https://github.com/aeontune/aeontune/issues/179)) adds Turso, a mono bass with a sub, a body and an attack layer that reads damping, ghost notes, accents and slides from ordinary notes. The filter lanes of its track turn the filter of the instrument, in a way that other engines can take up later ([ADR 0021](adr/0021-lanes-of-an-instrument-filter.md)), and the step editor of mono tracks has ghost notes and repeats within a step. The owner approved the sound from renders of the prototype.

Lanes for more controls of an instrument ([#189](https://github.com/aeontune/aeontune/issues/189), [ADR 0025](adr/0025-lanes-for-controls-of-an-instrument.md)) let one track change its sound where it took a track for each sound: the sub and the wobble of Turso, the size, tension, breath and brightness of Ilmatar, the formant, noises, hiss and brightness of Vipunen and the tone of Ilmarinen. A lane is named by the engine and the control and has the values of the control. Ukko has them for its filter, its sub and the depth, rate and pattern of its wobble. The channel filter of a Hiisi or Turso track has lanes of its own ([#214](https://github.com/aeontune/aeontune/issues/214)), and a point of any lane can hold its value until the next one ([#211](https://github.com/aeontune/aeontune/issues/211), [ADR 0032](adr/0032-held-points-and-lanes-of-the-channel-filter.md)), so that a bass can follow the filter of a recording from note to note. It is verified by measurement and in a browser, and nobody has judged it by ear yet. `npm run filter-lane` writes such a lane from a stem ([#217](https://github.com/aeontune/aeontune/issues/217)). It stays a tool for now and is not in the studio: it plays the track about a dozen times, needs a stem that plays alone, and its result has to be compared with the stem before anybody keeps it. The studio can offer it for an audio track when songs have shown that the result holds by ear.

The organ ([#218](https://github.com/aeontune/aeontune/issues/218), part of [#137](https://github.com/aeontune/aeontune/issues/137)) adds Louhi, with drawbars that are pulled down on its panel, a percussion apart from the held tone, a rotary speaker, a mono mode for organ basses and the arpeggiator of the other synths ([ADR 0030](adr/0030-louhi-organ.md)).

Playing the instruments in a DAW ([#228](https://github.com/aeontune/aeontune/issues/228), [ADR 0035](adr/0035-rust-instrument-cores.md)) moves the sound of each instrument into a Rust crate that the studio runs as WebAssembly and plugins run natively. Ukko was the first. Louhi, Otava, Kullervo, Ilmarinen, Ahjo Kantele and Hiisi followed, and the controls of the drum machine Kaleva. The studio bundles the seven synths and defaults to TypeScript. The one of Kaleva is in the repository and the studio does not load it yet. Opt-in, per-instrument selection is planned for Settings. They sound the same by measurement; the owner has not compared them by ear yet. Next come Ukko as Audio Unit, VST3 and CLAP on macOS with the controls of the host, the same on Windows, the panel of the studio in the plugin, and then the other instruments as one plugin each. Signing, distribution and the iPad are separate decisions.

Two desktop versions are built side by side ([ADR 0036](adr/0036-two-desktop-versions.md)): the web studio in a window of its own with Tauri ([#232](https://github.com/aeontune/aeontune/issues/232)), and a native app in Rust with an interface drawn by the GPU ([#233](https://github.com/aeontune/aeontune/issues/233)). They work offline, and only AI needs sign-in ([ADR 0037](adr/0037-offline-desktop-and-sign-in.md)). Each starts with a spike that decides whether its toolkit holds. [features.json](desktop/features.json) lists what each can do. Light and dark mode are planned for both and for the web studio, which is light only today: first one list of colours with both values, then the web client, then the screens of the Rust version. A skill is to compare the versions, in both modes ([#234](https://github.com/aeontune/aeontune/issues/234)).

The Rust version is built first. Work on the Tauri version waits after its spike.

### Native app

Songs are ordinary `.aeon` files ([ADR 0038](adr/0038-songs-as-files-on-the-desktop.md)), and playing and saving run the same code ([ADR 0039](adr/0039-player-of-the-native-app.md)). Each step is a PR of its own. `npm run start:desktop` starts the app. It opens `.aeon` files and has three example songs. Tracks whose instrument is not in Rust yet, and recordings, stay silent and say so.

| Milestone | What a user can do at its end | Steps |
| --- | --- | --- |
| 1. Play | Hear the three example songs, mix them and save WAV | 1a project model (done), 1b player (done), 1c `aeon-render` and comparison with the web version (done), 1d live sound (done), 1e screens (done), 1f Save WAV (done), the seven synths in Rust, Tuoni and Kaleva (done), the other instruments as they are ported |
| 2. Read, write and edit | Open, write and save songs | 2a reading (done), 2b edits and Undo (done), 2c saving, recovery and MIDI files (done), 2d editors, 2e new songs |
| 3. Shape the sound | Use the whole rack, mixer and automation | 3a rack (done), 3b skins and drum machines (done), 3c mixer (done), 3d automation (done), 3e panels (done) |
| 4. Recordings, loops and words | Import, record, slice and sing | Audio tracks, recording, Sampo, lyrics |
| 5. MIDI gear | Play and sync devices | Output, input, sync |
| 6. Account and AI | Sign in and use the assistant | Sign-in, account, AI with the test provider |
| 7. Release quality | Use it daily, also on Windows | Accessibility, comparison of looks, Windows, packages |

Milestones 3 and 5 can run beside 2. The instruments are ported in [#228](https://github.com/aeontune/aeontune/issues/228). Still open: the licence of an MP3 decoder before Milestone 4, and signing, the product name and REX before publishing.

An `.aeon` file is a ZIP archive that carries the sounds of the song: imported files, takes and loops ([#133](https://github.com/aeontune/aeontune/issues/133), [ADR 0014](adr/0014-aeon-file-as-zip-archive.md)). Files and saved projects from before that change do not open.

Lyrics ([#143](https://github.com/aeontune/aeontune/issues/143), [ADR 0015](adr/0015-song-lyrics.md)) are timed lines of the project with a lane on the timeline, a panel that follows playback, tap timing and SRT files. Sections can be a verse, pre-chorus, chorus or bridge. The words on the notes of Vipunen stay separate. Lyric events in MIDI files, words timed one by one and copying a line to notes are later candidates.

Instruments, kits and controls that carried product names of other makers have names of their own ([#222](https://github.com/aeontune/aeontune/issues/222), [ADR 0034](adr/0034-names-apart-from-ids.md)). Their IDs in saved songs stay. A search of trademark registers and a look at the panels that resemble a device are open, and pictures and icons follow in [#224](https://github.com/aeontune/aeontune/issues/224).

A finalizing chain on the master bus is planned in [#158](https://github.com/aeontune/aeontune/issues/158): a limiter with a stated ceiling, loudness metering and a target on save, tape, noise reduction, a glue and a multiband compressor and an enhancer. The owner has not chosen between its alternatives yet. The [baseline](WAV_EXPORT.md#loudness-of-the-saved-mix) is measured with `npm run loudness`: the saved mix does not clip and is quiet. Phase 1 is in the app since version 0.1.97 ([ADR 0020](adr/0020-master-bus.md), [#164](https://github.com/aeontune/aeontune/pull/164)): a true-peak limiter with a ceiling of −1 dBTP in an AudioWorklet in place of the compressor node, a loudness and a limiter reading on the master strip, and the loudness and the true peak of a saved stereo mix in the dialog. The example songs keep their level. It is verified by measurement in Chromium, and nobody has judged it by ear yet.

Song conversion ([#137](https://github.com/aeontune/aeontune/issues/137)) tests the studio with finished songs: a [skill](../.agents/skills/aeontune-song-conversion/SKILL.md) describes how stems become notes, instruments and recordings, and `npm run analyze:stems` reads the structure of a song. `npm run transcribe` turns drums, lines and chords of a stem into notes, `npm run match` ranks programs and kits against a stem, `npm run render` saves a project as the studio does and `npm run compare` measures it against the original. Whole songs have been converted with them, and the owner has accepted the first three after listening. What they taught is in the skill, with the rounds in which the owner compares versions. The songs themselves stay out of the repository. What the conversion shows to be missing becomes issues. Clips of recordings have a gain and fades, and several stems come in at once ([#142](https://github.com/aeontune/aeontune/issues/142), [ADR 0017](adr/0017-gain-and-fades-of-audio-clips.md)); the owner has not listened to them yet.

The conversion needed two to four tracks for one kick, so the kick of every drum machine has Tune, Length, Body and Fall, and the snare Tune and Length ([#178](https://github.com/aeontune/aeontune/issues/178), [ADR 0023](adr/0023-kick-and-snare-controls.md)). The owner approved the sound and the panel. A new kit for designed kicks and a kick that cuts its last hit are left out. The closed and the open hi-hat have Tune, Length and Tone ([#208](https://github.com/aeontune/aeontune/issues/208)), and the kit Kohina has hats of noise with a body and an end that is cut ([#213](https://github.com/aeontune/aeontune/issues/213), [ADR 0033](adr/0033-hi-hat-controls-and-noise-hats.md)). The owner has not listened to these yet. Controls for clap and cymbals are left for later. Hi-hats of different drum tracks sound together, and a hat cuts only the last one of its own track ([#203](https://github.com/aeontune/aeontune/issues/203)).

Every conversion also met the limits of the channel ([#188](https://github.com/aeontune/aeontune/issues/188)). Its first part gives each channel a low cut that opens fully, with a slope of up to 48 dB per octave and a lane, an equalizer of four bands, and a width with a spread for mono sounds ([ADR 0024](adr/0024-tone-of-a-channel.md)). It is verified by measurement, and nobody has judged it by ear yet. The second part is [groups of tracks](https://github.com/aeontune/aeontune/issues/192) that play through one channel ([ADR 0029](adr/0029-group-channels.md)). A compressor that listens to a group has a sidechain with several sources. It is verified by measurement and in a browser. The owner has not judged it by ear yet and has not confirmed that a track is in one group at most and that the tracks of a group stand side by side. Lanes for channel effects are open.

The fader ends at 0 dB, and converted songs took the missing level of their drums from the makeup gain of a compressor. Tracks and groups now have a trim of ±24 dB in front of their effects ([#207](https://github.com/aeontune/aeontune/issues/207), [ADR 0031](adr/0031-trim-of-a-channel.md)), which also lists how loud the drum kits are. It is verified by measurement and in a browser, and nobody has judged it by ear yet.

An untreated vocal needed more than the channel had, so a [vocal processor](AUDIO_ENGINE.md#vocal-processor) ([#194](https://github.com/aeontune/aeontune/issues/194), [ADR 0028](adr/0028-vocal-processor.md)) corrects the pitch, softens S sounds, evens the level and doubles the voice in one insert with three presets. It is the first insert with a delay, and the other channels wait for it. It is verified by measurement with synthetic voices, and nobody has judged it by ear yet. A recorded voice as the input of the vocoder Vipunen is left out: it needs an instrument that takes the sound of another track.

Alongside song conversion, the [vocal writing skill](../.agents/skills/aeontune-vocal-writing/SKILL.md) covers writing a new sung part or matching a vocal recording on Ilmatar and Vipunen. Agents can inspect pronunciation with `npm run say` and check isolated rendered syllables with `npm run voices:stem`.

A [skill for .aeon files](../.agents/skills/aeontune-aeon-files/SKILL.md) lets coding agents write songs for the studio. `npm run aeon` checks the sounds and packs the file, and a test keeps the skill's list of instruments up to date.

## Visual identity

Apply the selected Vector direction across the public site and studio ([#64](https://github.com/aeontune/aeontune/issues/64)). Show a light product photograph with an AeonTune arrangement on the public homepage ([#65](https://github.com/aeontune/aeontune/issues/65)), using the approved Steps mark and wordmark ([#66](https://github.com/aeontune/aeontune/issues/66)).

## Content site

Markdown pages in the Astro site present the studio, its instruments by category, a first-track guide, the author, privacy, terms and licenses. Next candidates are example tracks, MIDI guides for tested DAWs and a FAQ. Every page has its own share card, search title and structured data. Before search engines are allowed in with one setting ([ARCHITECTURE](ARCHITECTURE.md#site-and-app)), the owner clears the product name, and before wider publicity the owner reviews the privacy and terms pages.

## Later

Investigate SoulX-Singer for sung vocals, speech synthesis, robotic voice and vocoder; export aligned WAV stems. The mixer includes [automation of volume and pan](https://github.com/aeontune/aeontune/issues/141) ([ADR 0018](adr/0018-volume-and-pan-lanes-replace-the-fader.md)), [automatable channel filters](https://github.com/aeontune/aeontune/issues/81), a [low cut, an equalizer and a width](https://github.com/aeontune/aeontune/issues/188), [groups of tracks](https://github.com/aeontune/aeontune/issues/192) and [serial channel effects](https://github.com/aeontune/aeontune/issues/80) with Delay, Overdrive, Reverb, a [Compressor with sidechain](https://github.com/aeontune/aeontune/issues/140) and a [vocal processor](https://github.com/aeontune/aeontune/issues/194). [Optional cloud project storage](https://github.com/aeontune/aeontune/issues/79), collaboration, subscriptions and commercial deployment are separate decisions. No MIDI file import is planned.

## Milestones

| Stage | Deliverable | Exit criteria |
| --- | --- | --- |
| 0.0.1 | Planning | Owner reviews scope, architecture and open decisions |
| 0.1 | Foundation and core spike | CI, local shell, deterministic notes and arrangement, valid Type 1 MIDI playable in a target DAW |
| 0.1.1 | Deployment infrastructure | Hosted development previews, verified deploys and isolated test cleanup; public workspace stays gated |
| 0.1.5 | Authentication foundation | Mock-tested transaction and session contracts; no live Google login |
| 0.1.6 | Google OIDC integration | Mock-tested Google adapter with validated ID tokens; hosted sign-in stays disabled |
| 0.1.7 | Durable authentication storage | PostgreSQL integration tests verify persistence, replay protection, expiry and revocation; hosted sign-in stays disabled |
| 0.1.8 | Test authentication database setup | Explicit test migration and runtime grant checks; hosted sign-in stays disabled |
| 0.1.11 | Administrator and beta access foundation | Separate durable grants and server-side authorization tests; admin UI and hosted activation remain pending |
| 0.1.13 | Account and beta access console | Session-aware workspace, administrator-only account lookup and beta grant controls; hosted activation remains pending |
| 0.2 | Authentication and security | Google login, server-side beta authorization, quotas, frontend/backend security review, mock AI acceptance and owner approval before live AI |
| 0.2.x | Musical quality spike | Prompt produces coherent 8–16-bar loops and full arrangements in the three styles; listening review |
| 0.3 | Audio preview | Owner kits, synth presets, stable transport and mixer; mobile/desktop browser tests |
| 0.4 | Editors | Arrangement, piano roll, step sequencer, chords, undo/redo |
| 0.5 | AI editing | Scoped transactional changes, locks, alternatives and history |
| 0.9 | Release candidate | End-to-end workflow, DAW compatibility, secure hosted demo and self-hosted mode |
| 1.0 | Personal-use release | Owner accepts musical quality and editing/export workflow |
| Later | Vocal R&D and commercial readiness | Model/license evaluation, separate commercial hosting and security review |

These are proposed milestones, not delivery commitments.

## Open decisions

Owner to confirm final product name and trademark clearance; exact synth DSP/preset scope; AI provider/model and budget; project history/branching scope; initial custom domains; supported browser matrix; cloud storage and licensing. Musical references and acceptance examples are needed before tuning style profiles.
