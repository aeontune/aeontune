# ADR 0030: An organ with a percussion apart from its drawbars

Status: proposed, 2027-01-01 ([#218](https://github.com/aeontune/aeontune/issues/218), part of [#137](https://github.com/aeontune/aeontune/issues/137)).

Context: AeonTune had no organ. The General MIDI program for a percussive organ has no controls for its tone, and Otava and Kullervo have one organ program each. Organ basses, stabs and chords are a large part of house and techno. In such a bass the lowest partials hold an even level while a few higher ones strike at the start and fall, so it took two or three tracks of a bass synth to come near it.

Decision:

- **Louhi is one engine with three uses**: a bass of one note at a time, an organ for chords, and a techno arpeggio. They share one sound model and differ in their programs and a few switches.
- **Everything is computed**, without samples. It models no particular organ, and its name, programs and panel are its own.
- **The percussion is a layer of its own.** It strikes the tone of the 8′, 5⅓′, 4′ or 2⅔′. Strike goes from that tone alone to its overtones alone, which fall faster the higher they are. Old organs strike the 4′ or the 2⅔′. The other two are there because the strike of an organ bass can be the overtones of its 5⅓′.
- **The held tone can die away**, by Fade and Hold. An organ has no such envelope, and a stab needs one.
- **Poly shares its tones and Mono does not.** In Poly all keys take their sines from one set of tempered tones that run on, as on a tone wheel, so a tone that two keys have in common adds up and never cancels. In Mono each note starts exact harmonics at the same phase, so every note of a bass line has the same weight, and connected notes slide without a new percussion.
- **The lows stay mono.** The rotary speaker and the chorus turn what lies above 250 Hz.
- **The level of 16′ and 8′ does not follow the velocity in Mono**, so that the floor of a bass stays even.
- **One filter for the whole instrument**, as on a stab machine. Every key that is struck opens it anew.
- **The host plays the arpeggiator**, as on Otava, Ukko and Kullervo, so it is in the MIDI export.
- **Lanes by [ADR 0025](0025-lanes-for-controls-of-an-instrument.md)**: `bar16`, `bar513`, `bar8`, `percussion`, `percussionDecay`, `strike`, `cutoff` and `speed`, as `louhi.bar16` and so on. The bare `cutoff` stays the filter of the channel. The list is in the folder of the engine, and the shared code did not change.
- **A control of an engine can be a drawbar.** `drawbar` in the contract draws it as a bar that is pulled down for more. It is the knob with another look and another direction of the drag: the keyboard, the double tap, the lane and the value that shows while it moves are the same code. A section of drawbars stands in one row. Other engines do not set it and look as before.

Alternatives that were not taken:

- Organ programs for Otava or Kullervo. Their two oscillators cannot hold nine levels, and the percussion needs a decay of its own.
- Samples. They would need a license and a download, and the percussion could not be set apart from the tone.
- Free phases in Mono as well. The level of a bass note would depend on when it is played.
- A filter for each key. It costs more, and a stab opens all its keys at once.

Consequences:

- Songs without Louhi render as before, because no shared sound code changed.
- The IDs of the controls and the order of the options are part of the contract with saved projects. New options go to the end.
- With 16 held notes the programs cost about as much as the slowest General MIDI program, and one of them a quarter more. With every drawbar out, a percussion that does not end, drive and the rotary speaker the cost is nearly twice that, which is more than the plan allowed for. Chords of four to six notes are far below it.
- An organ has a second manual and pedals. One track is one manual, so they take a track each.
