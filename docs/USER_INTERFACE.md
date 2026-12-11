# User interface

## Current hosted workspace

After signing in, use **Home** for the workspace landing page and **Account** for your email, role and sign-out. Administrators also have **Administration** for account search, grants and sign-in controls. The prototype composer remains available in local development.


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
