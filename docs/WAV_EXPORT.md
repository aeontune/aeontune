# WAV export

**Save WAV** writes the sound of a song to audio files. MIDI export carries the notes and none of the sound, so this is the way to take the synth engines, the drum machines, the TB-303, the audio tracks, the mixer and the automation out of the browser. [Issue #126](https://github.com/aeontune/aeontune/issues/126) describes the scope.

## What is saved

| Choice                    | File                                              | Format                |
| ------------------------- | ------------------------------------------------- | --------------------- |
| **Stereo mix**            | One WAV file with the whole song                  | 24-bit, 48 kHz        |
| **Multitrack**            | A ZIP archive with one WAV file for each track    | 32-bit float, 48 kHz  |
| **Save pattern as raw WAV** | One WAV file with one pattern, in the note editor | 32-bit float, 48 kHz  |

The stereo mix is the song as it plays, behind the master fader and the limiter of the output.

A multitrack save has a stereo file for each track that sounds in the mix, named with its place and the name of the track, such as `03 TB-303.wav`. All files have the same length and start at the first tick of the song, so they line up in a DAW. The master fader and the limiter are not in them. Each track is saved in one of three ways:

- **As in the mix**: behind the channel filter, the insert effects, the fader and the pan, with their automation.
- **Without effects**: without the insert effects. The filter, the automation, the fader and the pan stay.
- **Raw**: the instrument alone. No automation lane plays, and the track has no filter, no effects, no fader and no pan. Effects that are part of an instrument, such as the echo of Otava, stay.

The pattern of the note editor is saved raw in the same way, once and not as a loop, also from a muted track.

Files with floats keep samples that are louder than full scale, which a track can have without the limiter behind it. Lower the level in the DAW. The stereo mix has integer samples, which clip there as the output of the computer does.

## Which tracks

A track is saved when it sounds in the mix: it is not muted, it is in the solo if any track is soloed, its fader or its volume lane is above zero somewhere and it has notes or audio clips. The dialog counts these tracks. Tracks that play external gear through the MIDI instrument make no sound in the browser and are always left out, and an offline render sends them no notes.

The save uses the project as it is, without what a held knob or a bypassed lane changes for the session.

A clip or a slice sampler whose recording is not in this browser is silent in the file, as in playback. The dialog says how many recordings are missing.

A track that is not saved still plays unheard in the render if a compressor of a saved track listens to it. So the pad of a multitrack save ducks under the kick as it does in the mix, also when the kick is muted or not in the solo.

## How it renders

`client/wav-export.ts` renders with an `OfflineAudioContext`, faster than the song plays. It makes the same `Transport` that playback uses and gives it a tap in place of the output: the master, one channel behind its pan, or the input of one channel for a raw save. The engines, the TB-303, the drum machines, the filters, the inserts and the automation are therefore the code of playback, and nothing is written twice.

- Playback fills a short queue from a timer. A render has no timer: the context stops every second of its own clock, and `Transport.queue` schedules what starts in the two seconds after that. Scheduling a whole song at once would make the browser compute every waiting note in every block.
- Firefox cannot stop an offline context. There everything is scheduled before the start, which is slower, and a track of a synth engine with more than 4096 notes is refused, because the voice of an engine keeps no more waiting.
- A render starts 50 ms before the first tick, as playback does, so that the mixer has settled. The file leaves those 50 ms out.
- The render goes on for 12 seconds behind the end of the song for echoes and releases. The file ends 0.1 seconds behind the last sample above -80 dBFS and never before the end of the song. A sound that still rings after the 12 seconds fades out over 50 ms.
- Each track of a multitrack save is rendered alone, with only its own instrument and those of its sidechains in the context. The hi-hats of the other drum machines play along muted where the track has hi-hats, because a hat cuts the hat before it across tracks.
- The floats of all tracks are in memory until the archive is made, so a multitrack save is refused above 1.5 GB of them: about 70 minutes of audio over all tracks, with their tails. The archive stores the files without compression, with a ZIP writer of the project in `shared/zip.ts`.
- Nothing is uploaded. The files are made in the browser and handed to it as a download.

A synth engine that cannot load stops the save. Playback falls back to a plain sound there, and a file must not.

## Verified and open

Checked in Chromium on a Mac with the example songs: the stereo mix of Warehouse Sunrise (86 seconds, 14 tracks) rendered in about 6 seconds and its multitrack saves in 6 to 9 seconds. The first sound of each of its tracks was within a few samples of the tick of its first note, exactly so for the drum machines. Two renders of the mix differed by at most two steps of the 24 bits. A solo limited the save to its track, the three ways gave the expected levels and tails, and the dialog, its progress and the button of the note editor worked.

Not checked yet: listening to the files, opening them in a DAW, an unpacker other than the tests of the archive format, Safari, Firefox and its path without stops, phones, songs with audio tracks, and long songs near the memory limit.
