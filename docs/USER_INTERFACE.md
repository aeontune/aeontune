# User interface

## Current hosted workspace

After signing in, use **Home** for recent projects, **Projects** to create, import and open projects saved on this browser, **Studio** to return to the open arrangement, **Account** for your email, role and sign-out, and **Administration** for authorized account management. The same studio runs offline in local development.

If the sign-in service is slow, the page shows a startup message after four seconds. If the check fails or reaches its 20-second limit, choose **Retry** to check the session again.

## Start an arrangement

From **Projects**, choose **New project** and select **Blank project** or **Local generator**. The blank project starts with a name, tempo and length. The local generator also offers genre and key choices. Import .aeon and older JSON files using **Import project**. In Studio, use **Save project** for local storage, **Export .aeon** for an editable copy, or **Export MIDI** for a DAW. Use **+** beside the Track heading to add a drum kit or melodic instrument. Click a track name to rename it. Drums and Instruments are grouped in the horizontally scrolling timeline. Change the sound in the track header. Drum tracks set to **Project kit** follow the kit selected in the Drums group. Select **+** on an empty bar to create a drum, mono or piano pattern or place an existing one. Selecting a clip opens its note editor. Drag a clip to a bar on a compatible track, or use **Clip settings** to set its destination and timing on touch or with the keyboard. Existing patterns can be placed more than once. Editing one placement creates an independent copy when the pattern is shared.

Use **Play**, **Pause**, **Resume** and **Stop** in the transport. Enable **Loop** to repeat the selected bars. Drag the handles on the timeline ruler or use the **Loop start** and **Loop end** sliders. The ruler highlights the loop and the current bar.

Use **Add automation** on a track and choose a parameter. Arm that track with **Rec**, then move the slider during playback. You can arm several tracks independently. **Save recording** adds its points to the project and Undo removes that edit. Filter cutoff and resonance apply a low-pass filter to the selected track. Velocity scales existing note velocities on playback. Save the project to keep the lanes across sessions. MIDI export uses the underlying notes and excludes browser automation.

## Visual direction

The full-width studio uses compact controls, aligned track headers and a bar ruler. The public site and studio use Vector ([#64](https://github.com/aeontune/aeontune/issues/64)). Layered cool grays and near-black text keep dense grids readable. Lavender marks primary actions, and teal identifies selected editor controls and notes. Rounded ends and accent bands frame navigation and transport. Space Grotesk heads the interface, IBM Plex Sans is used for controls and body copy, and musical positions use tabular figures. Both fonts are self-hosted under the SIL Open Font License.

On wide screens, project files and composition controls sit alongside the arrangement. On narrow screens, the same controls stack, and the arrangement and note grids scroll inside the editor.

## Homepage teaser

The public page pairs a generated light product photograph of a DJ controller and laptop with an actual AeonTune screenshot. The screenshot shows the offline Afterglow demo arrangement. It contains no account or private project data and opens at full size from the teaser. The layout preserves both devices on mobile and distinguishes current MIDI tools from planned AI assistance.

## Steps logo

Steps is a five-square mark based on a tracker pattern. Use the lavender-and-teal version for the site and studio headers and small icons. The near-black version suits single-color use, and the near-white reversed version suits dark backgrounds. All versions have transparent backgrounds. The outlined wordmark uses Space Grotesk.

| Asset | Vector colors | Monochrome | Reversed |
| --- | --- | --- | --- |
| Combined logo | [SVG](../client/brand/aeontune.svg) | [SVG](../client/brand/aeontune-monochrome.svg) | [SVG](../client/brand/aeontune-reversed.svg) |
| Mark and favicon | [SVG](../client/brand/steps.svg) | [SVG](../client/brand/steps-monochrome.svg) | [SVG](../client/brand/steps-reversed.svg) |
| Wordmark | — | [SVG](../client/brand/wordmark.svg) | [SVG](../client/brand/wordmark-reversed.svg) |

## Playback and mixer

Select **TR-808** or **TR-909** and press **Play** to hear the arrangement. Use **Pause**, **Resume** or **Stop** and the bar slider to move around. **Preview 4 bars** starts at the selected bar or the second section by default. **Preview from clip** and **Preview from chord** start at the corresponding event. Set the loop start and end on the timeline, enable **Loop**, then press **Play** to repeat those bars while editing. The transport stays visible above the editor with the playing range and current bar · beat. Switching clips or views leaves the loop in place. Edits, undo and redo affect upcoming notes. Use **Write chord to clip** to hear chord changes. Turn **Loop** off to finish the current pass, or press **Stop** to return to the start bar immediately.

Switch kits during playback to compare them. The drum grid shows the selected kit's voices and any other notes already in the pattern. Open **Mixer** below the timeline for vertical channel faders, horizontal pan, mute, solo and synth settings. Mute takes precedence over solo. Mixer adjustments are temporary and reset when opening a project.

## Manual editing

- Choose **Start blank project** to write from scratch or **Generate offline** to start with an arrangement.
- Select a clip in the timeline or the clip selector. Open **Clip settings** to adjust its position in bars and beats, length, repeat and transposition. Removing a clip keeps its pattern available. Use **Add a track** for a new MIDI lane.
- Select a piano pattern in the timeline or use **Piano roll** to edit the selected clip. The grid opens at the pattern’s first note. Select a different pattern bar or octave to edit another part. Click or tap an empty step to draw a note and a filled step to select it. Arrow keys move between steps and Enter or Space activates a step. Use the note form for pitch, position, length and velocity. Enter positions as bar.beat, for example `2.3` for the third beat of the second bar. **Use exact ticks** switches to tick values. The nudge buttons move or resize the selected note by a sixteenth. Click a filled step again to cycle through notes starting at the same pitch and step.
- In **Drum sequencer**, select a MIDI channel 10 track and open or create a clip to toggle sixteenth-note hits. The editor, track and clip selectors stay in view. On a small screen, use **Beat 1** through **Beat 4** to move horizontally in either note grid. Use Piano roll to edit off-grid hits. **Chords** shows the song’s progression. If a clip is selected, the editor highlights chords that overlap the clip. **Write chord to clip** adds a supported triad to the chosen melodic clip. Use **Preview from chord** to hear the result in context.
- **Undo** and **Redo** cover edits to the open project. Editing notes in a shared pattern copies that pattern for the selected clip. Locks protect material against placement and note edits. Save the project in this browser or export the edited notes as MIDI.

## Planned studio features

Desktop-first DAW-like workspace; tablet editing and mobile audition/prompting are secondary. English UI.

- Transport: play/pause/stop, loop, BPM, key, meter, time/bar position and connection state.
- Arrangement: track lanes, section headers, clips, zoom/scroll, drag, copy, resize, selection, locks, mute and solo. Show chord and energy lanes.
- Piano roll: draw, select, move, resize and delete notes; multi-select, velocity editing, snap/grid, quantize, transpose, undo/redo, keyboard shortcuts and scale hints. Allow a user to write a melody without importing MIDI.
- Drum step sequencer: kit voice rows, 16th-note grid with selectable resolution, velocity, swing, fills and pattern length.
- Chord editor: timed chord events, voicing and inversion hints; audition changes and explicitly choose affected tracks.
- AI panel: prompt, target scope, progress, errors and proposal diff; accept/reject, audition alternatives and preserve locks.
- Mixer/preset browser: practical track controls, sound selection and basic effects.
- Project management: new/open native project, autosave, explicit export/import of JSON project files, undo/redo and revision history. No MIDI import.

Use hash routing or a single workspace path compatible with static Pages. Avoid exposing provider secrets. Include keyboard navigation, accessible labels, high-contrast selection states and controls outside canvas.

## Audition bass and arpeggios

In the default arrangement, set the loop to bars 9–12, enable **Loop** and press **Play**. Change **Sound** in the timeline header on the Bass track to compare **Sub bass**, **Deep sub** and **Acid bass** with either drum kit. Overlap notes in the piano roll to hear Slide. Increase velocity above 80 to hear Accent. Adjust Cutoff, Resonance and Decay while listening.

Try **Bright arp** on Chords / Pad. Choose a direction, rate, octave range and gate length. The arpeggiator follows notes in the clip. Use **Write chord to clip** for harmony events. Adjust the arpeggiator controls in **Mixer**. Locked tracks keep their current sound. The selected sound is saved with the project. Mixer adjustments and synth controls are for the current listening session. Saving the project and exporting MIDI preserve the original notes.
