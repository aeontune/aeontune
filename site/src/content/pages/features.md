---
title: Features
searchTitle: Features of the browser music studio
description: Arrange with clips or patterns, edit notes in a piano roll and step sequencers, mix, and export MIDI and WAV. What the AeonTune studio does today.
---

The studio runs in your browser. It covers the work between an idea and a finished arrangement. Mixing down and mastering stay in your DAW.

![A song in the studio: playback controls, sections and loop pins at the top, colored tracks for drums, bass, chords and lead with their notes, and the whole song in small below](../../assets/studio/arrangement.webp)

## Three ways to start

- **Blank project** gives you an empty timeline with your own name, tempo and length.
- **Local generator** writes a four-section arrangement in Progressive House, Melodic House & Techno or Trance. You choose the tempo, key, mode and section length.
- **Random Acid** writes 60 to 90 bars of drums, bass and lead with filter movement. The same seed always gives you the same song.

The generators run in your browser and use fixed musical rules, not AI. Everything they write is ordinary notes that you can change.

You can also describe a song to Claude or Codex on your computer and open the `.aeon` file that it writes. [See how in the guide](../guide/#write-songs-with-claude-or-codex).

## Arrange with clips or patterns

Each track works in one of two ways, and one song can mix both.

**Timeline** tracks hold clips of any length. Drag a clip to move it and pull its right edge to resize it. Editing a clip leaves its copies as they were.

**Pattern** tracks have one cell for each bar. Write notes on an empty bar to make a pattern, and drag its edge to repeat it. Change a pattern and it changes everywhere it plays.

![Tracks where each bar shows the number and notes of its pattern, with bar 10 of the acid bass open below, repeated seven times](../../assets/studio/patterns.webp)

The strip below the tracks shows the whole song. Drag its window to scroll and its edges to zoom. Each track has a color that its patterns, notes and mixer channel share.

**Pattern Play** plays the patterns live. Choose a pattern for each track, start them together and switch tracks one by one while the music goes on. Mute and mix as you like: the song stays as it was.

**Pattern Rec** records a MIDI keyboard into a pattern while it loops. Add to it or replace it on each pass, with patterns of other tracks as backing, and take back a pass with Undo.

Section markers such as Intro, Verse, Chorus and Breakdown name the parts of the song. They are included in the MIDI file.

## Edit notes by hand

The **piano roll** is for melodies, bass lines and chords. Click to add a note, drag to move it and pull its edge to change the length.

![Piano roll with a lead melody](../../assets/studio/piano-roll.webp)

The **drum sequencer** has a row of 16 large steps for each drum. Tap or swipe to write a beat, and add accents with a button.

![Drum sequencer with rows of steps for kick, snare, clap, hi-hats and rim, and accents on the kick and snare](../../assets/studio/drums.webp)

The **Hiisi sequencer** writes acid lines step by step with keys, ties, slides and accents. Notes can slide into the next one, and accents make them hit harder. A bar can be saved as a pattern file for a Behringer TD-3.

![Hiisi sequencer with notes at their pitch, accents, slides and three octaves of keys](../../assets/studio/acid-steps.webp)

Other bass lines and mono melodies have the same steps, with ghost notes and up to four repeats within a step.

These editors work on a phone too, with large steps for the selected drum and one octave of keys.

![Drum sequencer on a phone with large steps for the kick](../../assets/studio/phone-drums.webp)
![Hiisi sequencer on a phone with two lines of steps and one octave of keys](../../assets/studio/phone-acid.webp)

The **chord editor** writes whole chords to a clip. Undo and redo cover your changes to the open project.

## Sounds

[See every instrument](../instruments/) with pictures from the studio.

- **Drums:** nine drum machines, one on each drum track, with a volume knob for every drum that you use: Tuoni, Kaleva, Mielikki, Sampsa, Chip, Ahjo Vasara, Hex, Kohina and a General MIDI kit. Tune the kick, the snare and the hi-hats, make them shorter or longer, give the kick more weight and the hi-hats more or less top.
- **Bass:** Hiisi, a modelled bass synthesizer for acid lines with tuning, cutoff, resonance, envelope, decay and accent, Turso, a rhythm bass that reads damping, ghost notes, accents and slides from your notes, and Ukko, a wavetable synth with sub basses, wobble basses and build-up effects.
- **Harmony and melody:** Otava, a seven-saw polysynth with pads, leads and an arpeggiator that follows the tempo, Kullervo, an analog-style polysynth for massive pads and brass, Louhi, an organ with nine drawbars, percussion and a rotary speaker for organ basses, stabs, chords and arpeggios, Ahjo Kantele, a model of the sound chip of a 1980s home computer with its leads, basses and chord arpeggios, and Glass pluck.
- **Guitar:** Ilmarinen, a machine guitar for hard riffs, power chords, leads and walls of open chords. Short notes are muted and long ones ring, connected notes bend the string, and the lowest keys scrape the pick along it. A flanger and a wah sit before or after its drive. It is computed, without recordings of a guitar.
- **General MIDI:** the 128 standard programs as simple synthesised sounds. MIDI export names the program, so another player picks the same instrument.
- **Voice:** Vipunen, a machine voice that speaks and sings the words you write on its notes through a vocoder, and Ilmatar, a voice that hums and sings them, from hard tuning to free singing. Both know English, Finnish, French and German and are computed, without recordings of anyone.
- **Loops:** Sampo, a sampler that cuts a loop into slices and plays them with notes, so the loop follows your tempo and can be transposed. One track can hold several loops, such as a groove, its fills and an ending. It opens REX files with their own slices, and WAV and MP3 files.
- **Audio:** a track for your own recordings. Import MP3 and WAV files, or record a take from the input you choose while the song plays. Move, cut and fade the clips by their waveforms on the timeline, and set the gain of each. Several files at once, such as the stems of a song, get a track each.

![The Hiisi module with a waveform switch and knobs for tuning, cutoff, resonance, envelope modulation, decay and accent](../../assets/instruments/hiisi.webp)

## Follow the lyrics

Write the lyrics of your song as lines on the timeline. The **Lyrics** panel follows the song and marks the line that is sung. To time a text, paste it, start the song and press Enter where each line starts. A row such as `[Chorus]` can become a section.

SRT subtitle files can be imported and exported, with an offset for recordings that do not start on bar 1.

## Mix and automate

Every channel has volume, pan, mute, solo and a level meter, and a trim that raises a quiet sound by up to 24 dB. Add a low-pass or high-pass filter, correct the sound with a low cut and a four-band equalizer, set its stereo width, and chain delay, overdrive, reverb, compressor and a vocal processor in the order you like. A compressor can listen to another track, so a pad ducks under the kick. The vocal processor corrects the pitch of one voice to a key and scale, from gentle to hard, softens S sounds, evens the level and adds doubles at the sides.

Let several tracks play through one **group**, such as the layers of a kick or a bass. The group has a channel of its own with the same controls and effects, so one compressor, one fader or one filter sweep shapes all of them.

![Mixer with channels for drums, bass, chords, lead and master](../../assets/studio/mixer.webp)

Arm a track and move its fader or a knob while the song plays to record the movement. Volume, pan, cutoff and resonance have lanes on every track and group, recordings included. Some instruments have lanes of their own: the wobble of a bass can change its rate from note to note, and a voice its breath and size. Move a control to take over from its automation, then return to it with one button. Add, move and remove the points of the curve on the timeline. A point leads to the next one in a line or holds its value until then, for a filter that steps from note to note.

## Save and export

- **MIDI** carries the notes, track names, tempo and section markers to your DAW. Sounds, effects and automation stay in AeonTune.
- **WAV** carries the sound. Save the whole song as a stereo mix, or every track as its own file in a ZIP archive: as it sounds in the mix, without its effects, or raw. A group of tracks gets a file of its own. A single pattern can be saved raw from the note editor. The files are made in your browser and nothing is uploaded.
- **.aeon** files hold the whole project, with the sounds of its audio clips and loops. Use them for backups or to move a project to another browser.
- **Recordings** of audio tracks and the loops of Sampo stay in the browser where you imported or recorded them. The .aeon files that you export carry them along.
- **Save project** keeps the project in this browser. Nothing is uploaded.

## Planned

Prompting in the studio itself: AI-assisted composition and changes for selected tracks or sections. Every suggestion will be an edit you can accept, change or reject. Progress is tracked [on GitHub](https://github.com/aeontune/aeontune/issues).

[Make your first track](../guide/) or [open the studio](../app/).
