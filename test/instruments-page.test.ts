import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { KIT_NAMES, KITS, TRIAL_KITS } from '../client/drum-kit.js';
import { engines } from '../client/engines/registry.js';
import { presets } from '../client/instruments.js';
import { AUDIO_PRESET_ID } from '../shared/project.js';
import { INSTRUMENT_SAMPLES, siteName } from '../tools/instrument-samples.js';

const site = new URL('../site/src/', import.meta.url);
const page = readFileSync(new URL('content/instruments.md', site), 'utf8');
const entries = page
  .split(/^ {6}- id: /m)
  .slice(1)
  .map((entry) => ({
    id: entry.slice(0, entry.indexOf('\n')),
    name: /^ {8}name: (.+)$/m.exec(entry)?.[1],
    programs: Number(/^ {8}programs: (\d+)$/m.exec(entry)?.[1] ?? 0),
    samples: [...entry.matchAll(/^ {10}- file: (.+)\n {12}name: (.+)$/gm)].map(
      ([, file, name]) => ({ file, name }),
    ),
    pictured: /^ {8}alt: /m.test(entry),
  }));

describe('instruments page of the site', () => {
  it('presents every instrument of the studio once, by its name', () => {
    const studio = [
      // A kit on trial is not presented on the site before it is decided about.
      ...KITS.filter((kit) => !TRIAL_KITS.includes(kit)).map((kit) => [kit, KIT_NAMES[kit]]),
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
        expect(existsSync(new URL(`assets/instruments/${siteName(id)}.webp`, site)), id).toBe(true);
    }
  });

  it('has a sample of every instrument with a sound of its own', () => {
    // A recording is what the user brings, and external gear sounds outside the browser.
    const silent: string[] = [AUDIO_PRESET_ID, 'midi'];
    for (const { id, samples } of entries)
      expect(samples.length > 0, id).toBe(!silent.includes(id));
  });

  it('plays the samples that the repository can render', () => {
    const listed = entries.flatMap(({ id, samples }) => samples.map(({ file }) => [id, file]));
    expect(listed.sort()).toEqual(
      INSTRUMENT_SAMPLES.map(({ instrument, file }) => [instrument, file]).sort(),
    );
    expect(readdirSync(new URL('assets/samples/', site)).sort()).toEqual(
      INSTRUMENT_SAMPLES.map(({ file }) => `${file}.mp3`).sort(),
    );
  });

  it('names the samples of an instrument by their programs', () => {
    for (const { id, samples } of entries) {
      const programs = engines.find((engine) => engine.id === id)?.programs;
      if (!programs) continue;
      for (const { file, name } of samples) {
        const program = programs.find((program) => `${siteName(id)}-${program.id}` === file);
        expect(name.split(',')[0], file).toBe(program?.name);
      }
    }
  });
});
