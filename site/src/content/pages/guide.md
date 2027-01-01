---
title: Make your first track
searchTitle: Make your first track in the browser
description: Go from an empty project to your DAW, step by step with pictures, and write songs by prompting Claude or Codex.
---

This guide takes a generated arrangement, makes it yours and brings it to your DAW. You need a Google account to sign in. The studio also opens on a phone, but the editors are easier to use on a larger screen.

You can also describe a song in words and let Claude or Codex write it: [write songs with Claude or Codex](#write-songs-with-claude-or-codex).

## 1. Create a project

[Open the studio](../app/) and sign in. Go to **Projects**, choose **New project** and select **Local generator**. Pick a genre, tempo and key, and choose **Generate local**. The instruments differ from song to song.

![New project form with Local generator selected and fields for title, genre, tempo, key, mode and bars per section](../../assets/studio/new-project.webp)

Choose **Blank project** instead to write everything yourself. Add tracks to it with **+** next to **Track**. A new track is empty and opens on its settings, where you choose its instrument, name and workflow.

## 2. Find your way around

![The arrangement with sections, loop pins, four colored tracks and the whole song in small](../../assets/studio/arrangement.webp)

- The names at the top show the sections of the song. The pins below them mark the loop (**L** and **R**) and the end of the song (**E**).
- Each track has its sound on the left and its clips on the right. The arrow of a track opens its other settings.
- The strip below the tracks shows the whole song. Drag its window to scroll and its edges to zoom.
- The panels are below the timeline. Select a clip to see its notes in the **Note editor**. **Instruments** has the controls of every sound, and the **Mixer** has the levels and effects.
- **Lyrics**, at the bottom, holds the words of the song. It is folded until you open it with **+**.

Press the green play button to listen from the start.

## 3. Loop the part you work on

Drag the green play marker in the ruler, or select a place on the ruler, to choose where the song starts to play. The space bar plays and pauses. Drag the pins **L** and **R** around a few bars and press the loop button next to play. The loop keeps playing while you edit, so you hear each change in context.

![Loop pins L and R around bars 1 to 4](../../assets/studio/loop.webp)

## 4. Change the notes

Select a clip to open it in the note editor.

![Piano roll with a lead melody](../../assets/studio/piano-roll.webp)

- Click an empty cell to add a note. Click the note again to remove it.
- Drag a note to move it. Pull its right edge to make it longer or shorter.
- Right-click a note to accent it.
- Drums open in a step sequencer. Tap a step to switch it on or off, and turn on **Accent** to accent steps.
- The dice button writes new notes in the key and chords of the song. It keeps the notes that you wrote yourself.
- Click the piano keys to hear a pitch.

Try moving a few notes of the lead first. If you don’t like the result, choose **Undo**.

## 5. Shape the arrangement

- Drag a clip by its left edge to another bar.
- Pull the right edge of a clip to resize it.
- Right-click a clip to duplicate its pattern or remove it.
- Drag the right edge of a section to change its length.

Leave some space. Removing the drums or bass for a few bars makes their return stronger.

## 6. Choose sounds and mix

Pick an instrument from the menu next to the track name. Its controls are in the **Instruments** panel, where each track has a module of its own. Most synths have a list of programs: step through them with the arrows, or select the name of the program to see them all. [See every instrument](../instruments/).

For an acid bass line, choose **Hiisi** on the bass track. Turn **Cutoff** and **Resonance** in its module while the loop plays.

![The Hiisi module with its waveform, tuning, cutoff, resonance, envelope modulation, decay and accent](../../assets/instruments/hiisi.webp)

Some instruments had other names before version 0.1.108. Songs from then open and sound as before, and show the new names:

- TB-303 is now **Hiisi**.
- TR-808 is now **Tuoni**, TR-909 **Kaleva**, TR-606 **Sampsa** and CR-78 **Mielikki**.
- C-64 is now **Ahjo Kantele**, and its drum kit SID is **Ahjo Vasara**.
- The Autotune knob of Ilmatar is now **Hard tune**.

Balance the volumes in the mixer, then try **Filter**, **Tone** and **Effects** on one channel at a time. Tone has a low cut, an equalizer and the stereo width. The effects are delay, overdrive, reverb, compressor and vocal, which tunes a voice, softens its S sounds and evens its level. To shape several tracks at once, open the settings of a track with the arrow at the end of its row and choose **New group**, then let the other tracks join it.

![Mixer with channels for drums, bass, chords, lead and master](../../assets/studio/mixer.webp)

To add your own sound, press **+** next to **Track** and choose **Audio** from the instrument menu of the new track. In **Instruments**, **Import** adds MP3 or WAV files, and **Record** records the input that you choose while the song plays. Your browser asks before it lets AeonTune use the microphone. Drag a clip by its grip to move it, and drag its edges to cut it.

## 7. Save and export

![The bar with playback, tempo and key, the song title, and the save, .aeon, MIDI and WAV buttons](../../assets/studio/export.webp)

Choose **Save** in the bar to open these commands:

- **Save project** keeps the project in this browser. Clearing the browser data deletes it.
- **Export .aeon** downloads the whole project. Keep it as a backup and open it with **Import project** in **Projects**. The sounds that you imported or recorded are in the file too.
- **Export MIDI** downloads the notes for your DAW.
- **Save WAV** saves the sound: one stereo file of the song, or a ZIP archive with a file for each track. After a stereo mix you see its loudness and peak level.

## 8. Continue in your DAW

Import the MIDI file into your DAW and choose an instrument for each track. MIDI carries notes and not sounds. To keep the sounds of AeonTune, save a multitrack **WAV** and drag its files to audio tracks of your DAW. They all start at the first bar. The drums are on MIDI channel 10 and use General MIDI notes, so a General MIDI drum kit plays them without remapping.

## Try next

- Open **Lyrics**, choose **Tap timing** and paste the words of your song to time them as it plays.
- Generate a song with **Random Acid**, then note its seed if you want it back.
- Switch a track to **Patterns** and place the same pattern in several bars.
- [See everything the studio does](../features/).

## Write songs with Claude or Codex

A coding agent on your computer, such as Claude Code or Codex, can write a whole song as an `.aeon` file or change one that you exported. You describe the music, the agent writes the notes, and you open the file in the studio. This works today.

We plan to bring prompting into the studio, so that you can ask for changes directly in the open song. That is not available yet: the **Assistant** button in the studio only says so for now.

### Set it up once

You need Git, Node.js 22 and [Claude Code](https://code.claude.com/docs) or [Codex](https://developers.openai.com/codex), with an account for the one you choose. Get the AeonTune source code and start the agent in its folder:

```bash
git clone https://github.com/aeontune/aeontune.git
cd aeontune
npm ci
```

Then run `claude` or `codex`. The folder has a skill, `aeontune-aeon-files`, that tells the agent how the file format works and which instruments and programs exist. Name the skill in your first prompt: `/aeontune-aeon-files` in Claude Code, `$aeontune-aeon-files` in Codex. If the agent does not find it, ask it to read `.agents/skills/aeontune-aeon-files/SKILL.md`.

### Ask for a new song

Describe the style, tempo, key, length, instruments and how the song develops. For example, in Claude Code:

```text
/aeontune-aeon-files Write a melodic techno song in F minor at 124 BPM, 64 bars.
Kaleva drums, a rolling bass on Ukko, a slow Kullervo pad and an Otava arpeggio.
Start with drums and bass, take the drums out for 8 bars in the middle,
and bring everything back for the ending.
Save it as work/night-drive/night-drive-v001.aeon.
```

In Codex, start the same prompt with `$aeontune-aeon-files`. The agent checks the file before it saves it. The `work` folder stays on your computer when you update or share the source code.

In the studio, go to **Projects**, choose **Import project** and select the file. Every note, sound and mixer setting can be edited as usual.

### Ask for changes

Listen first. The agent cannot hear the song, so tell it what you hear and where. Bar numbers and track names help:

```text
In bars 17 to 32 the bass is too busy. Keep its rhythm but use half as many notes.
Add an open hi-hat on the off-beats from bar 33, and turn the pad down a little.
Leave the lead as it is. Save it as version 002.
```

If you have edited the song in the studio, export it with **.aeon**, move the file to the `work` folder and ask the agent to continue from it. Otherwise it works on its own older version and your edits are not in the result.

### Get better results

- Ask for one or two changes at a time and listen between them.
- Say what must stay the same. Ask for a new file for each version, so that you can go back.
- Name instruments from the [Instruments page](../instruments/), or describe the sound and let the agent choose.
- Describe a mood or a style instead of asking for a copy of an existing song.
- Expect to adjust the levels and sounds by ear in the studio.

AeonTune does not send your song anywhere, but the agent sends your prompts and the files that it reads to its own provider. Check the terms of the provider before you use material that you want to keep private.
