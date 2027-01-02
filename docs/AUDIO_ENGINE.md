# Browser audio engine

## Browser playback

The studio plays compiled project ticks with Web Audio. Play or preview resumes an AudioContext directly from a gesture. A 30 ms timer queues the next 180 ms of notes against the audio clock, so the page may hang for about 130 ms before a note is late. Loop boundaries are derived from the initial clock position. After a longer stall a drum hit or a short note that was missed stays out, and a note that would still sound for 100 ms or more starts at once with what is left of it, so a held chord does not go missing for its whole length. Pause suspends the clock and stop cancels scheduled sources. An edit replaces queued onsets while preserving sounding notes, tempo and the original time reference. Notes already playing end by the range boundary. Seek starts a new range. Replacing the project, leaving the studio or signing out stops playback.

When the document is hidden the queue extends to 1.5 seconds to tolerate throttled timers. Browser or OS suspension can still interrupt playback. Resume from a gesture if necessary. A suspended clock retains its position and an advancing clock skips missed cycles.

Native Web Audio provides buffer playback, oscillator envelopes, panning and dynamics for this scope. Tone.js offers additional time and instrument abstractions, but the project already compiles tempo and note events to a single tick timeline. Revisit that choice for tempo automation or more complex signal processing. Current safeguards limit playback to 128 tracks and 256 active or scheduled voices.

The owner-approved [compact kits](../client/samples/README.md) contain 16 Tuoni sounds and 11 Kaleva sounds. Six more drum machines and a General MIDI kit are [synthesised in code](#synthesised-drum-machines). The [manifest](../client/drum-kit.ts) maps channel 10 pitches to one-shots. The selected kit loads on demand, with decoded buffers reused within the open project. MIDI note velocity scales amplitude. A new closed, pedal or open hat cuts the previous hat of the same track. Hats of different drum tracks sound together, so they can be layered. Unsupported drum pitches use electronic percussion. The original Sub bass (triangle), Warm pad and Glass pluck presets retain their IDs. Deep sub uses a sine wave with a softer attack.

The [Hiisi sound](#hiisi) gives the highest simultaneous pitch priority. A new onset ends the previous note, and overlapping notes slide.

The arpeggiator of a synth engine, such as Bright Arp of Otava, plays held notes on the note grid of the project, from quarter notes to thirty-second notes. Up / down avoids repeating the endpoints. Octave expansion deduplicates pitches and stays within MIDI bounds. A new phrase resets the pattern. Seeking into a held chord retains the original phase. Gate length never extends beyond the source note or loop boundary. The playback queue is limited to 200,000 events after expansion.

Track gain, trim, pan, mute, solo and master gain are saved with the project. The drum machine is a sound of its track. Drum tracks saved without one use Tuoni. MIDI export uses the original notes.

A track whose sound is a [synth engine](#synth-engines) plays through one voice of that engine in place of the per-note oscillators. The channel filter, inserts, fader and pan follow it as for any other track. If the engine cannot load, the track plays the simple pluck sound.

Each configured channel sums its voices into a mixer filter before gain and pan. The filter can run in low-pass or high-pass mode, with a dry path for bypass. Cutoff and resonance automation follow the audio clock continuously across notes and reset at the loop boundary. The saved settings apply before the first automation point. A point that holds keeps its value until one tick before the next one and is there in time for it ([ADR 0032](adr/0032-held-points-and-lanes-of-the-channel-filter.md)). `linePoints` in `shared/automation.ts` turns such points into pairs for every lane that is written to the audio clock, so playback and an offline render hear the same. A bypassed filter retains its automation lanes for later use. A track with automation and no explicit channel filter keeps the original per-voice low-pass processing.

The `volume` and `pan` lanes of a track take the place of its fader and pan ([ADR 0018](adr/0018-volume-and-pan-lanes-replace-the-fader.md)). `client/mix-lane.ts` writes them as straight lines on the audio clock, for each pass of a loop from the value of its first tick, and an offline render writes the same lines. The fader or the pan applies before the first point. Mute and solo stand above the volume lane, the gain and fades of clips multiply with it, and a sidechain does not hear it. An edit, a take-over, bypass and mute glide over 10 ms, and a jump holds the old value until the new place sounds. After the end of the song a render keeps the last level for the tails.

The trim of a track or a group raises or lowers it by up to 24 dB ([ADR 0031](adr/0031-trim-of-a-channel.md)). It is the gain of the node behind the equalizer, in front of the inserts and of the place where sidechains listen, so it drives the compressors and the overdrive of the channel and the ducking of others. It multiplies with the fader and the volume lane. A change glides like the fader, and a trim of 0 leaves the samples as they are.

### Patterns launched live

[Pattern Play](USER_INTERFACE.md#pattern-play) uses the same transport with a range that has no end ([ADR 0036](adr/0036-pattern-play.md)). `PatternPlay` in `shared/pattern-play.ts` holds what each track plays and what waits, in whole ticks of the transport. It has no clock. The position in a pattern is the tick of the transport since the launch, modulo the length of the pattern, so no common loop is needed and a change of tempo moves nothing. In place of the notes of a song, `Transport` asks it for the parts of the cycles up to the horizon of 180 ms and schedules their notes once. A note ends with its cycle at the latest. A drum hit rings out, as it does over the end of a clip.

A launch counts from 20 ms ahead, since earlier notes may be on their way. When the start of the old pattern is in the queue already, the notes of that track alone are taken back and queued again. Notes for MIDI gear leave 100 ms before their time and cannot be taken back, which `committed` of the voice tells, so a choice that comes later than that waits for the end of the next cycle. The mixer plays the tracks without their lanes.

### Tone of a channel

Behind its filter a channel has a low cut and an equalizer, and behind its inserts a width ([ADR 0024](adr/0024-tone-of-a-channel.md)). The order is instrument, filter, low cut, equalizer, trim, inserts, width, fader, pan. `client/channel-tone.ts` has the first two, and the width is a stage of `client/channel-effects.ts` that `client/effects/width.ts` computes. `client/channel-strip.ts` puts the whole chain together, from the filter to the pan with its lanes, and does not know what plays into it. What is neutral or bypassed passes the samples on as they are, and nothing is made for a channel that does not use it.

A group of tracks is one more channel strip ([ADR 0029](adr/0029-group-channels.md)). The pan of a track in it ends in the input of the group in place of the master, and `client/preview.ts` holds the groups by their ID. The lanes of the group come on top of those of the tracks. `silences` in `shared/track-groups.ts` decides what mute and solo leave to hear, for playback, a save and the lamps of the rack alike. A group without settings changes nothing but the rounding of the sum: with `npm run render` a song with neutral groups differs from the same song without them by less than −140 dBFS.

- **Low cut**: a Butterworth highpass of 12, 24 or 48 dB per octave from 10 Hz to 10 kHz, open at 0. The `lowCut` lane moves it in octaves. Where the lane is at 0 the channel takes the sound past the filters, with a switch of 5 ms.
- **Equalizer**: a low shelf, two bells and a high shelf of ±18 dB each, from native filters.
- **Width and spread** add a sound to the left and take the same from the right, so the sum of the sides never changes. Width scales the difference of a stereo sound. Spread makes one from the middle above 200 Hz, with all-pass filters and without a delay.

Measured on offline renders at 48 kHz with an impulse: the low cut is 3.0 dB down at its frequency for each slope and falls by 12, 24 and 48 dB per octave below it. A bell of −6 dB at 300 Hz beside one of +4 dB at 3 kHz gives −5.98 and +3.98 dB there. The drawn curve and the render agree within 0.001 dB down to −70 dB. Neutral and bypassed settings and a lane at 0 give the same samples as a channel without tone. After a lane that falls from 1.3 kHz to 0 in one step the difference to the plain sound is 52 dB below full scale after 10 ms, and after 60 ms there is none. The sum of the sides stays the same to −147 dBFS for every width and spread, and a mono sound at any pan keeps its level. A spread of 60 % takes the correlation of a mono noise from 1 to 0.47 and makes it 1.3 dB louder in stereo.

### Inserts

The channel has up to six serial inserts between the equalizer and the width. Delay uses feedback capped at 70% and Overdrive uses waveshaping. Each insert has a wet mix and bypass. Enabling or bypassing an insert ramps the dry and wet gains. Reordering retains the existing effect nodes, including delay tails. Moving the playback range clears those tails, and removing an insert or stopping playback disconnects its graph. Mute, solo, pan and level apply to the combined output of the inserts.

### Reverb and compressor

`client/effects/` has the inserts that are computed in an AudioWorklet, which loads before playback starts: these two and the [vocal processor](#vocal-processor). Where a browser cannot load it, they pass the sound on as it is. A WAV save stops with an error there.

- **Reverb** is a feedback delay network of 16 lines from 13 to 65 ms with all-pass filters before it. Decay is the time in which the low frequencies fall by 60 dB, from 0.2 to 8 seconds. Damping makes the treble fade sooner, and bass below 120 Hz stays out of the tail. The level of the tail is alike for every decay. There are no recorded rooms, no randomness and no modulation, so the same input gives the same tail.
- **Compressor** turns its channel down above the threshold by the ratio, with a knee of 6 dB. The detector follows the peaks of both sides together and has no look-ahead. Attack runs from 1 to 200 ms and release from 10 ms to 1 second. Make-up belongs to the wet path, so a wet mix below 100% is parallel compression.
- **Sidechain**: a compressor can listen to another track. It hears that track behind its channel filter, low cut, equalizer and trim and before its inserts, mute, fader and pan. A muted source still ducks, and two channels that listen to each other make no loop. A source without sound turns nothing down. [ADR 0016](adr/0016-sidechain-before-inserts.md) has the reasons. It can listen to a group in the same way, except from a track in that group, where it would hear itself. Compressors that would make such a loop through several groups are refused too.
- A jump of the playhead builds both anew. They open when the new place begins to sound, so no tail and no reduction of the old place is left. A loop goes on without a jump, and tails cross its boundary.
- A mono channel becomes stereo behind a reverb, which the panner of Web Audio would play louder. The inserts correct that by the pan of the channel, also while the reverb is bypassed, and so does the width. A pan lane moves the correction with it.

### Vocal processor

The insert `vocal` ([ADR 0028](adr/0028-vocal-processor.md), `client/effects/vocal/`) turns an untreated vocal into a finished one in four stages: pitch, de-esser, compressor and doubles. It runs in the same worklet module and works on a recording and on Vipunen or Ilmatar alike. It is for one voice at a time, not for chords or a choir in one recording.

- **Pitch**: YIN reads the pitch from 70 to 1100 Hz every 4 ms, and the periods of the voice are laid down again at the distance of the corrected pitch, so the vowels stay where they are. Tune is how much of the way to the nearest note of the scale is taken, and Speed how long that takes. Breaths, S and T have no pitch and pass with the samples they came with.
- **De-esser**: what lies above 4.5 kHz is turned down when it is loud against the vowels sung before, by up to 18 dB. What lies below is not touched.
- **Compressor**: the detector of the compressor above, with threshold, ratio and make-up from one amount. Its levels are fixed, so bring a quiet recording up with the gain of its clip or the trim of its track.
- **Doubles**: two copies, 9 cents higher and 8 cents lower and 11 and 17 ms later, that are only in the difference between the sides. The sum in mono is the voice without them.
- **It delays its channel by 36.6 ms**, for every setting and while it is bypassed. Two of them on one channel take twice as long. Every other channel waits for the slowest one behind its pan (`client/channel-align.ts`), and the whole song is then heard later by as much, which is added to the delay of the master bus below. The lanes for volume and pan of a late channel are written later by its own delay. A project without the insert has none of these nodes and plays as before.
- An instrument played live answers later by the same time while a project has the insert.
- A compressor behind the insert that listens to another track hears that track 36.6 ms early, because a sidechain is taken before the inserts. Put that compressor before the vocal insert.
- In a group the delays add up: its tracks wait for the latest of them, the group adds its own, and then everything waits for the latest channel. The lanes of the group and what its compressors listen to are late by the same time. A compressor outside the group that listens to it ducks later by the delay of its tracks.
- When the insert comes or goes during playback, the channel fades out for less than a tenth of a second and comes back at its new time, and the inserts of the channel are built anew without their tails.

### Master bus

Behind the master fader the mix plays through the master bus (`client/master-bus.ts`, [ADR 0020](adr/0020-master-bus.md)): a fixed gain of 3.23 dB and a limiter, both in one processor of the worklet module above. The gain is the make-up gain of the compressor node that stood here up to version 0.1.96, so songs from before keep their level. It is phase 1 of [issue #158](https://github.com/aeontune/aeontune/issues/158), in the app since version 0.1.97, and nothing of it is saved with the project yet.

- **The limiter** (`client/effects/limiter.ts`) is a brickwall with look-ahead and a ceiling of −1 dBTP. It finds the peaks of the wave from four times the sample rate, with the interpolation of the true-peak meter in `shared/loudness.ts`, and turns both sides down together. The gain that a peak needs is held across the samples that the peak is made of, it is reached over 1.5 ms without a corner, and it comes back with a time constant of 100 ms. A mix below the ceiling passes with the samples it came with. There is no randomness in it.
- **It delays the sound by 2 ms**: 94 frames at 48 kHz and 88 at 44.1 kHz. `client/master-delay.ts` tells this delay to what follows the place of the song: the play marker, the place that lyrics are tapped to, the part that a recorded take leaves out, and the timestamps of MIDI notes and of the MIDI clock. A saved mix leaves the frames out. The meters of the channels read 21 ms at a time, so the 2 ms between them and the master meter are not shown.
- **Meters**: with playback the processor reports the loudness of its output and its lowest gain ten times a second. The master strip shows the loudness of the last 3 seconds in LUFS, by ITU-R BS.1770 and from what has played if that is less, and the most that the limiter turned down in the last second.
- **Without audio worklets** the compressor node from before stands in for the bus in playback, with its own gain and no numbers on the master strip. A WAV save stops with an error there.
- A render of one track, for a multitrack save or a pattern, is heard before the master bus and does not make it. Note audition plays past it, as it did past the old node.

Checked in Chromium on a Mac: the limiter alone gives −56.77, −16.77, −4.77 and −2.77 dBFS for a sine of 1 kHz at −60, −20, −8 and −6 dBFS, which is the gain alone, and −1.00 dBTP for −3, 0, +6 and +12 dBFS. Its first sample leaves 94 frames after it came. Not checked: listening, other browsers, phones, and the load on the audio thread, which was only timed in Node (under 1% of real time on an Apple M5 Max for noise that is always above the ceiling).

Peak meters tap the signal with analyser nodes that are created when the mixer first reads them. They do not change the audio path. The master meter reads the output behind the limiter.

Playback and note audition request a media audio session, so an iPhone or iPad with iOS 16.4 or newer also plays in silent mode. Starting playback can stop audio from other apps.

## Offline render

**Save WAV** renders the song with an `OfflineAudioContext` through the same transport, without its timer: the context stops every second and the transport queues the next two. A tap chooses what is heard: the master behind the [master bus](#master-bus), one channel or one instrument. The render waits at each stop until the voices have their notes, and adds sounds in a fixed order, so that a file is the same each time. See [WAV export](WAV_EXPORT.md).

## Audio tracks

An audio track plays the clips of its recordings through the same channel as a track of notes: the mixer filter, the tone, the inserts, the fader, pan, mute and solo. `client/audio-track/clip-player.ts` schedules them, and the transport calls it from its own pump with the anchor, the length of a pass and the played range. For each pass of the range that reaches into the 180 ms window, a clip that overlaps the range gets one buffer source. The source starts on the audio clock at the place of the clip, from the offset of the clip plus what the range or the time has already passed, so playback can begin in the middle of a clip. A clip that crosses the end of the range is cut there and starts again on the next pass of a loop. Sources fade over 4 ms at both ends, and at most 64 play at once.

The gain and the fades of a clip are straight lines on the gain node of its source. `clipLevels` works them out from the place in the clip where the source starts, so a seek, a pass of a loop and an offline render give the same level at the same place of the song. The 4 ms lie on top of them. A source that ends inside a fade first holds the level that it has, because the level would otherwise jump back to where the fade began. A new gain or new fades reach a source that plays within 10 ms and do not start it again.

Every start is derived from the anchor of the transport, so nothing is kept between pumps but the keys of the sources that already started. `reset` fades them out and forgets them. The transport calls it when the loop range changes, and a jump of the playhead must do the same before the next pump. A clip that was moved, cut or removed stops at once, and a recording that finishes decoding during playback joins at the place of the song.

The browser decodes a recording once with an OfflineAudioContext and keeps the buffer while the page is open. It decodes at the rate of the playback clock, or at 48 kHz when a project opens before the clock exists, and playback resamples a buffer of another rate. An import takes files of up to 10 minutes, WAV up to 256 MB and MP3 up to 64 MB. Several files are read one after the other, so that only one is in memory as a file. The decoded sounds stay: about 23 MB for each minute in stereo at 48 kHz, 115 MB for five minutes. An import refuses a file with which the sounds of the project would take more than 3 GB decoded, or more than 1 GB as files, which is the limit of an `.aeon` file. Opening another project lets go of the sounds that it does not use. The outline of a clip is drawn from peaks of 256 frames each, and from the short outline of the project while the sound loads or when it is missing.

### Recording

Recording asks the browser for the chosen input with echo cancellation, noise suppression and automatic gain switched off, so the input arrives as it is. An AudioWorklet on the playback AudioContext collects the samples, so the take and the song share one clock and one sample rate. The first block of the take carries its time on that clock, and the clip starts at the tick that the transport played then. If the song is stopped, recording starts it. The take ends with a second press of **Record**, when the song stops, or after 10 minutes, and is stored as a 24-bit WAV file in the browser.

A take is late by the way through the master bus, the way out to the speakers and the way in from the input. The clip leaves out that much of its start: the delay of the [limiter](#master-bus) and of the [vocal processors](#vocal-processor), `baseLatency` and `outputLatency` of the AudioContext plus the `latency` that the input reports, limited to half a second. Browsers that report none get no allowance, and there is no manual latency setting yet. The input is not played back while recording, so use the direct monitoring of the audio interface. A take that runs over the end of a loop is placed where it began and is not cut into passes.

## Hiisi

`client/hiisi.ts` models the signal path of the instrument sample by sample. `client/hiisi-worklet.ts` runs it on the audio thread, and `client/hiisi-node.ts` connects it to playback. Every Hiisi track is one continuous voice. If a browser cannot load the worklet, the track plays a simpler oscillator sound.

- The oscillator gives a band-limited saw, or a square shaped from that saw with uneven edges. It runs at four times the sample rate, as does the filter.
- The filter is a four-pole diode ladder with a highpass in its feedback path. It rings at full resonance and does not oscillate by itself.
- Cutoff covers 314 Hz to 2.4 kHz before modulation. Env mod raises the peak and lowers the resting point. Decay runs from 200 ms to 2 s, measured until the envelope has faded. The time constants are 71 to 710 ms.
- An accent shortens the decay to 200 ms, raises the level and adds a sweep to the cutoff. The sweep comes from a modelled capacitor. The resonance knob is part of that circuit. At low resonance the sweep is a sharp pulse. At full resonance it rises over 40 to 60 ms, and the charge that is left lifts the next accent by about a third.
- A slide moves the pitch with a time constant of 22 ms and strikes neither envelope. It needs a note that is still held. An unaccented note sounds for 8 ms after its gate and then falls to silence in another 8 ms.
- Notes with a velocity of 110 or more are accented. Hiisi has no other velocity.

The cutoff, resonance, envMod, decay and accent lanes of a Hiisi track turn the knobs of the voice on the audio clock. A knob without points keeps the value of the panel. The channel filter has the lanes `channel.cutoff` and `channel.resonance` there. The seven panel settings are saved with the track.

The ladder, the envelope modulation curve and the coupling filters follow [Open303](https://github.com/RobinSchmidt/Open303) by Robin Schmidt, under the MIT licence quoted in the source. The accent circuit, the slide and the envelope times follow [Robin Whittle's circuit notes](https://www.firstpr.com.au/rwi/dfish/303-unique.html) and his [Devil Fish manual](https://www.firstpr.com.au/rwi/dfish/Devil-Fish-Manual.pdf). The depth of the accent sweep, the added level of an accent and the release of an accented note are estimates. Two choices differ from the instrument: the level drops less as resonance rises, and tuning covers five semitones each way. The model has not been compared with recordings of a TB-303.

## Synth engines

A synth engine is a folder under `client/engines/` whose `engine.ts` exports an `InstrumentEngine`, as [the contract](../client/engines/engine.ts) describes. The [registry](../client/engines/registry.ts) finds every such folder, so a new engine changes no shared file. An engine lists its controls in groups and its programs in categories. The instrument rack draws its panel from that list.

One voice object plays every note of a track and renders on the audio thread. Playback sends it notes on the audio clock, at most 1.5 seconds ahead. The processor answers a `sync` message, which tells an offline render that the notes before it have arrived. The voice gets the tempo when it is made, for tempo-synced modulation and echoes. An engine can ask for an arpeggio or for mono notes that glide, and playback then prepares the notes as it does for Bright arp and Hiisi.

The track saves a patch: the program and the controls that were turned away from it. A changed sound drops the patch. Automation lanes of an engine track move the channel filter, the volume and the pan. An engine that lists `lanes` takes the filter lanes over for controls of its own, as Hiisi does ([ADR 0021](adr/0021-lanes-of-an-instrument-filter.md)): so far that is Turso. Its channel filter then has the lanes `channel.cutoff` and `channel.resonance`.

An engine that lists `automated` has lanes for those controls ([ADR 0025](adr/0025-lanes-for-controls-of-an-instrument.md)), named `turso.wobble` and so on. `client/control-lanes.ts` writes them in the values of the control: a knob in straight lines and a switch in steps, for each pass of a loop, and an offline render writes the same. They run one block of 128 samples ahead of the notes, so that a note starts with the value at its own tick. The worklet reads each parameter once in a block through `client/engines/lane-controls.ts`. The parameter stands at `NO_LANE` while no lane moves it, and the voice then has the exact value of the panel. So a song without these lanes gives the same samples as before they existed. The voice smooths a knob, and a switch is only on the list where its jump makes no click. Turso has `sub`, `wobble` and `wobbleRate`, Ilmatar has `size`, `tension`, `breath` and `bright`, Vipunen has `formant`, `noise`, `pink`, `triangle`, `deess`, `smooth` and `bright`, Ilmarinen has `tone`, Louhi has `bar16`, `bar513`, `bar8`, `percussion`, `percussionDecay`, `strike`, `cutoff` and `speed`, and Ukko has `subLevel`, `cutoff`, `reso`, `l1Sync`, `l1Rate`, `l1Motion` and `l1Cut`. To add one, put its ID in the list, smooth it in the voice, and `client/engines/lanes.test.ts` checks it for clicks.

### Otava

[Otava](../client/engines/otava/README.md) is a virtual-analog polysynth with a seven-saw oscillator, a second oscillator with ring modulation or sync, a sub, a multimode filter, two envelopes, an LFO, a chorus, a tempo-synced echo and an arpeggiator. It has 46 controls and 36 programs, 17 of them arpeggio sounds. It plays eight voices, or one with legato glide.

### Ukko

[Ukko](../client/engines/ukko/README.md) is a wavetable synth for wobble basses and build-up effects. Two oscillators morph through ten tables that are computed from formulas and stored band-limited. A sub, noise, a multimode filter, distortion, two envelopes, two LFOs and a small reverb follow. The Ramp runs from the start of a note over 1/16 note to 16 bars, in time with the tempo, and moves pitch, cutoff, table position, noise, LFO rate or level. The Steady behavior of the filter keeps the sub apart from the filter and the distortion, limits resonance and holds a swing in range, so the cutoff can be turned from end to end while a wobble plays. LFO 1 can follow a pattern whose rate and depth change from step to step in time with the bars, and an arpeggiator plays held chords ([ADR 0027](adr/0027-steady-filter-and-wobble-patterns.md)). It has 72 controls and 58 programs, among them 21 wobbles, 5 wobble arpeggios and 14 risers.

### Kullervo

[Kullervo](../client/engines/kullervo/README.md) is an analog-style polysynth for massive pads, brass swells and ladder basses. Each voice has two oscillators that stack in up to four detuned unison layers, a sub and noise, a high-pass and a 24 dB ladder low-pass with drive that whistles at the top of its resonance, and separate envelopes for the filter and the level with attacks of up to ten seconds. Every voice drifts in its own seeded way. An LFO with a fade-in gives the vibrato that arrives late, and a string ensemble, a tempo-synced echo and a plate reverb follow, all computed without samples. It has 50 controls and 84 programs, among them 13 pads, 7 brass swells, 17 string sounds from plain analog strings to a string machine, 9 filter sweeps and 22 arpeggio sounds. It plays eight voices, or one with legato glide.

### Ilmarinen

[Ilmarinen](../client/engines/ilmarinen/README.md) is a machine guitar: a hard, tight, distorted guitar that is played from notes ([ADR 0019](adr/0019-ilmarinen-machine-guitar.md)). A string is a delay line with a loop filter that is tuned by its phase delay, the pick is a wave of two levels and a click of seeded noise, and all strings share an amplifier of two stages at four times the sample rate and a cabinet. A note that is shorter than the Mute switch says is played muted and falls by 10 dB in 20 to 120 ms at any drive, a velocity of 110 or more is an accent, a connected note bends the string without a pick, and a key below E1 is a scrape of the pick. It plays one note at a time, with a fifth, a fourth or an octave above it if wanted, or chords of up to six strings. A flanger and a wah can each sit before the drive or after it, and a second take that is detuned and late makes the sound wide. It has 35 controls and 23 programs: riffs, power chords, leads, chords, and chords through the flanger and the wah. There is no echo in it: the Delay of the channel follows it.

### Turso

[Turso](../client/engines/turso/README.md) is a rhythm bass that is played from ordinary notes. A sub, a body and an attack layer have a level each. The sub is a sine that stays even at every velocity. The body is two oscillators through a ladder filter and a drive at four times the sample rate, and the attack is a knock, a pick, a slap or a blip. A note under a thirty-second is damped, a velocity of 40 or less is a ghost note, a velocity of 110 or more is an accent that opens the filter and builds up over a row of accents, and a connected note slides without a new attack. Velocity changes the tone as well as the level. The lanes `cutoff`, `resonance`, `envMod`, `decay` and `accent` turn its own knobs, and the level of the sub and the depth and rate of the wobble have lanes too. It has 41 controls and 20 programs in six categories: rolling, offbeat, plucked, funk, distorted and deep. It plays one note at a time.

### Louhi

[Louhi](../client/engines/louhi/README.md) is an organ ([ADR 0030](adr/0030-louhi-organ.md)). Nine drawbars are sines, and a percussion with overtones of its own and a tick of noise are added to them. All of it goes through a drive at four times the sample rate and one low-pass filter with an envelope. What lies above 250 Hz then goes through a rotary speaker or a chorus, and the lows stay mono. In Poly up to 16 keys share one set of tones, and in Mono each note starts its tones anew, so that every note of a bass hits alike, and connected notes slide. The host plays its arpeggiator. It has 39 controls, eight of them with lanes, and 25 programs.

### Ahjo Kantele

[Ahjo Kantele](../client/engines/c64/README.md) (`c64`) is the SID sound chip of the Commodore 64, in its two versions, with the tricks of the music routines that played it. A chip model takes register writes and runs every clock cycle: three oscillators with the four waveforms and their combinations, sync and ring modulation, the envelope with its late attack, the filter and the uneven converters of the 6581. A player turns notes into register writes on a frame clock of 50 Hz or more, which gives wave tables, pulse-width sweeps, stepped vibrato and filter sweeps, hard restart and chord arpeggios of one note a frame. It has 69 controls and 57 programs: leads, basses, chord arpeggios, keys, pads, drums and effects. It stacks three oscillators on one note, plays three notes in Poly, or runs a chord as an arpeggio. The model is written for this project ([ADR 0012](adr/0012-original-sid-model.md)); its 6581 filter and combined waveforms are estimates.

### Sampo

[Sampo](../client/engines/sampo/README.md) is a sampler for sliced loops ([ADR 0011](adr/0011-slice-sampler.md)). Each slice has a key from note 36 upwards, and the notes of a pattern play them, so a loop follows the tempo and can be transposed without time-stretching. A tail made from the end of a slice fills the hole when its note is longer. It has a filter, two envelopes, reverse play, 16 controls and 13 programs, and every slice has its own pitch, level and pan. A track can hold up to 32 loops ([ADR 0026](adr/0026-several-loops-in-one-sampler.md)), and each note says which one it plays. All of them go through the same controls and share the 24 slices that can sound at once. The voice receives its loops through `sample` of the engine contract: a recording goes to the audio thread once, also when several loops are cut from it, and a change of the slices sends only the slices of that loop.

### Vipunen

[Vipunen](../client/engines/vipunen/README.md) is a machine voice that speaks and sings the words of its notes. A formant synthesiser says the words in English, Finnish, French or German by rule, and a channel vocoder with 8 to 24 bands plays the notes of the track in its shape. A note holds the vowel of its syllable, a note without words carries the vowel on, and several words on one long note are a spoken sentence. The carrier mixes a saw or pulse with a triangle and pink noise, a low cut takes the bottom out of a voice that speaks over a track, and a compressor of one control evens out the syllables. Smooth takes away the undertone of the inner voice, De-ess holds the S under the vowels and Bright tilts the bands. It has 23 controls and 23 programs, and `npm run voices` measures how clean they are. It is a spike ([#124](https://github.com/aeontune/aeontune/issues/124), [ADR 0013](adr/0013-words-on-notes.md)).

### Ilmatar

[Ilmatar](../client/engines/ilmatar/README.md) is a voice that hums and sings ([ADR 0022](adr/0022-ilmatar-singing-voice.md)). It is modelled and not vocoded: vocal folds with irregular periods and breath, a mouth of eight formants and a nose of its own. The words, their syllables and four languages are the code of Vipunen, and a track without words hums or holds a vowel. One line of pitch runs through connected notes, and Hard tune sets it from hard steps to free singing. Color lets every held note swell, fall and change its brightness. Notes that sound together are separate voices, up to six, with one to four singers each. It has 21 controls and 24 programs: leads, hard tuning, soft voices, hums, vowels and choirs. Consonants come before the beat, so the engine uses the time that notes arrive ahead.

Ahjo Kantele models the SID chip, and no other engine models a particular instrument. Their sound has been measured on offline renders for pitch, level, aliasing and timing, and the owner has not yet listened to the programs.

### General MIDI

[General MIDI](../client/engines/general-midi/README.md) is a compatibility layer and not a synth to design sounds on: the 128 programs of General MIDI Level 1 under their standard names, in the 16 families. A track that plays it exports its program to the MIDI file, see [MIDI export](MIDI_EXPORT.md#general-midi-programs). [ADR 0007](adr/0007-general-midi-compatibility-layer.md) has the reasons.

One small voice plays every program: two oscillators, phase modulation of a sine, noise, a two-pole low-pass with an envelope, a level envelope, one LFO and a pitch bend at the start of a note. A program is a row of numbers for that voice, built from a base for its family and what the program changes. The engine has no samples. It plays 16 notes in mono, and a new note beyond that takes the place of the quietest tail. Its panel has Volume, Vibrato, Bright, Attack and Release, and the number of the program is a control that the panel does not draw.

One note of every program peaks at −12 dBFS at a typical pitch, by a measured table of gains. The programs are estimates by description, measured for level, pitch, length and silence at the end. Nobody has listened to them, and many will not resemble their name.

### MIDI

[MIDI](../client/engines/midi/README.md) is an engine without sound: its voice sends the notes of the track to a MIDI output through the Web MIDI API, as [ADR 0006](adr/0006-web-midi-instrument.md) decides. It is the only engine that also plays drum tracks. The notes are those that playback gives every engine, after the arpeggio or mono articulation of the track and with the velocity lane applied.

Playback queues notes on the audio clock, and the voice keeps each until 100 ms before it is due, or 1.5 s on a hidden page. It then sends the note on with a timestamp: the `performance.now()` time at which the listener hears that moment of the audio, taken from `AudioContext.getOutputTimestamp()` and later by the delay of the [master bus](#master-bus). Where a browser does not pair the two clocks, the current time and the output latency of the context stand in. One reading of the clocks is off by up to a millisecond, so the offset follows new readings slowly and jumps only after a pause or a change of the output device. A 25 ms timer hands messages over and never decides when one sounds.

A message that is sent cannot be taken back. A stop, a seek or an edit can therefore be heard up to 100 ms late on the gear, and a note whose note on is already out gets its note off at the same time. Nothing is left hanging: a note off goes to the port and channel of its note on, a sounding pitch ends before it is struck again, and stop, a removed track or another sound end every note and send All Notes Off. A seek and a moved loop end every note. Pause stops the audio clock, so sounding notes end and waiting ones play after resume. Mute, and solo on another track, end the notes and drop those that come. Leaving the page stops playback as before.

The fader, pan, filter, tone, inserts and meters of the channel, and the lanes that move them, do nothing on a MIDI track, since no audio returns from the gear. Note audition in the editors plays through the output as well.

The input of a track plays through to its output at once, without a timestamp: notes, controllers, pressure and pitch bend, moved to the channel of the track. System messages do not pass. Held keys and the sustain pedal are lifted when the ports, the channel or the project change, when the keyboard is unplugged and when the page goes away. Input is not recorded, and it does not play the instruments of other tracks.

The scheduling, the note offs and the input were tested with stand-ins for Web MIDI and the audio clock, and in Chromium with a stand-in for `navigator.requestMIDIAccess`. No MIDI device was used, so the timing at the gear is not measured.

### MIDI sync

The transport is the master of the tempo, or it follows the MIDI clock of one input, as [ADR 0010](adr/0010-midi-sync.md) decides. In both cases it sends its own clock to the outputs that the user chooses.

The sent clock has 24 pulses to a quarter note on the grid of the song. Each pulse gets the `performance.now()` time at which the listener hears its place, as a note of a MIDI track does, and is handed over at most 100 ms ahead. An output starts on a sixteenth note, with Start at the beginning of the song and with the song position and Continue elsewhere. A seek, a pause, a new loop range and a stop send Stop at once, and the output joins again at the next sixteenth of the new place. The passes of a loop send no position.

A followed clock steers the tempo of the transport and never a note. The tempo is measured over the last 48 pulses, and the place of the device is counted from Start, Continue, Stop and the song position. Ten times a second the transport takes the tempo of the clock, up to 8 % faster or slower while it is behind or ahead, and it jumps where it is more than 50 ms off. `Transport.setTempo` keeps the place that plays and moves what follows, and the lanes are written again from there. A song that the device started plays the place of the device, and a song that was started in the studio keeps its place and takes the tempo and the beat.

Audio clips are not stretched, and the tempo-synced parts of the synth engines are set when a voice is made, so both keep the tempo of the project while the studio follows another one. Sync was tested with stand-ins for Web MIDI and for a device, and not with hardware.

## Synthesised drum machines

Mielikki, Sampsa, Chip, Ahjo Vasara, Hex, Kohina and GM kits have no samples. [Their code](../client/drum-synth/README.md) renders each sound once for a sample rate, from resonators, filtered noise, square-wave clusters and models of two sound chips, with seeded noise so that a sound is the same every time. Playback uses the rendered sounds like the sampled ones, with the same hat choke and drum volumes. Tuoni model is a kit on trial: the sounds of Tuoni made in code, with numbers that `npm run fit` fitted to the recordings. It stays on trial until the owner has compared the two by ear ([#227](https://github.com/aeontune/aeontune/issues/227)). The levels are computed against Tuoni and Kaleva, and the circuit values are estimates that have not been compared with the machines.

The Kohina kit is there for its hi-hats: noise from 300 Hz up that is cut instead of fading ([ADR 0033](adr/0033-hi-hat-controls-and-noise-hats.md)). Its other drums are those of Sampsa and the Hex.

The GM kit is no machine. It has a sound for every key of the General MIDI percussion map, 35 to 81: 18 are the sounds of the Hex, Sampsa and Mielikki kits, and 20 are simple new ones, such as timbales, agogos, wood blocks, whistles, cuícas and three more cymbals. A drum part that was written for a General MIDI player has all of its sounds in it. Keys that the other kits treat as one sound, such as the two kicks, stay one sound.

## Kick, snare and hi-hat controls

The kick of every drum machine has Tune, Length, Body and Fall, and the snare has Tune and Length ([ADR 0023](adr/0023-kick-and-snare-controls.md)). A turned control makes a new one-shot for that track, and a drum without one plays the very buffer of the kit. `shapeSample` in `client/drum-kit.ts` keeps the last 16 shapes of each sound. A synthesised drum is rendered anew by its own model. A recorded one is taken apart once into its tone and the rest, and the tone is played again with another pitch, length and fall under the click as it was recorded ([how it works](../client/drum-synth/README.md#controls-of-the-kick-the-snare-and-the-hi-hats)). Shapes of the project are rendered before playback starts. While a knob turns, the next hit renders its own: at most 77 ms was measured for a Tuoni kick at four times its length, the first time, up to 36 ms after that and 1 to 12 ms for the other kits, inside the 180 ms that are queued ahead. Audition, the song preview, Save WAV and `npm run render` use the same function.

The closed and the open hi-hat have Tune, Length and Tone ([ADR 0033](adr/0033-hi-hat-controls-and-noise-hats.md)). Tone is a high shelf at 8 kHz on the finished sound, which keeps its energy. A recorded hat is taken apart into a texture at an even level and the level over time. Where a longer hat needs more texture than there is, it goes on as scattered pieces of 24 ms. Up to 400 % no repetition was measured that comes near a loop. A longer open hat is still cut by the next hat of its track. The first render of a turned hat took at most about 70 ms.

## Listening checks

Use the default Afterglow settings (seed 42, F minor, 124 BPM, eight bars per section) with each of the three genres. Compare bars 9–12 with each kit at 70% master volume. Check kick and bass balance, hat decay, clap attack, melodic clarity and loop timing. Test an open hat followed by a closed hat, on one drum track, where it is cut, and on two, where both sound. Compare the same notes at different velocities. Physical iOS startup, extended playback and subjective listening remain part of [#4](https://github.com/aeontune/aeontune/issues/4).

Audio tracks were checked in a browser with a generated WAV file: import, the waveform, playback through the channel with solo and mute, a loop that starts inside a clip, a changed loop, and a project whose sound is missing. Gain and fades were checked in Chromium by the samples: a whole clip, a start inside a fade, a loop that begins and ends inside fades, a stop and a change of the fades in the middle of one, and a saved WAV against the drawn fades. Twelve generated stereo stems of five minutes with 24 bits came in at once in under five seconds on a fast computer, and the page took up to 1.9 GB of memory. Recording was checked with a generated tone in place of the input, because the test browser blocks the microphone. A take from a real input, the latency allowance against a click, MP3 files, Safari and Firefox, and phones are not checked yet.

## Further instrument work

- Analog mono bass, virtual analog poly/supersaw, FM-style plucks/leads, atmospheric pads and chords/stabs.
- Curated preset library first; editable key parameters (filter, resonance, envelope, unison, modulation) are proposed, not a full synth editor.

Mixer: channel gain/pan, mute/solo, master gain, basic EQ, compression, reverb, delay and ducking; avoid clipping. Preview presets are independent of exported MIDI instrument selection. Stable instrument IDs keep projects portable.

Benchmark polyphony, CPU, memory, note scheduling jitter, loading and loop behavior on desktop and iOS. Use a user gesture to resume audio, lazy sample loading and graceful errors for missing kits. Do not publish owner samples until distribution rights are confirmed; development can use generated test tones and local placeholders.
