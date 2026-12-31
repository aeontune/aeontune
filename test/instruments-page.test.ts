import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { KITS, kitId } from '../client/drum-kit.js';
import { engines } from '../client/engines/registry.js';
import { presets } from '../client/instruments.js';
import { AUDIO_PRESET_ID } from '../shared/project.js';

const site = new URL('../site/src/', import.meta.url);
const page = readFileSync(new URL('content/instruments.md', site), 'utf8');
const entries = page
  .split(/^ {6}- id: /m)
  .slice(1)
  .map((entry) => ({
    id: entry.slice(0, entry.indexOf('\n')),
    name: /^ {8}name: (.+)$/m.exec(entry)?.[1],
    programs: Number(/^ {8}programs: (\d+)$/m.exec(entry)?.[1] ?? 0),
    pictured: /^ {8}alt: /m.test(entry),
  }));

describe('instruments page of the site', () => {
  it('presents every instrument of the studio once, by its name', () => {
    const studio = [
      ...KITS.map((kit) => [kitId(kit), kit]),
      ...engines.map(({ id, label }) => [id, label]),
      ...Object.entries(presets).map(([id, { label }]) => [id, label]),
      [AUDIO_PRESET_ID, 'Audio'],
    ];
    expect(entries.map(({ id, name }) => [id, name]).sort()).toEqual(studio.sort());
  });

  it('counts the programs as the studio does', () => {
    for (const { id, programs } of entries) {
      const count = engines.find((engine) => engine.id === id)?.programs.length ?? 0;
      // A single program is no choice, so the page does not count it.
      expect(programs, id).toBe(count > 1 ? count : 0);
    }
  });

  it('has a picture of every instrument with a panel', () => {
    for (const { id, pictured } of entries) {
      expect(pictured, id).toBe(id !== 'pluck');
      if (pictured)
        expect(existsSync(new URL(`assets/instruments/${id}.webp`, site)), id).toBe(true);
    }
  });
});
