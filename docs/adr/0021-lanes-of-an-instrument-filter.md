# ADR 0021: The filter lanes of a track turn the filter of its instrument

Status: proposed, 2026-12-31 ([#179](https://github.com/aeontune/aeontune/issues/179)).

Names have changed since: TB-303 is Hiisi ([ADR 0034](0034-names-apart-from-ids.md)).

Context: a bass line often moves by the filter of the instrument over many bars. The controls of a synth engine have no automation lanes ([ADR 0008](0008-instrument-engines.md)): `cutoff` and `resonance` move the filter of the channel, which sits behind the drive of the instrument and does not know its envelope. The way around it has been a track for each sound. The TB-303 is the exception. Its lanes `cutoff`, `resonance`, `envMod`, `decay` and `accent` turn the knobs of the instrument. Turso, the rhythm bass, needs the same, and other engines may want it later.

Decision:

- **An engine can take over the filter lanes.** It lists them in `lanes` of the [contract](../../client/engines/engine.ts), from the five names that exist. A lane turns the control of the engine with the same ID, from 0 to 1. Its voice gives an audio parameter for each lane through `lane(name)`, and the transport writes the points there on the audio clock, as for the TB-303.
- **Turso is the first**, with all five.
- **The lane replaces the knob** from its first point on. A lane without points leaves the knob of the panel in charge, and so does a bypassed or a taken-over one. The knobs in the module follow the lanes, take over when turned and record when the track is armed.
- **The channel filter keeps its own settings** on such a track and has no lanes there, as on a TB-303 track.
- **`cutoff` has one scale everywhere**, 80 Hz to 20 kHz as in the channel filter, so a lane keeps its meaning when the sound of a track changes from one kind to the other.
- **`shared/project.ts` holds the same list by sound ID**, because the server and the tools have to know which lanes a track plays without loading an engine. A test keeps the two in step.
- **The schema version stays 2, and there is no migration.** No field and no lane name is new. What changes is which lanes a track with the sound `turso` plays, and no saved project has that sound yet.

Alternatives that were not taken:

- A lane for every control of every engine, named by the engine and the control. It is the general answer and a much larger one: names in the project that depend on the patch, a rule for a lane whose control is gone after a change of sound, switches in lanes, and a list of up to 69 controls in the timeline. It can come later beside these five names.
- New lane names for the instrument filter, such as `engineCutoff`. A track would have two cutoffs in its list, the TB-303 a third way of its own, and an older version of the app would drop the lanes without a word.
- Letting the lanes turn both filters, or a switch on the track. Two filters that close together are seldom what is meant, and a switch is a new field of the project.
- Writing the filter movement into notes, as a value of each note. It cannot move during a note.

Consequences:

- An engine that saved songs already use cannot simply list `lanes`: its `cutoff` lanes move the channel filter there, and those songs would sound different. It would need a choice on the track, which is a new field with a default of the old behavior, or a migration that is written for it.
- A track that changes from another engine to Turso keeps its lanes, and they then move the filter of the instrument. The way back works alike. `envMod`, `decay` and `accent` stay in the project without playing on a sound that has no use for them.
- Only the filter and the accent of the instrument move. Levels, drive and wobble still need a track for each sound, or the volume lane.
- A version of the app from before this change does not know the sound `turso` at all, so the lanes raise no question of their own there.
- The parameters are read once for each block of 128 samples and smoothed in the instrument, so a step in a lane is a movement of some milliseconds.
