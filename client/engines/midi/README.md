# MIDI

MIDI is the instrument that plays external gear through the Web MIDI API. Its voice sends the notes
of a track to a MIDI output as note on and note off and makes no sound in the browser. The input of
the track plays through to the same output. See [ADR 0006](../../../docs/adr/0006-web-midi-instrument.md)
for the decisions.

Engine identity: `id: 'midi'`, `label: 'MIDI'`, `order: 90`. Unlike the other engines it also plays
drum tracks.

## Files

| File                                   | Contents                                                                |
| -------------------------------------- | ----------------------------------------------------------------------- |
| `engine.ts`                            | The `InstrumentEngine` the registry picks up                            |
| `../../midi-io/voice.ts`               | The voice: a queue of notes, sent just ahead of time with timestamps    |
| `../../midi-io/clock.ts`               | Audio clock to `performance.now()`                                      |
| `../../midi-io/hub.ts`                 | Access, ports as they come and go, ports of each track, input thru      |
| `../../midi-io/ports.ts`               | The ports that this browser remembers                                   |
| `../../midi-io/studio.ts`              | The one hub and pump of the page                                        |
| `../../midi-io/track.ts`               | What playback and React need: the channel of a track and two hooks      |
| `../../midi-io/midi-panel.tsx`         | The panel in the instrument rack                                        |
| `../../midi-io/fakes.ts`               | Stand-ins for Web MIDI and the audio clock, for the tests               |
| `../../../shared/midi-instrument.ts`   | The preset ID and the channel of a track, for the browser and for Node  |

## How a note travels

1. Playback queues a note on the audio clock, at most 120 ms ahead, or 1.5 s on a hidden page.
2. The voice keeps it until 100 ms before its start (`SEND_AHEAD`). A pump wakes the voices every
   25 ms. The pump decides when a message is handed over, never when it sounds.
3. The voice maps the start to `performance.now()` with `getOutputTimestamp()` and sends the note on
   with that timestamp. The note off follows the same way when the end comes within reach.
4. The browser and the MIDI interface deliver the message at its time.

A message that is sent cannot be taken back, so a stop or a seek can be heard up to 100 ms late on
the gear. A note whose note on is already sent gets its note off at the same time as the note on.

## No hanging notes

- A note off goes to the port and channel of its note on, whatever the track has chosen since.
- A pitch that sounds is ended before it is struck again, and the messages of a pitch never go out
  of order.
- Stop, a removed track and another sound: every note ends, then All Notes Off on each port and
  channel that the voice has used.
- Seek and a moved loop: every note ends, and the notes of the new place follow.
- Pause: the audio clock stops, so sounding notes end. Waiting notes play after resume.
- Mute, and solo on another track: sounding notes end and coming ones are dropped.
- An edit: notes that have not been sent are replaced. A sent note takes its new length.
- Input: held keys and the sustain pedal are lifted when the ports, the channel or the project
  change, when the keyboard is unplugged and when the page goes away.

## Tested and not tested

The tests use a stand-in for Web MIDI and for the audio clock, and one of them drives the real
`Transport`. In Chromium the module, the permission states and the messages of a playing song were
checked with a stand-in for `navigator.requestMIDIAccess`. No MIDI device was attached, so the real
permission question, real ports, the timing at the gear and hot-plugging of real devices are not
verified.
