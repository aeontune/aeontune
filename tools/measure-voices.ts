import { engineCatalog, catalogValues } from './engine-catalog.js';
import { detuneCents, vibratoCents } from '../client/engines/vipunen/params.js';
import { arguments_, fail } from './cli.js';
import { measureVoice } from './voice-measure.js';
import type { SungRender } from './voice-measure.js';

/*
 * How clean the programs of Vipunen sing, in figures:
 *
 *   npm run voices -- [<program> ...] [--set response=0.4,noise=0]
 *
 * Without names it measures every program. `voice-measure.ts` says what each figure is.
 */

const { paths, options } = arguments_(['--set']);
const vipunen = (await engineCatalog()).find(({ id }) => id === 'vipunen')!;
const turned = Object.fromEntries(
  (options.get('--set')?.split(',') ?? []).map((part) => {
    const [id, value] = part.split('=');
    if (!vipunen.params.some((param) => param.id === id) || !Number.isFinite(Number(value))) {
      fail(`Not a control and a number: ${part}`);
    }
    return [id, Number(value)];
  }),
);
const programs = paths.length
  ? paths.map((id) => vipunen.programs.find((program) => program.id === id) ?? fail(`No ${id}`))
  : vipunen.programs;

const HEADS = [
  'dips',
  'deepest',
  'gap',
  'stop',
  'grain',
  'ch.grain',
  'conson.',
  'hiss',
  'chord',
  'bright',
];
console.log(['program'.padEnd(18), ...HEADS.map((head) => head.padStart(10))].join(' '));
for (const { id } of programs) {
  const values = catalogValues(vipunen, id, turned);
  const render =
    (set: typeof values): SungRender =>
    (notes, seconds) =>
      vipunen.render!(set, notes, seconds, 120);
  // The same words with nothing that blurs them: noise through the fastest bands
  const clear = { ...values, noise: 1, triangle: 0, pink: 0, speech: 0, bands: 3, response: 0 };
  const figures = measureVoice(
    render(values),
    render({ ...clear, attack: 0, release: 0, compress: 0, lowcut: 0, spread: 0 }),
    { cents: detuneCents(values.detune) + vibratoCents(values.vibrato), octave: values.octave },
  );
  const row = [
    String(figures.dips),
    figures.deepest.toFixed(1),
    figures.gap.toFixed(1),
    figures.stop.toFixed(1),
    figures.grain.toFixed(1),
    figures.chordGrain.toFixed(1),
    `${Math.round(figures.consonants * 100)}%`,
    figures.hiss.toFixed(1),
    figures.chord.toFixed(1),
    figures.bright.toFixed(1),
  ];
  console.log([id.padEnd(18), ...row.map((cell) => cell.padStart(10))].join(' '));
}
