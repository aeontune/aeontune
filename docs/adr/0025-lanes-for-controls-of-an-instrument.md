# ADR 0025: A lane can turn any control that an instrument offers, by the name of both

Status: proposed, 2026-12-31 ([#189](https://github.com/aeontune/aeontune/issues/189)). It adds to [ADR 0021](0021-lanes-of-an-instrument-filter.md) and leaves what that one decided as it is.

Names have changed since: TB-303 is Hiisi ([ADR 0034](0034-names-apart-from-ids.md)).

Context: five controls of an instrument can move during a song, and only on the TB-303 and Turso. A wobble bass lives from a rate and a depth that change between notes, a voice from its size, breath and brightness, and a guitar from its tone. Without lanes each of these takes a track for every sound. ADR 0021 named the general answer, a lane for a control of an engine, and the questions that it left open: names that depend on the patch, a lane whose control is gone after a change of sound, switches in lanes, and a long list in the timeline.

Decision:

- **A lane is named by the engine and its control**, `turso.wobble`, among the other lanes in `automation` of the track. The two IDs are those of `presetId` and of `patch.values`. The name does not depend on the program, because every program of an engine has the same controls.
- **Its values are those of the control**, as in `patch.values`, and not positions from 0 to 1. A size of -3 semitones is -3 in both places, and the 1/16 of the wobble is 4. The engine limits a value to the range of the control, as it does for a patch. The studio draws and turns the lane as a position of the knob.
- **The engine says which of its controls have lanes**, in `automated` of the [contract](../../client/engines/engine.ts). A control can be there when the voice itself reads it, and when a step of a knob makes no click. What the host reads to prepare the notes, such as an arpeggio, cannot. The list is in the folder of the engine and nowhere else, so an engine still changes no shared file.
- **The shared code checks the form of a name and not whether the control exists.** The server and the tools have no engines. A lane whose control this version does not know stays in the project and is silent. `npm run aeon` reports it.
- **A change of sound puts the lanes of the old sound to sleep.** They stay in the project, play nothing, are not offered, and play again when the sound comes back. A change of program keeps them playing, as with every lane. No other engine takes them over, even where it has a control of the same name, because the ranges differ.
- **The lane replaces the control from its first point on**, as every lane does. Before that point, without points and while the lane is bypassed, the value of the panel counts.
- **A knob moves in a straight line and a switch in steps.** A switch keeps the value of a point until the next one. The curve draws steps, its points snap to the positions of the switch, and a switch that is turned while the track records writes a point on the sixteenth note.
- **A lane runs one block of the audio thread, 128 samples, ahead of the notes.** A block has one value, so a change on the tick of a note would otherwise come after the start of the note. Now a note starts with what the lane says at its tick.
- **An audio parameter carries each lane**, and stands at a value outside every range while no lane moves the control. The voice then keeps the exact number of the panel. So a song without these lanes renders to the same samples as before.
- **The list of lanes in the timeline has two groups**: the lanes of the channel and those of the instrument. A lane of a control has the name of its section and its own, such as Wobble depth. Lanes with points have a mark. The shorter way is the panel: arm the track and turn the control, and the lane opens.
- **The schema version stays 2, and there is no migration.** The names are new and the field is not.

The first lanes are these:

| Engine | Controls |
| --- | --- |
| Turso | `sub`, `wobble`, `wobbleRate` |
| Ilmatar | `size`, `tension`, `breath`, `bright` |
| Vipunen | `formant`, `noise`, `pink`, `triangle`, `deess`, `smooth`, `bright` |
| Ilmarinen | `tone` |
| Ukko | `subLevel`, `cutoff`, `reso`, `l1Sync`, `l1Rate`, `l1Motion`, `l1Cut` |

Alternatives that were not taken:

- Positions from 0 to 1, as in the other lanes. A switch that gets another position later would change what every saved point means, and a script would have to convert each value that it reads from the panel.
- The ID of the control alone, `wobble`. `level` and `size` mean different things in different engines, and `cutoff` is taken by the filter of the channel.
- A list of the lanes by sound in `shared/`, as `OWN_LANES` has it for the five names of ADR 0021. Two lists would have to agree, and nothing without engines needs it.
- Every control of every engine. Some engines have more than 30, some controls take effect only at the next note, and others would click. One entry in a list adds a control when a song needs it.
- To delete the lanes when the sound changes. Trying another instrument would cost the automation, and the lanes of the TB-303 already stay.
- A field of its own for these lanes, beside `automation`. Undo, recording, bypass and Clear would each have two places to look.

Consequences:

- The numbers of a switch are part of the contract with saved projects, for a lane as for a patch: new positions go to the end of its options, and the ID of a control stays.
- An engine that saved songs already use can get a lane for its own filter without changing them. `ukko.cutoff` stands beside `cutoff`, which stays the filter of the channel. That is what ADR 0021 left open. The studio calls the first Ukko cutoff and the second Filter cutoff.
- The TB-303 is no engine, and its `cutoff` is the knob of the instrument, so the filter of the channel has no lane on that track. The owner name `channel` is free for that, as in `channel.cutoff`. It is not built.
- A version of the app from before this change drops these lanes when it opens a project, as it does with every lane that it does not know. A later version keeps lanes that it does not know, if their names have this form.
- A track has up to 64 of these lanes with up to 4,096 points each.
- A lane that moves is read once in a block, every 2.7 ms at 48 kHz, and the voice smooths it. A switch changes at once, so only a control whose jump makes no click can be a switch with a lane. The rate of the wobble is one: its phase goes on.
