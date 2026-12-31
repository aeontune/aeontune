# Sampo

Sampo is a sampler for loops that are cut into slices, in the way of ReCycle and its players. The
name is the mill of the Kalevala that grinds out whatever is asked of it. Every slice has a key of
its own from C2 (MIDI note 36) upwards, and a pattern of notes plays the loop. So the loop follows
the tempo of the song without time-stretching, its slices can be put in another order, and it can
be transposed without a change of its timing.

A track whose sound is `sampo` keeps its loop in the `sampler` of the track. The loop, its slices
and the settings of each slice belong to the project, the sound stays in the browser, and a program
of Sampo is only a way to play whatever loop is there. [ADR 0011](../../../docs/adr/0011-slice-sampler.md)
has the reasons.

A track can hold more loops in `moreLoops`, each with keys from C2 upwards, and a note names the
loop that it plays. They share the voices and every control below.
[ADR 0026](../../../docs/adr/0026-several-loops-in-one-sampler.md) has the reasons for that.

## Files

| File                            | What it is                                                             |
| ------------------------------- | ---------------------------------------------------------------------- |
| `engine.ts`                     | The `InstrumentEngine`: identity, controls and programs                |
| `params.ts`                     | The controls and the curves from a knob position to a physical value   |
| `programs.ts`                   | 13 programs                                                            |
| `dsp.ts`                        | The signal model: plain arithmetic that runs in the worklet and Node   |
| `worklet.ts`                    | The audio worklet processor around the model                           |
| `node.ts`                       | Loads the worklet, hands it the sound and wraps it as an `EngineVoice` |
| `offline.ts`                    | Renders the model without an audio context, for tests                  |
| `../../sampler/`                | The import of a file and the panel with the waveform                   |
| `../../../shared/sampler.ts`    | The loop in the project: slices, keys, lengths and the pattern         |
| `../../../shared/rex.ts`        | The reader for .rx2, .rex and .rcy files                               |
| `../../../shared/transients.ts` | Finds the hits of a loop without slices of its own                     |

## Signal path

```
note ─► slice of its key ─► tail ─► filter ─► level envelope ─► level and pan of the slice ─► out
```

**Playback** reads the slice at the rate of its pitch: Transpose, Fine and the pitch of the slice
add up. The interpolation is cubic, so a slice at its own pitch and rate is the recording sample
for sample. A slice that is transposed up is not filtered against aliasing.

**Tail** fills the hole that a slice leaves when its note is longer, because the song is slower
than the loop or the slice is transposed up. The last part of the slice runs back and forth and
fades. The turns are at local peaks of the wave, where it stands still, so they do not click. The
slice itself is never changed: the tail begins after its last frame.

**Length** chooses what ends a slice: **Note** cuts it with its note, and **Slice** plays it whole.
**Direction** plays every slice from its end.

**Filter** is a state variable filter as low-pass, band-pass or high-pass, with an envelope that
falls from the start of each slice. **Amp env** is an ADSR for the level. An attack of zero leaves
the first sample of a slice as it is.

Up to 24 slices of all loops sound at once, and a new one beyond that takes the place of the oldest.

## Checks

The tests build their own sound and their own REX files, so the repository has no loop of anyone
else. They cover pitch, timing to the sample, the tail, both lengths, the filter and every program.
The owner has not yet listened to the instrument.
