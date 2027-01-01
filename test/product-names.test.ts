import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { KIT_NAMES, KITS } from '../client/drum-kit.js';
import { engines } from '../client/engines/registry.js';
import { presets } from '../client/instruments.js';
import { EXAMPLE_SONGS } from '../tools/example-songs.js';

/*
 * Names of our own for what is ours (docs/adr/0034-names-apart-from-ids.md). A label of an
 * instrument, a kit, a program or a control is no product name of another maker. Labels can
 * change, and the IDs below cannot, because songs save them.
 */
const PRODUCTS = [
  // Roland
  /\b(tb|tr|cr|sh|jp|jx|mc|td)[- ]?\d{1,4}\b/i,
  /(?<![/\d])\b(303|606|707|727|808|909)\b/,
  /\b(roland|juno|jupiter|boss)\b/i,
  // Commodore. A note value such as 1/64 is none of theirs.
  /\b(commodore|c[- ]?64|sid|6581|8580)\b/i,
  /(?<![/\d])\b64\b/,
  // Makers of synthesizers, organs, samplers and software, and what they make
  /\b(mini)?moog\b/i,
  /\b(korg|ms[- ]?20|volca|wavestation|yamaha|dx[- ]?7|casio|kawai|ensoniq)\b/i,
  /\b(nord|north lead|clavia|waldorf|novation|access|virus|elektron|arturia)\b/i,
  /\b(prophet|sequential|oberheim|ob-?x|solina|mellotron|fairlight|synclavier|buchla)\b/i,
  /\b(hammond|leslie|farfisa|rhodes|wurlitzer|clavinet|hohner)\b/i,
  /\b(akai|mpc|e-?mu|linn(drum)?|simmons|behringer|synthtribe|rd-?\d)\b/i,
  /\b(auto-?tune|antares|melodyne|sylenth|serum|recycle|rex2?|ableton|cubase)\b/i,
];
const productIn = (label: string) => PRODUCTS.find((product) => product.test(label));

describe('names of our own', () => {
  it('gives no instrument, kit, program or control the product name of another maker', () => {
    const labels = [
      ...Object.values(KIT_NAMES),
      ...Object.values(presets).map(({ label }) => label),
      ...engines.flatMap(({ label, programs, params }) => [
        label,
        ...programs.flatMap(({ name, category }) => [name, category]),
        ...params.flatMap(({ group, label, options }) => [group, label, ...(options ?? [])]),
      ]),
    ];
    expect(labels.length).toBeGreaterThan(500);
    expect(labels.filter(productIn)).toEqual([]);
  });

  it('gives none to a track of an example song', () => {
    const names = EXAMPLE_SONGS.flatMap(({ build }) => build().tracks.map(({ name }) => name));
    expect(names.filter(productIn)).toEqual([]);
  });

  it('gives none to an instrument, a sample or a picture on the site', () => {
    const page = readFileSync(
      new URL('../site/src/content/instruments.md', import.meta.url),
      'utf8',
    );
    const labels = [...page.matchAll(/^ *(?:- )?(?:name|slug|file|alt|tags): (.+)$/gm)];
    expect(labels.length).toBeGreaterThan(80);
    // The file of a sample ends with the ID of its program.
    const own = labels.map(([, label]) => label).filter((label) => label !== 'otava-north-lead');
    expect(own.filter(productIn)).toEqual([]);
  });

  it('finds the names that were in use', () => {
    const before = ['TB-303', 'TR-808', 'TR-909', 'TR-606', 'CR-78', 'C-64', 'SID', 'Autotune'];
    for (const label of [...before, 'North Lead', 'Clavi 64', 'Acid 64', 'Clavinet', '6581'])
      expect(productIn(label), label).toBeDefined();
    for (const label of ['Under 1/64', 'Arp', 'Ensemble 74', 'Sideways', 'Northern Lead'])
      expect(productIn(label), label).toBeUndefined();
  });

  it('keeps the IDs that songs save', () => {
    expect(KITS).toEqual(expect.arrayContaining(['tr-808', 'tr-909', 'tr-606', 'cr-78', 'sid']));
    expect(Object.keys(presets)).toContain('acid');
    const program = (engine: string, name: string) =>
      engines.find(({ id }) => id === engine)?.programs.find((program) => program.name === name)
        ?.id;
    expect(program('otava', 'Northern Lead')).toBe('north-lead');
    expect(program('c64', 'Acid Bass')).toBe('acid-64');
    expect(program('c64', 'Wobble Bass')).toBe('wobble-64');
    expect(program('c64', 'Clav')).toBe('clavi-64');
    expect(program('general-midi', 'Clavi')).toBe('gm-008-clavinet');
    const ilmatar = engines.find(({ id }) => id === 'ilmatar');
    expect(ilmatar?.params.find(({ label }) => label === 'Hard tune')?.id).toBe('tune');
  });
});
