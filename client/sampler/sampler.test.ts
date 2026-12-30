import { describe, expect, it } from 'vitest';
import { sliceRows } from '../note-editors.js';
import { loopFileProblem } from './loop-file.js';
import { outlinePath } from './sampler-panel.js';

describe('the sampler in the studio', () => {
  it('names a row for each slice and keeps rows for notes without one', () => {
    expect([...sliceRows(3, [{ pitch: 37 }, { pitch: 60 }])]).toEqual([
      [60, 'C4'],
      [38, 'Slice 3'],
      [37, 'Slice 2'],
      [36, 'Slice 1'],
    ]);
  });

  it('draws the outline of the sound around the middle', () => {
    expect(outlinePath([1, 0])).toBe('M0.5 0.000L1.5 0.990L1.5 1.010L0.5 2.000Z');
  });

  it('takes loop files by their name, because browsers know no type for them', () => {
    const file = (name: string, size = 1000, type = '') => loopFileProblem({ name, size, type });
    for (const name of ['beat.rx2', 'BEAT.REX', 'beat.rcy']) expect(file(name)).toBeUndefined();
    expect(file('beat.wav', 1000, 'audio/wav')).toBeUndefined();
    expect(file('beat.rx2', 0)).toContain('empty');
    expect(file('beat.rx2', 2 ** 27)).toContain('64 MB');
    expect(file('beat.mid', 1000, 'audio/midi')).toContain('REX');
  });
});
