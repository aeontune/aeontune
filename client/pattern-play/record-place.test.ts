import { describe, expect, it } from 'vitest';
import { MidiRecording } from '../midi-io/recording.js';
import type { CapturePlace, MidiPass } from '../midi-io/recording.js';
import type { MidiRecordingMode } from '../../shared/midi-recording.js';
import { inCountIn, recordPlace } from './record-place.js';

const PPQ = 480;
const BAR = 4 * PPQ;
/** A place of the endless transport, which started at 10 s and plays a tick in a millisecond */
const at = (tick: number): CapturePlace => ({
  cycle: 0,
  tick,
  start: 0,
  end: 2 ** 40,
  loop: false,
  boundary: 10,
  period: 2 ** 40 / 1000,
});

describe('the place in a pattern that is recorded', () => {
  it('counts the passes of the pattern from the end of the count-in', () => {
    const target = { offset: BAR, length: 3 * BAR };
    expect(recordPlace(at(100), target)).toMatchObject({ cycle: 0, tick: 0, loop: true });
    expect(recordPlace(at(BAR + 5), target)).toMatchObject({ cycle: 0, tick: 5, end: 3 * BAR });
    const second = recordPlace(at(4 * BAR), target);
    expect(second).toMatchObject({ cycle: 1, tick: 0 });
    expect(second.boundary).toBeCloseTo(10 + (4 * BAR) / 1000, 6);
    expect(second.period).toBeCloseTo((3 * BAR) / 1000, 6);
  });

  it('takes a key just before the first beat and leaves the rest of the count-in out', () => {
    expect(inCountIn(BAR - PPQ, { offset: BAR }, PPQ)).toBe(true);
    expect(inCountIn(BAR - 60, { offset: BAR }, PPQ)).toBe(false);
    expect(inCountIn(0, { offset: 0 }, PPQ)).toBe(false);
  });

  function record(mode: MidiRecordingMode) {
    const passes: MidiPass[] = [];
    const target = { offset: 0, length: BAR };
    const place = (tick: number) => recordPlace(at(tick), target);
    const take = new MidiRecording('lead', place(0), mode, (pass) => passes.push(pass));
    return { passes, place, take };
  }

  it('hands over an empty pass in Replace, which erases, and none in Overdub', () => {
    const { take, place, passes } = record('replace');
    take.advance(place(BAR + 10), 'replace');
    take.finish(place(BAR + 500), 'replace');
    expect(passes.map(({ startTick, endTick, notes }) => [startTick, endTick, notes])).toEqual([
      [0, BAR, []],
      [0, 500, []],
    ]);
    const over = record('overdub');
    over.take.advance(over.place(BAR + 10), 'overdub');
    over.take.finish(over.place(BAR + 500), 'overdub');
    expect(over.passes).toEqual([]);
  });

  it('splits a key and a pedal that are held over the end of the pattern', () => {
    const { take, place, passes } = record('overdub');
    take.receive([0xb0, 64, 127], place(BAR - 200));
    take.receive([0x90, 60, 90], place(BAR - 100));
    take.receive([0x80, 60, 0], place(BAR - 50));
    take.advance(place(BAR + 20), 'overdub');
    take.receive([0xb0, 64, 0], place(BAR + 300));
    take.finish(place(BAR + 900), 'overdub');
    expect(passes.map(({ notes }) => notes)).toEqual([
      [{ pitch: 60, velocity: 90, startTick: BAR - 100, durationTicks: 100 }],
      [{ pitch: 60, velocity: 90, startTick: 0, durationTicks: 300 }],
    ]);
  });
});
