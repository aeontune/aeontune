import { describe, expect, it } from 'vitest';
import { MidiRecording } from './recording.js';
import type { MidiPass, CapturePlace } from './recording.js';

const at = (cycle: number, tick: number): CapturePlace => ({
  cycle,
  tick,
  start: 100,
  end: 200,
  loop: true,
  boundary: cycle,
  period: 1,
});

describe('MIDI capture on the active track', () => {
  it('uses the same tick for the handoff and ignores late releases on the new track', () => {
    const passes: MidiPass[] = [];
    const commit = (pass: MidiPass) => passes.push(pass);
    const bass = new MidiRecording('bass', at(0, 110), 'overdub', commit);
    bass.receive([0x90, 60, 98], at(0, 115));
    bass.receive([0xb0, 64, 127], at(0, 116));
    bass.receive([0x80, 60, 0], at(0, 122));
    const handoff = at(0, 150);
    bass.finish(handoff, 'overdub');
    const keys = new MidiRecording('keys', handoff, 'overdub', commit);
    keys.receive([0x80, 60, 0], at(0, 151));
    keys.receive([0xb0, 64, 0], at(0, 152));
    keys.receive([0x90, 64, 80], at(0, 155));
    keys.finish(at(0, 175), 'overdub');

    expect(passes).toEqual([
      {
        trackId: 'bass',
        mode: 'overdub',
        startTick: 110,
        endTick: 150,
        notes: [{ pitch: 60, velocity: 98, startTick: 115, durationTicks: 35 }],
      },
      {
        trackId: 'keys',
        mode: 'overdub',
        startTick: 150,
        endTick: 175,
        notes: [{ pitch: 64, velocity: 80, startTick: 155, durationTicks: 20 }],
      },
    ]);
  });

  it('continues a held note across the wrap and changes recording mode on the new pass', () => {
    const passes: MidiPass[] = [];
    const keys = new MidiRecording('keys', at(0, 160), 'overdub', (pass) => passes.push(pass));
    keys.receive([0x90, 60, 100], at(0, 190));
    keys.advance(at(1, 100), 'replace');
    keys.receive([0x90, 60, 0], at(1, 110));
    keys.finish(at(1, 140), 'overdub');
    expect(
      passes.map(({ startTick, endTick, notes, mode }) => ({
        startTick,
        endTick,
        notes,
        mode,
      })),
    ).toEqual([
      {
        startTick: 160,
        endTick: 200,
        notes: [{ pitch: 60, velocity: 100, startTick: 190, durationTicks: 10 }],
        mode: 'overdub',
      },
      {
        startTick: 100,
        endTick: 140,
        notes: [{ pitch: 60, velocity: 100, startTick: 100, durationTicks: 10 }],
        mode: 'replace',
      },
    ]);
  });

  it('writes rests in replace mode and skips an empty pass at the exact wrap', () => {
    const passes: MidiPass[] = [];
    const keys = new MidiRecording('keys', at(0, 140), 'replace', (pass) => passes.push(pass));
    keys.finish(at(1, 100), 'replace');
    expect(passes).toEqual([
      { trackId: 'keys', mode: 'replace', startTick: 140, endTick: 200, notes: [] },
    ]);
  });
});
