import { describe, expect, it } from 'vitest';
import { REPLACED_SOUNDS } from '../shared/replaced-sounds.js';
import { engineProgram } from './engines/engine.js';
import { engineOf } from './engines/registry.js';
import { presets } from './instruments.js';

describe('sounds of the first sound set', () => {
  it('have an engine program each, and are no longer oscillator sounds', () => {
    expect(Object.keys(REPLACED_SOUNDS)).toEqual(['sub', 'deep', 'arp', 'pad']);
    for (const [old, { presetId, patch }] of Object.entries(REPLACED_SOUNDS)) {
      const engine = engineOf(presetId);
      expect(engine, old).toBeDefined();
      expect(engine!.programs.map(({ id }) => id)).toContain(patch.program);
      expect(engineProgram(engine!, patch)?.id).toBe(patch.program);
      expect(Object.keys(presets)).not.toContain(old);
    }
  });

  it('keep what made them: Bright arp arpeggiates and the others do not', () => {
    const arpeggio = (old: string) => {
      const { presetId, patch } = REPLACED_SOUNDS[old];
      const engine = engineOf(presetId)!;
      const values = { ...engineProgram(engine, patch)!.values };
      const all = Object.fromEntries(engine.params.map(({ id, initial }) => [id, initial]));
      return engine.arpeggio?.({ ...all, ...values });
    };
    expect(arpeggio('arp')).toEqual({ direction: 'up', division: 16, octaves: 1, gate: 65 });
    for (const old of ['sub', 'deep', 'pad']) expect(arpeggio(old), old).toBeUndefined();
  });
});
