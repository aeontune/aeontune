---
title: Make your first track
searchTitle: Make your first track in the browser
description: Go from an empty project to a MIDI file in your DAW, step by step with pictures from the AeonTune studio.
---

This guide takes a generated arrangement, makes it yours and brings it to your DAW. You need a Google account to sign in. The studio also opens on a phone, but the editors are easier to use on a larger screen.

## 1. Create a project

[Open the studio](../app/) and sign in. Go to **Projects**, choose **New project** and select **Local generator**. Pick a genre, tempo and key, and choose **Generate local**.

![New project form with Local generator selected and fields for title, genre, tempo, key, mode and bars per section](../../assets/studio/new-project.webp)

Choose **Blank project** instead to write everything yourself. Add tracks to it with **+** next to **Track**. A new track is empty and opens on its settings, where you choose its instrument, name and workflow.

## 2. Find your way around

![The arrangement with sections, loop pins, four colored tracks and the whole song in small](../../assets/studio/arrangement.webp)

- The names at the top show the sections of the song. The pins below them mark the loop (**L** and **R**) and the end of the song (**E**).
- Each track has its sound on the left and its clips on the right. The arrow of a track opens its other settings.
- The strip below the tracks shows the whole song. Drag its window to scroll and its edges to zoom.
- The **Note editor** and the **Mixer** are below the timeline. Select a clip to see its notes. **Lyrics**, at the bottom, holds the words of the song.

Press the green play button to listen from the start.

## 3. Loop the part you work on

Drag the green play marker in the ruler, or select a place on the ruler, to choose where the song starts to play. The space bar plays and pauses. Drag the pins **L** and **R** around a few bars and press the loop button next to play. The loop keeps playing while you edit, so you hear each change in context.

![Loop pins L and R around bars 1 to 4](../../assets/studio/loop.webp)

## 4. Change the notes

Select a clip to open it in the note editor.

![Piano roll with a lead melody](../../assets/studio/piano-roll.webp)

- Click an empty cell to add a note. Click the note again to remove it.
- Drag a note to move it. Pull its right edge to make it longer or shorter.
- Right-click a note to accent it. For drums, turn on **Accent** and tap the steps.
- Click the piano keys to hear a pitch.

Try moving a few notes of the lead first. If you don’t like the result, choose **Undo**.

## 5. Shape the arrangement

- Drag a clip by its left edge to another bar.
- Pull the right edge of a clip to resize it.
- Right-click a clip to duplicate its pattern or remove it.
- Drag the right edge of a section to change its length.

Leave some space. Removing the drums or bass for a few bars makes their return stronger.

## 6. Choose sounds and mix

Pick a sound from the menu next to the track name. For an acid bass line, choose **TB-303** and open **Sound settings** in the mixer. Turn **Cutoff** and **Resonance** while the loop plays.

![Mixer with channels for drums, bass, lead and master, and volume knobs for the drums](../../assets/studio/mixer.webp)

Balance the volumes, then try **Filter** and **Effects** on one channel at a time.

To add your own sound, press **+** next to **Track** and choose **Audio** from the instrument menu of the new track. In **Instruments**, **Import** adds an MP3 or a WAV file, and **Record** records the input that you choose while the song plays. Your browser asks before it lets AeonTune use the microphone. Drag a clip by its grip to move it, and drag its edges to cut it.

## 7. Save and export

![The bar with playback, tempo and key, the song title, and the save, .aeon and MIDI buttons](../../assets/studio/export.webp)

- The **disk** button keeps the project in this browser. Clearing the browser data deletes it.
- **.aeon** downloads the whole project. Keep it as a backup and open it with **Import project**. The sounds that you imported or recorded are in the file too.
- **MIDI** downloads the notes for your DAW.
- **WAV** saves the sound: one stereo file of the song, or a ZIP archive with a file for each track.

## 8. Continue in your DAW

Import the MIDI file into your DAW and choose an instrument for each track. MIDI carries notes and not sounds. To keep the sounds of AeonTune, save a multitrack **WAV** and drag its files to audio tracks of your DAW. They all start at the first bar. The drums are on MIDI channel 10 and use General MIDI notes, so a General MIDI drum kit plays them without remapping.

## Try next

- Open **Lyrics**, choose **Tap timing** and paste the words of your song to time them as it plays.
- Generate a song with **Random Acid**, then note its seed if you want it back.
- Switch a track to **Patterns** and place the same pattern in several bars.
- [See everything the studio does](../features/).
