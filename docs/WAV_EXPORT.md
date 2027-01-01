# WAV export

**Save WAV** writes the sound of a song to audio files. MIDI export carries the notes and none of the sound, so this is the way to take the synth engines, the drum machines, Hiisi, the audio tracks, the mixer and the automation out of the browser. [Issue #126](https://github.com/aeontune/aeontune/issues/126) describes the scope.

## What is saved

| Choice                    | File                                              | Format                |
| ------------------------- | ------------------------------------------------- | --------------------- |
| **Stereo mix**            | One WAV file with the whole song                  | 24-bit, 48 kHz        |
| **Multitrack**            | A ZIP archive with one WAV file for each track and each group | 32-bit float, 48 kHz  |
| **Save pattern as raw WAV** | One WAV file with one pattern, in the note editor | 32-bit float, 48 kHz  |

The stereo mix is the song as it plays, behind the master fader and the [master bus](AUDIO_ENGINE.md#master-bus) with its limiter. After a stereo mix is saved, the dialog stays open and shows the loudness of the file in LUFS and its true peak, measured from the saved samples.

A multitrack save has a stereo file for each track that sounds in the mix, named with its place and the name of the track, such as `03 Hiisi.wav`. All files have the same length and start at the first tick of the song, so they line up in a DAW. The master fader and the limiter are not in them. Each track is saved in one of three ways:

- **As in the mix**: behind the channel filter, the tone, the trim, the insert effects, the fader and the pan, with their automation.
- **Without effects**: without the insert effects. The filter, the tone, the trim, the automation, the fader and the pan stay.
- **Raw**: the instrument alone. No automation lane plays, and the track has no filter, no tone, no trim, no effects, no fader and no pan. Effects that are part of an instrument, such as the echo of Otava, stay.

A [group of tracks](adr/0029-group-channels.md) has a file of its own, numbered after the last track, such as `07 Drums (group).wav`. What a file holds:

| File | As in the mix | Without effects | Raw |
| --- | --- | --- | --- |
| A track in a group | The channel of the track. Nothing of the group. | The same without the inserts of the track | The instrument alone |
| A group | All its tracks through the channel of the group | The same without the inserts of the group and of its tracks | No file |

To build the mix again, use the files of the groups and those of the tracks outside every group. With the files of the tracks in a group as well, these would sound twice. The dialog says so when the project has groups.

The pattern of the note editor is saved raw in the same way, once and not as a loop, also from a muted track.

Files with floats keep samples that are louder than full scale, which a track can have without the limiter behind it. Lower the level in the DAW. The stereo mix has integer samples, and the limiter keeps its wave below −1 dBTP, so nothing in it clips.

## Which tracks

A track is saved when it sounds in the mix: it is not muted, it is in the solo if any track is soloed, its fader or its volume lane is above zero somewhere and it has notes or audio clips. A track in a group also needs its group to sound, and a group is saved when one of its tracks is. The dialog counts both. Tracks that play external gear through the MIDI instrument make no sound in the browser and are always left out, and an offline render sends them no notes.

The save uses the project as it is, without what a held knob or a bypassed lane changes for the session.

A clip or a slice sampler whose recording is not in this browser is silent in the file, as in playback. The dialog says how many recordings are missing. A loop that no note plays does not count.

A track that is not saved still plays unheard in the render if a compressor of a saved track listens to it. So the pad of a multitrack save ducks under the kick as it does in the mix, also when the kick is muted or not in the solo.

## How it renders

`client/wav-export.ts` renders with an `OfflineAudioContext`, faster than the song plays. It makes the same `Transport` that playback uses and gives it a tap in place of the output: the master, one channel behind its pan, or the input of one channel for a raw save. The engines, Hiisi, the drum machines, the filters, the inserts and the automation are therefore the code of playback, and nothing is written twice.

- Playback fills a short queue from a timer. A render has no timer: the context stops every second of its own clock, and `Transport.queue` schedules what starts in the two seconds after that. Scheduling a whole song at once would make the browser compute every waiting note in every block.
- Notes for a synth engine and Hiisi travel to the audio thread as messages, and a browser takes no message while it renders. So the render starts, and goes on after each stop, only when every voice has answered that it has its notes (`client/worklet-sync.ts`). An instrument that does not answer within 10 seconds stops the save.
- Firefox cannot stop an offline context. There everything is scheduled before the start, which is slower, and a track of a synth engine with more than 4096 notes is refused, because the voice of an engine keeps no more waiting. If no voice answers before the start there, the render starts after the 10 seconds all the same, because it is not known whether Firefox takes messages that early.
- A render starts 50 ms before the first tick, as playback does, so that the mixer has settled. The file leaves those 50 ms out.
- The limiter of the master bus delays the mix by 94 frames. The stereo mix leaves them out too, so it starts on the first tick, as the files of a multitrack save do. Up to version 0.1.96 the mix was 288 frames late, which is the delay of the compressor node that stood there.
- A [vocal processor](AUDIO_ENGINE.md#vocal-processor) delays its channel by 36.6 ms, and the mix by as much, because the other channels wait. The mix leaves out the delay of the slowest channel that is in it, and a file of one track or one group that of its own, so all files start on the first tick. A dry or raw save has no inserts and no such delay.
- The render goes on for 12 seconds behind the end of the song for echoes and releases. The file ends 0.1 seconds behind the last sample above -80 dBFS and never before the end of the song. A sound that still rings after the 12 seconds fades out over 50 ms.
- Each track of a multitrack save is rendered alone, with only its own instrument and those of its sidechains in the context. A hi-hat cuts only the hats of its own track, so no other drum machine is needed.
- The floats of all tracks are in memory until the archive is made, so a multitrack save is refused above 1.5 GB of them: about 70 minutes of audio over all tracks, with their tails. The archive stores the files without compression, with a ZIP writer of the project in `shared/zip.ts`.
- Nothing is uploaded. The files are made in the browser and handed to it as a download.

A synth engine that cannot load stops the save. Playback falls back to a plain sound there, and a file must not. The same holds for the limiter of the master bus: a stereo mix is not saved where audio worklets cannot load.

## The same file every time

Two saves of the same project in the same browser have the same samples. This needs three things:

- **Notes arrive in time.** Up to version 0.1.87 the render did not wait for the messages above. In Chromium the notes of the first second were then late in nearly every save: the first sound of a pad on the first tick came 0.96 seconds into the file, and the first notes of a lead or a bass were missing. Which notes were late changed from save to save, and such files differed by up to 0.58 of full scale.
- **Sounds are added in a fixed order.** Chromium adds the inputs of an audio node in an order that changes, and with more than two of them the rounding changes too. That made one or two steps of 24 bits, and now and then it tipped the limiter to another gain for a moment, up to 938 steps or -79 dBFS for 70 ms. In a render no more than two sounds of notes, clips or channels meet in one node (`client/ordered-sum.ts`). Playback adds them directly.
- **Everything random has a seed**, in the engines and in the noise of the simple drum sounds.

The limiter of the master bus is plain arithmetic without randomness, and it gives the same output for any size of the blocks that it gets.

Another browser, another version of a browser or another computer may round differently. The ZIP archive of a multitrack save holds the time of the save for each file, so two archives differ in those bytes while the WAV files in them are the same.

## Loudness of the saved mix

`npm run loudness -- <file.wav> ...` measures WAV files by ITU-R BS.1770-4 with `shared/loudness.ts`: the loudness of the whole file in LUFS with both gates, the loudest 3 seconds, the true peak from four times the sample rate, the highest sample, and the samples at full scale with the longest row of them. `npm run render -- <song.aeon> --float` writes the mix with floats, which keep what the limiter lets through above full scale. The studio always saves 24 bits.

The baseline of version 0.1.94, before any work on the master bus ([issue #158](https://github.com/aeontune/aeontune/issues/158)), rendered in the headless Chromium 1259 of Playwright on a Mac:

| Example song | LUFS | Loudest 3 s | True peak | Samples at full scale |
| --- | --- | --- | --- | --- |
| Warehouse Sunrise | −17.9 | −15.2 | −4.79 dBTP | 0 |
| Pocket Quest | −17.2 | −15.8 | −4.79 dBTP | 0 |
| Clockwork Picnic | −18.5 | −16.7 | −4.84 dBTP | 0 |

The `ebur128` filter of ffmpeg reads the same loudness and peaks for these files. The float and the 24-bit files measure alike, so nothing is above full scale.

The limiter of the output is a `DynamicsCompressorNode`. Measured alone in the same browser with a sine of 1 kHz:

| In (dBFS) | −60 | −20 | −8 | −6 | −3 | 0 | +6 | +12 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Out (dBFS) | −56.77 | −16.77 | −4.77 | −3.29 | −2.33 | −2.01 | −1.35 | −0.71 |

- It raises everything below its threshold of −8 dBFS by 3.23 dB. This make-up gain follows from its settings and cannot be set.
- It delays the sound by 6.02 ms.
- A sine that starts at once at +12 dBFS peaks at −0.57 dBFS behind it, and a kick of 60 Hz at +6 dBFS over a quiet tone peaks at −0.84 dBFS. No sample passed full scale in these cases.
- In the three example songs it does not work at all: at a quarter of the master gain their loudness and their peaks fall by the same 12.0 to 12.1 dB. Their mix peaks at −8.0 dBFS before the limiter, which is its threshold.

So the saved mix of these songs does not clip. It is quiet: 3 to 4.5 LU below the −14 LUFS that streaming services play at, with 4.8 dB of unused room below full scale. Not measured: other browsers, and songs that drive the limiter hard.

### With the limiter of the master bus

Since version 0.1.97, phase 1 of the master bus ([ADR 0020](adr/0020-master-bus.md)) puts a fixed gain of 3.23 dB and a true-peak limiter with a ceiling of −1 dBTP in place of that node. The same songs, rendered in the same browser on the same day before and after the change:

| Example song | LUFS before | LUFS after | Loudest 3 s before | after | True peak before | after |
| --- | --- | --- | --- | --- | --- | --- |
| Warehouse Sunrise | −17.862 | −17.861 | −15.222 | −15.215 | −4.788 dBTP | −4.788 dBTP |
| Pocket Quest | −17.242 | −17.242 | −15.799 | −15.796 | −4.794 dBTP | −4.794 dBTP |
| Clockwork Picnic | −18.519 | −18.518 | −16.685 | −16.681 | −4.839 dBTP | −4.838 dBTP |

- No sample is at full scale, before or after. The float and the 24-bit files measure alike.
- Two renders of each song after the change are the same file, byte for byte, with floats and with 24 bits.
- The new mix is the old one, 288 frames earlier. Behind the first tenth of a second the two differ by −87 dB of the sound, which is the third decimal of the gain. In that first tenth of a second the old node had not reached its make-up gain: the first sample of each song was 2.5 dB below it and the sound 40 ms later 0.5 dB. That makes the 0.003 to 0.007 LU in the loudest 3 seconds.
- The limiter itself does nothing in these songs, because their peaks are 3.8 dB below its ceiling.

The limiter alone in Chromium, with a sine of 1 kHz:

| In (dBFS) | −60 | −20 | −8 | −6 | −3 | 0 | +6 | +12 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Out (dBTP) | −56.77 | −16.77 | −4.77 | −2.77 | −1.00 | −1.00 | −1.00 | −1.00 |

A song that drove the old node gets a different sound: up to −4.2 dBFS behind the master fader nothing is turned down now, and above it the ceiling holds. Not measured: songs that drive the limiter, other browsers, and what the limiter sounds like.

## In the native app

**Save WAV** of the [native app](PLAN.md#native-app) saves the same mix and the same multitrack archive, and its player renders them in place of the browser. It asks for the place of the file first, and the dialog shows the name of the saved file. A track whose instrument the app does not have yet is silent in the mix and gets no file in the archive. The other files keep their numbers. Saving one pattern comes with the note editor.

## Verified and open

Checked in Chromium on a Mac with the example songs: the stereo mix of Warehouse Sunrise (86 seconds, 14 tracks) rendered in about 6 seconds and its multitrack saves in 6 to 9 seconds. The first sound of each of its tracks was within a few samples of the tick of its first note, exactly so for the drum machines. A solo limited the save to its track, the three ways gave the expected levels and tails, and the dialog, its progress and the button of the note editor worked.

Repeated saves were compared sample by sample for [issue #149](https://github.com/aeontune/aeontune/issues/149), in Chromium 156 on a Mac: ten generated songs with six saves each while the page was kept busy, songs whose synths play from the first tick, each synth engine, Hiisi, simple drum sounds, overlapping mono and stereo clips, reverb, delay and a compressor with a sidechain, the example songs, and multitrack and pattern saves. No sample differed, and the first notes were at their place. Two saves of Pocket Quest through the dialog of a built app were the same file, byte for byte. In the WebKit build of Playwright, which is close to Safari, two single tracks and three whole mixes gave the same result. Four saves of a song of 62 seconds took 5.0 seconds in place of 4.7, measured once.

For the spike of the master bus the three example songs were rendered again with `npm run render`, twice each with floats and with 24 bits, and a stereo mix was saved through the dialog of the development build, which showed the loudness and the true peak of the table above.

For the [groups of tracks](adr/0029-group-channels.md) an eight-bar test song was rendered with and without groups, with a vocal insert on a track in a group and with groups that duck each other. The transport of playback, run on an offline clock with its short queue, gave the samples of the saved mix to within −139 dBFS, and `npm run render` gave the same samples as the dialog. The files of all three example songs, which have no groups, were identical to those of version 0.1.104.

Not checked yet: listening to the files, opening them in a DAW, an unpacker other than the tests of the archive format, Safari itself, Firefox and its path without stops, phones, songs with audio tracks, and long songs near the memory limit.
