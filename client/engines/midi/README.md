# MIDI

MIDI is the instrument that plays external gear through the Web MIDI API. Its voice sends the notes
of a track to a MIDI output as note on and note off and makes no sound in the browser. The input of
the track plays through to the same output. See [ADR 0006](../../../docs/adr/0006-web-midi-instrument.md)
for the decisions. The same connection carries MIDI sync, which is not part of the instrument: the
studio follows the clock of an input or sends its own clock to chosen outputs, as
[ADR 0010](../../../docs/adr/0010-midi-sync.md) decides.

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
| `../../midi-io/sync-settings.ts`       | The sync source and the clock outputs that this browser remembers       |
| `../../midi-io/sync-out.ts`            | Clock, Start, Continue, Stop and song position to the chosen outputs    |
| `../../midi-io/sync-in.ts`             | The clock of an input, and what keeps a transport on it                 |
| `../../midi-io/sync-menu.tsx`          | The sync control of the transport bar                                   |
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

## MIDI sync

**Sync** in the transport bar chooses the clock source, AeonTune or one input, and the outputs that
get the clock. Both are remembered in this browser under `aeontune.midi-sync.v1`.

Sending: `ClockOut` hears from the transport where the song is on the audio clock, at a start, a
jump and a change of tempo. It hands over the pulses of the next 100 ms with the same timestamps as
notes get, 24 to a quarter note on the grid of the song. An output starts on a sixteenth note: Start
at the beginning of the song, the song position and Continue elsewhere. A seek, a pause and a stop
send Stop at once. A loop runs on without a new position.

Delay: the clock of each output has a delay from -100 to 100 ms in the sync menu, and the notes of
each port and channel have one in the module of the track. Neither moves the other. Gear that plays
earlier gets its messages as much earlier, and the first sound after a start or a jump waits for it.
Keys that play through are not delayed.

Following: `ClockIn` measures the tempo over the last 48 pulses of the input and counts the place of
the device from Start, Continue, Stop and the song position. `ClockFollower` looks at it ten times a
second and sets the tempo of the transport, a little faster or slower while the song is behind or
ahead, or makes it jump where it is more than 50 ms off. It never queues a note. Start of the
device plays the song, and Stop stops it.

Audio clips and the tempo-synced parts of the synth engines keep the tempo of the project.

## Tested and not tested

The tests use a stand-in for Web MIDI and for the audio clock, and one of them drives the real
`Transport`. In Chromium the module, the permission states and the messages of a playing song were
checked with a stand-in for `navigator.requestMIDIAccess`. No MIDI device was attached, so the real
permission question, real ports, the timing at the gear and hot-plugging of real devices are not
verified.

MIDI sync was tested the same way: with the real `Transport` on a clock that the tests move, and in
Chromium with a stand-in for a device that sent Start, a clock at 130 BPM and Stop. There the song
started, showed 130.0 BPM, sent its own clock within a third of a millisecond of the incoming one
and stopped. No device was attached, so how real gear follows the clock, the jitter of a real
input and a start right after a reload are not verified.
