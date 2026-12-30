# User interface

## Current hosted workspace

The studio is at `/app/`. Choose **App** or **Sign in** in the top menu of the content pages. The app has a bar of its own with its pages, the guide and **Sign out**. The logo leads back to the front page.

After signing in, use **Home** for recent projects, **Projects** to create, import and open projects saved on this browser, **Studio** to return to the open arrangement, **Account** for your email and role, and **Administration** for authorized account management. The same studio runs offline in local development.

If the sign-in service is slow, the page shows a startup message after four seconds. If the check fails or reaches its 20-second limit, choose **Retry** to check the session again.

## Start an arrangement

From **Projects**, choose **New project** and select **Blank project** or **Local generator**. The blank project starts with a name, tempo and length. The local generator also offers genre and key choices. Its drums play one of five drum machines, TR-808, TR-909, Chip, SID or Hex, and the bass, chords and lead each get a program of Otava or Ukko that suits the part. Every generated song draws a seed of its own, so the instruments differ from song to song. **Random Acid** writes 60 to 90 bars of drums, bass and lead with filter automation, and picks its drum machine from the seed: TR-909, TR-808 or TR-606. Set a tempo and a seed, or choose **New seed**. The same seed recreates the same song, and the default project name includes it. Import .aeon files using **Import project**. **Remove unused sounds** frees the space of recordings and imported sounds that no saved project and not the open one uses. It shows their number and size and asks first, and it needs every other AeonTune tab closed. In Studio, use **Save project** for local storage, **Export .aeon** for an editable copy with its sounds, **Export MIDI** for the notes in a DAW, or **Save WAV** for the sound. **Save WAV** opens a dialog with **Stereo mix**, one file with the song as it plays, and **Multitrack**, a ZIP archive with a file for each track that sounds: as in the mix, without its effects, or raw, which is the instrument alone. A bar shows the render and **Cancel** ends it. In the note editor, the download button beside **Hear pattern** saves the pattern raw as one file. See [WAV export](WAV_EXPORT.md). Use **+** beside the Track heading to add a drum kit or melodic instrument. Click a track name to open the track in the note editor. The arrow on the right opens the settings of the track, with its name and color. The timeline scrolls horizontally, and its tracks stand in the order of the **Instruments** panel. Change the sound in the track header. Select **+** on an empty bar to create a drum, mono or piano pattern or place an existing one. Selecting a clip opens its note editor. Drag a clip to a bar on a compatible track, with the touch grip or use Alt+Arrow on a focused clip to move it by bar or compatible track. Existing patterns can be placed more than once. Editing one placement creates an independent copy when the pattern is shared.

Use **Play song** to play from the play marker or **Play loop** to repeat between the loop markers. The play marker is the green line over the tracks with a grip in the ruler. It shows the place that plays, and where the song starts to play while it is stopped. Drag the grip, select a place on the ruler, or use Left and Right on the grip to move it by a beat (with Shift, or Page Up and Page Down, by a bar; Home goes to the start). On a timeline that is zoomed out until the beats are too narrow, the marker moves by bars. A song that plays goes on from the new place. **Play loop** starts from the marker when it is inside the loop, and a marker that is moved out of a playing loop ends the loop and plays the song on from there. **Stop** returns the marker to where the song started to play, and **Stop** again takes it back to the start. The space bar starts the song or the loop, whichever played last, and pauses and resumes it. It stays with a text field, an open menu and a control that the keyboard moved to, so that Tab and Space still press buttons. The ruler above the tracks holds the sections and three pins: **L** and **R** for the loop, and **E** for the end of the song. Drag a pin, or use Left and Right when it has focus. **E** limits playback and MIDI export. Clips beyond it stay editable. Use the flag button to add a section, drag its name to move it, and select the name to edit or remove it.

The curve button of a track is filled and coloured when the track has automation, as on the bass and lead of a Random Acid song. Use the curve button on a track to show its automation and choose a parameter: the filter cutoff, the filter resonance or the velocity scale, and on a TB-303 track also Env mod, Decay and Accent. Arm that track with the round recording button beside it, start playback, then hold and turn the knob in the lane. The knobs of the sound record too: Cutoff, Resonance, Env mod, Decay and Accent of the TB-303 in its instrument module, and Cutoff and Resonance of the channel filter in the mixer on other tracks. Recording switches a channel filter on if it is off. A recording replaces the lane for as long as you hold the knob, and the rest of the lane stays. Release the knob to add the recording to the project as one Undo step. You can arm several tracks independently.

A knob follows its automation and shows a filled dot. Turn an automated knob to take over: the dot becomes a ring and the knob stays where you leave it. A button such as **Back to cutoff automation** or **Back to decay automation** returns to the lane. **Bypass** in the lane does the same for every parameter. Bypassing lasts for the session and keeps the points. The dot is red while the track is armed.

The lane shows the automation as a curve. Tap an empty place to add a point, drag a point to move it and double tap it to remove it. Points snap to sixteenth notes and stay between their neighbours. With the keyboard, move a focused point with the arrow keys and remove it with Delete. Each change is one Undo step. The dashed line shows the value of the knob, which applies before the first point. A bypassed curve is grey and dashed. Recordings keep only the points that their shape needs. Cutoff and resonance use the track's filter mode and base settings. An explicitly bypassed filter keeps the points and resumes using them when enabled again. Velocity scales existing note velocities on playback. Save the project to keep the lanes across sessions. MIDI export uses the underlying notes and excludes browser automation.

## Describe a song

Shown among the starting points of a new project only in local development and to beta testers on the test service. Describe the song and choose **Propose**. The proposal shows the title, tempo, key, length, first chords and sections. The play button beside the title plays the song from the start, and a section plays it from there. It plays with the synth engines and the drum machine of the song. The section that sounds is green. This is the same song that **Create project** opens in the studio. **Another version** asks again and stops the sound when the new proposal arrives. Changing the description hides the proposal, because it no longer matches.

## Assistant

**Assistant** in the transport bar opens and closes a sidebar on the right for asking for changes to the song. Drag its left edge, or focus the edge and use the arrow keys, to set its width. On screens up to 900 px wide it is a drawer over the studio, which Escape, **Close** or a tap beside it closes. This browser remembers whether it is open and how wide it is. A request keeps running while the sidebar is closed.

The assistant works only in local development and for beta testers on the test service, where a test generator stands in for AI. Everywhere else the sidebar says that the assistant is not available in this workspace, and its prompt is disabled.

Under **What can change**, choose the tracks and the chord progression: the track of the note editor is chosen first. Set the loop or choose a section of up to 16 bars, describe the change in the prompt at the bottom and press Enter or **Propose**. The thread then shows the prompt with what could change, and up to three versions below it, and the studio shows and plays the first. **Current** and the version numbers switch between them, also during playback. The play button of a version shows it and loops the bars of the request with all other tracks. The button before **Current** does the same with the bars as they are now. Both move the loop back if the user has moved it, and switching while the loop plays keeps the place. A picture of each changed track marks new, replaced and kept notes, and each version lists its new chords. The sidebar warns about tracks that keep old notes under new chords. **Accept version** adds the version with that number as one Undo step and drops the others. **Reject all** drops every version. **Another version** adds one, up to six. The project cannot be edited while a version is shown, and the next prompt waits until the versions are accepted or rejected. An edit made in the **Current** view drops all versions.

Each prompt keeps its outcome in the thread: proposed, accepted, rejected, dropped, failed or cancelled. **New chat** starts an empty thread. **Earlier chats** lists the chats of this visit with their prompts, what could change and the outcomes, and opens one to read. Chats are kept in the memory of the page only: closing or reloading the page forgets them, and nothing about them is stored in the browser or sent anywhere.

## Visual direction

The app is one flat, light surface with square controls in clear boxes ([#100](https://github.com/aeontune/aeontune/issues/100)). A box has a black edge, a title strip with its tools, and the content below it. All controls share one height: 32 px with a mouse and 44 px on touch. Icon buttons are square, and each has a name for screen readers and a tooltip. Black marks what is on. Other colours carry a meaning: green plays, amber loops, red records, and violet marks the selection and the main action. Each track has a color of its own, which its patterns, notes and mixer channel share. The number and the shade tell its patterns apart. The controls are defined with their colours at the top of `client/style.css`.

One bar at the top holds the pages of the app. The transport bar below it holds playback, the position, tempo and key, **Sync**, the project name, Undo and Redo, the project files and the **Assistant** button. It stays in view while the studio scrolls. On a phone the project name, the project files and the **Assistant** button are a row that scrolls away, so that the transport buttons, the position, Undo and Redo stay, and below 380 px the display shows the position alone. A track is one row: its name, sound, recording, automation and the arrow for the other menus.

An instrument is a module: a faceplate with a title strip in the color of its track, a strip for the instrument and its program, and a panel of small labelled sections with rows of knobs, switches and selects. The classes of the rack start with `rack-` and `program-` and those of the sidebar with `assistant-` in `client/style.css`, and the rack sets its sizes with `--cell`, `--rack-bar`, `--rack-height` and `--side-width`.

The surface has a finish that makes the app read as one piece of gear, and it stays quiet: the boxes are still light, square and black-edged.

- The light falls from the top left everywhere. A raised part, such as a button, a title strip, a section of a panel or the cap of a fader, has a light edge above and to the left and a dark one below and to the right. A well, such as a text field, the program display, the plate of a fader and the bezel of a meter, is the opposite. A pressed or switched-on button goes down. Small labels on light plates are engraved with a light line below the letters.
- Depth is drawn with hard one-pixel edges and hard shadows in CSS: gradients, borders and `box-shadow` without blur. There are no filters and no images, and nothing moves, so nothing needs `prefers-reduced-motion`. The values are the `--raised`, `--pressed`, `--sunk`, `--cast` and `--engraved` variables at the start of the finish section of `client/style.css`.
- A box casts a hard shadow and its corners are cut by one pixel step: the page shows through the cut and the shadow follows the shape. Its title strip has three engraved lines in its empty part, and the empty part of the mixer and the rack is perforated.
- The display of the transport is a dark well with scan lines and a lamp that is green while the song plays. Mute and solo in the mixer have a lamp beside the letter. A knob has a knurled skirt, a cap that catches the light and a shadow on the plate.
- Every instrument has a pixel badge of eight by eight pixels in the title strip of its module: the seven stars of the Plough for Otava, a lightning bolt for Ukko, a sword for Kullervo, a chip with its pins for the C-64, a mill for Sampo, a speech bubble for Vipunen, an acid line for the TB-303, a drum for the TR machines, a metronome for the CR-78, a square wave for Chip and SID, a hexagon for Hex, a five-pin socket for MIDI and level bars for every other sound, among them General MIDI and the GM kit. `client/rack/badge.tsx` draws them as inline SVG with crisp edges and maps them by the ID of the engine, the drum machine or the sound.
- A menu is a button with its current choice and a small triangle, and its list opens over the page in the look of the studio in place of the menu of the system. The list is a group of radio buttons: the arrow keys move through it, typing goes to a choice by its name, Enter, Space or a click chooses, and Escape or a click elsewhere leaves the choice as it was. It opens below its button, or above it where there is more room, and closes when the page scrolls. `client/dropdown.tsx` is the one menu of the studio, and its classes start with `dropdown`.
- A module ends in a model plate: a lamp that is lit while the track sounds, the badge, the name of the instrument, ventilation slots and a rivet at each end. Beside the timeline the plate lies along the bottom of the module.

The decorations are hidden from screen readers and take no pointer events. The plates, the cut corners and the engraved lines are left out on screens up to 700 px wide, and the plates on every touch screen, so a phone keeps its room for the controls. Text contrast, focus rings, control heights and the meaning of the colours are as before.

The content site keeps the Vector look ([#64](https://github.com/aeontune/aeontune/issues/64)) with layered cool grays, lavender and teal. Space Grotesk heads the interface, IBM Plex Sans is used for controls and body copy, and musical positions use tabular figures. Both fonts are self-hosted under the SIL Open Font License.

## Homepage teaser

The front page pairs a generated light product photograph of a DJ controller and laptop with an actual AeonTune screenshot. The screenshot shows the offline Afterglow demo arrangement. It contains no account or private project data and opens at full size from the teaser. The layout preserves both devices on mobile and distinguishes current MIDI tools from planned AI assistance.

## Steps logo

Steps is a five-square mark based on a tracker pattern. Use the lavender-and-teal version for the site and studio headers and small icons. The near-black version suits single-color use, and the near-white reversed version suits dark backgrounds. All versions have transparent backgrounds. The outlined wordmark uses Space Grotesk.

| Asset | Vector colors | Monochrome | Reversed |
| --- | --- | --- | --- |
| Combined logo | [SVG](../client/brand/aeontune.svg) | [SVG](../client/brand/aeontune-monochrome.svg) | [SVG](../client/brand/aeontune-reversed.svg) |
| Mark and favicon | [SVG](../client/brand/steps.svg) | [SVG](../client/brand/steps-monochrome.svg) | [SVG](../client/brand/steps-reversed.svg) |
| Wordmark | — | [SVG](../client/brand/wordmark.svg) | [SVG](../client/brand/wordmark-reversed.svg) |

## Playback and mixer

Drum tracks use General MIDI drum notes on channel 10. Each drum track is one drum machine, chosen on the track: a TR-808, TR-909, CR-78, TR-606, Chip, SID or Hex, or **GM**, a kit with every sound of the General MIDI percussion map. For two machines at once, add two tracks. The drum sequencer has a row of 16 steps for each sound, with kick, snare, clap and hi-hats first and the other used sounds below them. **All sounds** shows the rest of the machine. Click the name of a sound to select and hear it. Notes for sounds that the machine does not have get rows below the others. **Drum volumes** in the module of the track in **Instruments** has a knob for each sound that the track uses, from silence to +6 dB. The level shows in place of the name while the knob turns. A double tap restores 0 dB. Choose **Piano roll**, **Mono sequencer** or **Chords** for a melodic track. Click the piano keys to audition its sound.

The **Mixer** panel shows vertical volume faders in dB, peak meters, pan, mute and solo for each channel, and the master. Channel meters read the signal after the fader and pan, and the master meter reads the output after the limiter. Fader, pan, mute, solo and master changes are part of the project. A fader or pan move becomes one Undo step when you release it. A locked track keeps its level and pan, but can still be muted and soloed.

Drag the Note editor, Instruments, Mixer or Lyrics header to the right edge to dock it beside the timeline, or lower down to dock it below. Drop a panel above or below another to change their order. The dock button in the header does the same without dragging. Panels below the timeline stay below it, whatever the height of the panels beside it. Drag the left edge of a panel beside the timeline to set the width of that side, and the bottom edge of Instruments to set its height. With the keyboard, focus an edge and use the arrow keys, Home and End. Playback continues while panels move, fold and change size. This browser remembers panel positions and sizes. On screens up to 900 px wide, panels stack below the timeline.

Open **Filter** on the mixer channel and enable it, or turn one of its knobs to switch it on. Set the switch to **LPF** (low-pass) to soften high frequencies or **HPF** (high-pass) to remove low frequencies. Turn **Cutoff** and **Resonance**, which show Hz and dB. A double tap opens the filter or removes the resonance. The filter settings travel with the project and support Undo and Redo. When opening a project with existing filter automation, editing the filter controls switches that track from its original voice filter to the mixer channel filter.

Open **Effects** on a mixer channel to insert **Delay**, **Overdrive**, **Reverb** or **Compressor** while editing or listening. Use the arrows to change the processing order. **Wet mix** blends the effect with the incoming sound, and **Bypass** plays the incoming sound alone. **Time** and **Feedback** set the echoes of a delay, and **Drive** the level into an overdrive. **Decay** sets the length of a reverb, **Damping** how much sooner its treble fades, and **Pre-delay** the time before it begins. A compressor turns down what is louder than its **Threshold** by its **Ratio**, within the **Attack** and back within the **Release**, and **Make-up** raises the result. Choose a track in **Sidechain** to turn the channel down whenever that track sounds, such as a pad under the kick. The other track ducks the channel also while it is muted. If you delete it, the compressor is bypassed. Drag a knob up or right to turn it. You hear it at once, its name shows the value while it turns, and each turn is one Undo step. A double tap restores the first value. The chain is saved with the project and supports Undo and Redo.

## Manual editing

Drag the timeline to scroll it with the mouse or swipe it on touch. The track and section labels stay pinned. The strip below the timeline shows the whole song in small. Drag its window to scroll, or an edge of the window to zoom. You can also zoom by pinching with two fingers, or with the mouse wheel while Ctrl is held. With the timeline focused, use the + and − keys. Zooming in makes room for automation points, with lines for beats and sixteenth notes. The zoom lasts until the project is closed. Click a clip to open its pattern. Drag the left grip to move it and the right edge to resize it. Right-click a clip, long-press it on touch, or use Shift+F10 to open **Duplicate pattern** and **Remove clip**. A shortened clip asks for confirmation before removing or shortening notes. Drag the right edge of a section to change its duration. Click a section to change its name, its first bar and its **Role**, such as Verse, Chorus or Drop. A new section takes its role from its name until you choose one.

In the drum sequencer, tap a step to switch it on or off. Swipe across steps to paint them, or start on a filled step to clear them. With **Accent** on, a tap or swipe accents the steps, or removes accents when it starts on an accented one. One swipe is one Undo step. Each upright swipe scrolls the page. The buttons on the row of the selected sound write random steps, copy, paste and clear. Pasting works on another sound, bar or drum track. A pattern longer than a bar has numbered buttons for its bars, and a green mark follows playback. When the steps are too narrow for a finger, a tap on a row selects its sound, and that sound gets two lines of large steps. With a keyboard, move with the arrows, use Space for a step and A for an accent. **Note grid** opens the drums on the grid below, for notes between the steps.

TB-303 tracks and other mono tracks open in a step editor too. Each step is a note, a tie that holds the note before it, or a rest. The blocks sit at the pitch of the notes, ties lengthen them, and a black join shows a slide into the next note. Select a step, then tap a key to set its note. **Auto next** also selects the step after it, so that you can type in a line. The keys cover one octave on a phone and two or three on wider screens. The **Octave** buttons move the note of the step, and the keys follow when they need to. On a rest they move the keys. On a wide screen, the **Accent** and **Slide** rows switch any step directly. **Shift** moves the line of the bar around by one step, and **Pitch** transposes it by a semitone. Every change is one Undo step. With the keyboard, use the left and right arrows to select, up and down for the pitch, with Shift for octaves, A for accent, S for slide, T for a tie and Delete for a rest. **Note grid** opens the same notes on the grid below.

A track that plays Vipunen has a **Words** line above its piano roll. Write the words of the pattern there and press Enter: every onset gets a piece of the words in the order the notes start, a word falls into its syllables, and the notes show what they say. A hyphen splits a word where you want it, `_` leaves a note without words so that it carries on the vowel before it, and `+` keeps words on one note. The last note takes every word that is left and speaks them as a sentence. The line is read from the notes, so it follows when notes are moved, copied or deleted, and Escape leaves it as it was. Locked notes keep their words. `client/lyrics-field.tsx` is the line, and [Vipunen](../client/engines/vipunen/README.md#words-on-notes) describes how a note says its piece.

The **TD-3** button saves the visible bar as a pattern file for a Behringer TD-3. When the TD-3 cannot play the bar as it is, a note next to the button says what changes. See [Behringer hardware](BEHRINGER.md).

A new note sounds for about half of its step, as on the hardware, and a slide holds it up to the next note.

The pattern editor of other tracks shows the full pattern and pitch range in one scrollable grid. Drag the background horizontally or vertically, or swipe on touch. Click an empty cell to add a note. In the piano and drum editors, clicking a note again removes it. In the mono sequencer, successive clicks add a note, mark a slide to the next connected note, then remove it. Right-click a note to toggle accent or press A on a focused note. Drag a note to move it and pull its right edge to resize. In the grid, use the arrows to move the editing cursor and Enter or Space to edit the current cell. Use the piano keys to audition notes.

Undo and redo apply to changes in the open project. Editing one placement of a shared pattern creates an independent copy.

The dice button in the bar of the note editor writes random notes for a piano-roll or chord track on the timeline. It fills the selected clip, or the loop when no clip is selected, so an empty track can get notes. What it writes depends on the role and the sound of the track: a bass line, played chords, held chords for a pad or an arpeggiator, or a melody. The notes follow the key and the chords of those bars and never cross a bar line. Random replaces only generated notes. Notes that you wrote or locked stay, a locked track is left alone, and one Undo takes it back.

## Instruments

The **Instruments** panel is a rack with one module for each track. The title strip of a module has the color and the name of its track, a grip, **M** and **S** for mute and solo, and a button that folds the module to its title. Below it, choose the instrument: a drum machine on a drum track, and a sound on a melodic track. A sound without controls of its own shows only this choice.

- A drum machine has **Drum volumes**: a knob for each sound that the track uses, in two rows when there are more than five.
- **TB-303** has its waveform, Tuning, Cutoff, Resonance, Env mod, Decay and Accent. Every knob but Tuning has an automation lane: it follows the lane and takes over when turned.
- A synth engine shows a section for each group of its controls, in the order of the engine: a knob for a continuous control, a switch for two positions and a select for more. Its program bar shows the program with its category, and on a narrow module the name alone. The arrows step to the previous and next program, and the name opens the list of all programs by category, which is at most 760 px wide and scrolls to the current program. Choosing a program resets the controls. **Edited** marks a patch that differs from its program, and **Reset** returns to the program.
- **General MIDI** is such an engine with the 128 standard programs in their 16 families, from Acoustic Grand Piano to Gunshot, and one section of five knobs: Volume, Vibrato, Bright, Attack and Release. The program of the track goes into the exported MIDI file, so another player picks the same instrument. An engine can keep a control out of its panel, as General MIDI does with the number of its program.
- **GM** in the list of drum machines is a kit with a sound for every key of the General MIDI percussion map, so **All sounds** in the drum sequencer shows 38 rows for it.
- **MIDI** plays external gear in place of a sound of the browser, on a melodic or a drum track. **Output** has the port, the channel from 1 to 16 and **Panic**, which ends every note on that port and channel. **Input** has the port of a keyboard that plays through to the output, and **All channels** to hear it on every channel in place of the channel of the track. The text beside them is the state of the connection: **Connect MIDI devices** asks the browser for access, and the browser asks the user only after that click. A browser without Web MIDI, a refused permission and a device that is not connected are each named there, and the other tracks play as before. The channel is saved with the project and supports Undo. The ports are remembered in this browser for each track, a new MIDI track starts on the output that was chosen last, and a locked track can still change its ports. A drum track on MIDI keeps its drum sequencer with the rows of the TR-808.
- **Sync** in the transport bar is MIDI sync for the whole studio, and it is there in a browser with Web MIDI. Its button shows **INT** while AeonTune keeps its own tempo and **EXT** while it follows a device, in amber until the clock of the device arrives, and the number of outputs that get the clock. Its panel has **Clock source**, with AeonTune and every MIDI input, and **Send clock to**, with a box for every MIDI output. A device that gives the clock starts and stops the song with its own transport, and the tempo in the display is then the tempo of the device. The outputs get clock, start, stop and the place of the song in both cases. The text below names what is followed, where the clock goes and what is not connected, and **Connect MIDI devices** asks the browser for access. The choice is remembered in this browser and is not part of a project. On a phone the button takes a row of its own in the transport bar.

A long name of a control takes two lines. A knob shows its value in place of its name while it turns, and you hear it at once. Releasing it saves the change as one Undo step. For a synth engine, the project stores the program and only the controls that differ from it. A locked track keeps its instrument and controls.

Below the timeline the modules stand in rows of one height and wrap to the next row, so the rack never scrolls sideways and grows downwards with the page. The sections of a module fill the height of its row column by column, so a module with many controls is wide. The edge below the rack sets the height of a row, and a taller row makes such a module narrower. A module that is still wider than the rack takes a row of its own, as tall as it needs, and its sections wrap to the width. Dragging a module by its grip follows the rows. On screens up to 900 px wide the modules stay in one row, which scrolls sideways and does not snap to a module. Beside the timeline the modules stack, their sections fill balanced columns of three controls, and the list of programs takes the place of the panel at its own height. On touch screens the rack is 48 px taller for the same size, since the controls are taller.

Drag a module by its grip to another place, or focus the grip and use the arrow keys, Home and End. The order of the modules is the order of the tracks in the project: the timeline, the mixer and a MIDI export follow it, and Undo restores it. A move keeps the color of every track, plays on without a break, and is allowed for a locked track, since it changes none of its music. This browser remembers which instruments are folded in each project.

The mixer stays in use with the rack open: it is a panel of its own, so both show at once on a large screen, and on a small one the page scrolls from one to the other while the transport bar stays in view. Mute and solo are also on every module.

## Audio tracks

An empty track becomes an audio track when you choose **Audio** at the end of its instrument menu. Such a track plays recordings in place of notes, through its own mixer channel with filter, effects, level, pan, mute and solo. Once it has a clip it stays an audio track, as a track with patterns keeps its kind of instrument.

Its module in **Instruments** has **Input**, **Record** and **Import**:

- **Import** adds an MP3 or a WAV file as a clip on the bar where the song stands. An empty bar of the track on the timeline opens the same file picker for that bar, and a file dropped on the track lands on the bar under it. A file can be up to 64 MB and 10 minutes long. The module says why a file was not taken.
- **Input** lists the audio inputs of the computer. The browser names them once you have allowed the microphone, and the choice lasts until the page is closed.
- **Record** asks the browser for the input and records a new clip while the song plays. A stopped song starts first. The clip begins where the recording began, and the track has a red frame while it runs. Press **Record** again, or stop the song, to end the take. If the browser or the system does not allow the microphone, or the input is gone or in use, the module says so.

A clip shows the name and the waveform of its recording in the color of the track. Drag it by its grip to move it, also to another audio track, and drag its edges to cut its start or its end. A cut hides a part of the recording and never moves the sound on the timeline. Clips snap to beats. With a clip focused, Alt and the Left or Right arrow move it by a beat, the arrows on a focused edge cut by a beat, and Delete removes it. Clips that overlap stand on lines below each other and all play. Selecting a clip shows the clips of the track in the Note editor panel, with their place and length and **Duplicate** and **Remove**. Every change is an Undo step, and a locked track keeps its clips.

The sound of a recording stays in this browser and goes into the .aeon files that you export. A clip whose sound is not here, for example after the browser data was cleared, is hatched and marked **Missing**, and the rest of the song plays. The AI assistant leaves audio tracks alone, and MIDI export leaves them out.

## Lyrics

The **Lyrics** panel has the words of the song as lines with a time. It is folded at first, below the other panels. While the song plays, it marks the line that is heard and keeps it in the middle of the list. Between two lines nothing is marked. With reduced motion, the list jumps to the line in place of scrolling to it. There are three ways to add lines:

- **Line at the play marker** writes one line where the song stands.
- **Tap timing** takes a text that you paste, one line on each row. Choose **Play and tap along** and press Enter where each line starts. E ends a line before a pause, Backspace takes the last tap back and plays from a bar before it, and Space pauses. The same steps have buttons for touch. Choose a line that has a time to time it again from there. **Save** writes the lines to the project as one Undo step, and nothing changes before it. A line without an end of its own lasts to the next one, at most four bars.
- **SRT file** imports and exports subtitles. **Bar 1 in the recording** is the time in seconds where bar 1 starts in the recording that the file belongs to. It is filled in from the first recording on the timeline. The form shows where the first and the last line land before you import. A cue that cannot be used is named by its number, and then nothing is imported.

A row in square brackets, such as `[Chorus]`, is the name of a section and not a line. Tap timing and import can add these as sections on the nearest bar.

Select a line to correct it while the song plays. **Start here** and **End here** use the place that is heard, the arrows move the line by a sixteenth note, and **Move later lines too** takes everything after it along. **Write**, **Split** and **Delete** change its words.

A song with lyrics also has a **Lyrics** lane above the tracks. Drag a line to move it and its edges to change where it starts and ends. Double-click it to write, and use the **+** of an empty bar for a new line. Lines snap to sixteenth notes and never overlap: a line that reaches the next one ends there.

| Key on a line | What it does |
| --- | --- |
| Enter or F2 | Write the words |
| Ctrl or Cmd + Enter while writing | Split the line at the cursor |
| Alt + Left or Right | Move by a sixteenth note, with Shift by a beat |
| S | Split at the play marker, or in the middle |
| Delete | Delete the line |
| Up and Down in the panel | Go to the line before or after |
| Tab in the lane, then Left or Right | Move the start or the end |

The code is in `client/song-lyrics/`. The lyrics are part of the project and are never sent to AI edit.

## Slice sampler

Choose **Sampo** in the instrument menu of a track for a sampler that plays the slices of a loop. **Import** in its module, or a file dropped on the waveform, loads a loop: a REX file (.rx2, .rex, .rcy) with the slices it carries, or a WAV or MP3 file of up to two minutes, which is cut at its hits. An empty track also gets a pattern that plays the loop, and the loop follows the tempo of the song.

- **The waveform** shows the slices. Select one to hear it. The arrow keys, Home and End move between the slices.
- **Cut** chooses where the slices start: as in the file, at the hits, or on every 1/4, 1/8 or 1/16. **Sensitivity** sets how weak a hit may be. A slice that starts at the same place keeps its settings. Once a loop of a REX file is cut anew, Undo or another import brings the slices of the file back.
- **Length** is the number of beats that the loop lasts. A wrong guess for a WAV or MP3 file is corrected here, and the line below the waveform shows the tempo that follows from it.
- **Pitch**, **Level** and **Pan** belong to the selected slice. **Transpose** and **Fine** in the section below move the whole loop, and its timing stays.
- **Tail** fills the holes that open when the song is slower than the loop or the pitch is higher.
- **To track** writes a pattern that plays the loop at the bar of the play marker, in place of what the bar has.

The piano roll of the track has a row for each slice. Move, copy and remove the notes to change the beat. While a pattern plays the loop as it was written, it follows a new cut or length. Once you change a note it is yours and stays. The dice and AI edit leave the track alone.

The sound stays in this browser and goes into the .aeon files that you export, as for audio tracks. A loop whose sound is missing shows its outline and plays nothing until its file is imported again.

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

## Choose a workflow for each track

**+** next to **Track** adds an empty track and opens its settings: the instrument, the name, the editor, the workflow and the color. While a track has no patterns, its instrument menu lists the drum machines and the instruments alike, and the track becomes a drum track or a melodic track with the choice. A track with patterns keeps its kind. **Delete track** at the end of the settings takes the track away with its clips, and Undo brings it back. A locked track, or one with a locked note, has to be unlocked first.

Every track has a workflow. Change it at any time: the arrow on the track opens the editor and workflow menus. On a phone, it also opens the sound menu and the recording and automation buttons. One song can mix both. Switching keeps the music and is an Undo step.

- **Patterns** gives the track one cell for each bar on the arrangement, and numbers its patterns. Editing a pattern changes it everywhere it plays. Random Acid uses this workflow for its tracks.
- **Timeline** arranges clips freely. Editing a clip leaves its copies unchanged.

In the pattern workflow, the timeline is the only place to choose a pattern. Each bar shows its notes, and the number of its pattern. Click a bar to open it in the note editor. On an empty bar, the first note makes a new pattern there. Drag the arrow at the right edge of the selected pattern to repeat it over the next bars, or use **−** and **+** in the note editor. Repeats replace what those bars had, and Undo brings it back.

Every repeat is the same pattern, so an edit changes all of them. **Make unique** gives the selected bar a copy of its own. The dice button writes a drum bar or an acid line in the key of the project, and on a piano-roll track a bass line, chords or a melody on the chords of the bar. The bin clears the bar. An empty bar also lists the patterns of the track, so that you can use one again. Patterns that the song does not play stay in the list under **Unused**, each with a bin that deletes it. The other patterns keep their numbers, and a new pattern takes the lowest free one. The play button loops the pattern alone, also when its track is muted, and you can edit it while you listen.

The step count next to the repeats sets the length of the pattern everywhere it plays: any number of steps up to the bars that the pattern has, or a whole number of bars up to 8. A pattern that grows over its bars takes the bars after each of its placements as far as they are free. Where another pattern follows, the placement keeps its bars and plays the start of the longer pattern. A pattern that is shorter than a bar starts again after its last step and runs on over the bar lines, so a 12-step line moves against 16-step drums. It starts from step 1 again where its run of bars begins. The timeline shows what each bar plays. Notes after the last step are silent, and come back when you make the pattern longer again before you close the studio. A pattern of several bars can have up to all the steps of its bars.

## Turn a knob

Drag a knob up or to the right to raise its value, and down or to the left to lower it. A double tap restores the initial value. With the keyboard, use the arrow keys, Home and End. The project saves the value when you release the knob, as one Undo step. Pan, the channel filter, the instrument modules with their drum volumes and automation lanes use knobs. Volume uses faders.

## Audition bass and arpeggios

In the default arrangement, set the loop to bars 9–12 and press **Play loop**. Change **Sound** in the timeline header on the Bass track to compare **Ukko**, with programs such as Sub Bass and Sub Sine, and **TB-303** with any drum machine. Overlap notes to hear a slide, and turn on Accent or raise velocity to 110 to hear an accent. Use the module of the track in **Instruments** to change the waveform, Tuning, Cutoff, Resonance, Env mod, Decay and Accent while listening. These settings are saved with the project and support Undo.

Try **Otava** on Chords / Pad and choose the program **Bright Arp**, or any other program of the Arp category. Choose a mode, rate, octave range and gate length in the Arp section of its module in **Instruments**. The arpeggiator follows notes in the clip. Use **Write chord to clip** for harmony events. Locked tracks keep their current sound. The selected sound, the instrument settings with the arpeggiator and the mixer adjustments are saved with the project. Saving the project and exporting MIDI preserve the original notes.

The sounds Sub bass, Deep sub, Bright arp and Warm pad of earlier versions are now programs: a project that used them opens with Sub Bass or Sub Sine of Ukko, or with Bright Arp or Warm Pad of Otava.
