import type { EngineParam, EngineProgram } from '../client/engines/engine.js';
import { C64_PARAMS } from '../client/engines/c64/params.js';
import { C64_PROGRAMS } from '../client/engines/c64/programs.js';
import { WAVE_TABLES } from '../client/engines/c64/tables.js';
import { HIISI_PARAMS, HIISI_PROGRAMS } from '../client/engines/hiisi/params.js';
import { ILMARINEN_PARAMS } from '../client/engines/ilmarinen/params.js';
import { ILMARINEN_PROGRAMS } from '../client/engines/ilmarinen/programs.js';
import { voices } from '../client/drum-sounds.js';
import { KULLERVO_PARAMS } from '../client/engines/kullervo/params.js';
import { KULLERVO_PROGRAMS } from '../client/engines/kullervo/programs.js';
import { LOUHI_PARAMS } from '../client/engines/louhi/params.js';
import { LOUHI_PROGRAMS } from '../client/engines/louhi/programs.js';
import { RECORDINGS } from '../client/drum-synth/recorded.js';
import { TB303_MAX_CUTOFF, TB303_MIN_CUTOFF } from '../shared/tb303-settings.js';
import { portable } from '../client/engines/portable.js';
import { MOTIONS } from '../client/engines/ukko/motion.js';
import { OTAVA_PARAMS } from '../client/engines/otava/params.js';
import { OTAVA_PROGRAMS } from '../client/engines/otava/programs.js';
import { RAMP_BEATS, SYNC_BEATS, UKKO_PARAMS } from '../client/engines/ukko/params.js';
import { UKKO_PROGRAMS } from '../client/engines/ukko/programs.js';

/*
 * The controls, programs and number tables of an instrument as Rust. They are written once, in
 * TypeScript, where the panel reads them, and the signal model in `native/` gets them from here.
 */

const float = (value: number) => {
  if (!Number.isFinite(value)) throw new RangeError('A number of an instrument must be finite');
  const text = String(portable(value));
  return /[.e]/.test(text) ? text : `${text}.0`;
};
// Labels have no characters that Rust and JSON write in different ways.
const text = (value: string) => JSON.stringify(value);
const list = (items: readonly string[]) => `&[${items.join(', ')}]`;
const constant = (id: string) => id.replace(/[A-Z]/g, (letter) => `_${letter}`).toUpperCase();

function instrument(params: readonly EngineParam[], programs: readonly EngineProgram[]) {
  const place = new Map(params.map(({ id }, index) => [id, index]));
  const at = (id: string) => {
    const index = place.get(id);
    if (index === undefined) throw new Error(`There is no control ${id}`);
    return index;
  };
  return [
    `pub const COUNT: usize = ${params.length};`,
    '',
    ...params.map(({ id }, index) => `pub const ${constant(id)}: usize = ${index};`),
    '',
    'pub const PARAMS: [Param; COUNT] = [',
    ...params.map(
      ({ id, label, group, min, max, initial, options = [] }) =>
        `    Param { id: ${text(id)}, label: ${text(label)}, group: ${text(group)}, ` +
        `min: ${float(min)}, max: ${float(max)}, initial: ${float(initial)}, ` +
        `options: ${list(options.map(text))} },`,
    ),
    '];',
    '',
    'pub const PROGRAMS: &[Program] = &[',
    ...programs.map(
      ({ id, name, category, values }) =>
        `    Program { id: ${text(id)}, name: ${text(name)}, category: ${text(category)}, ` +
        `values: ${list(Object.entries(values).map(([key, value]) => `(${at(key)}, ${float(value)})`))} },`,
    ),
    '];',
  ];
}

const HEADER = [
  '//! Written by `npm run build:native` from the TypeScript of the studio. Do not edit.',
  '#![allow(clippy::all, clippy::excessive_precision, clippy::approx_constant)]',
  '',
];

/** For an instrument with no more than controls and programs */
const plainSpec = (params: readonly EngineParam[], programs: readonly EngineProgram[]) => () =>
  [...HEADER, 'use aeon_dsp::{Param, Program};', '', ...instrument(params, programs), ''].join(
    '\n',
  );

function c64Spec() {
  const option = (value: string | undefined) => (value === undefined ? 'None' : `Some(${value})`);
  return [
    ...HEADER,
    'use crate::tables::{TableStep, WaveTable};',
    'use aeon_dsp::{Param, Program};',
    '',
    ...instrument(C64_PARAMS, C64_PROGRAMS),
    '',
    `pub(crate) const WAVE_TABLES: [WaveTable; ${WAVE_TABLES.length}] = [`,
    ...WAVE_TABLES.map(
      ({ steps, loop }) =>
        `    WaveTable { turn: ${option(loop?.toString())}, steps: &[\n` +
        steps
          .map(
            ({ wave, semi = 0, fixed }) =>
              `        TableStep { wave: ${option(wave?.toString())}, semi: ${float(semi)}, ` +
              `fixed: ${option(fixed === undefined ? undefined : float(fixed))} },\n`,
          )
          .join('') +
        '    ] },',
    ),
    '];',
    '',
  ].join('\n');
}

const hiisiSpec = () =>
  [
    plainSpec(HIISI_PARAMS, HIISI_PROGRAMS)(),
    `pub(crate) const MIN_CUTOFF: f64 = ${float(TB303_MIN_CUTOFF)};`,
    `pub(crate) const MAX_CUTOFF: f64 = ${float(TB303_MAX_CUTOFF)};`,
    '',
  ].join('\n');

/** The sounds of a drum machine that plays recordings, and what was measured of these */
const recordedSpec = (kit: 'tr-808' | 'tr-909') => () => {
  const sounds = voices.flatMap(({ id, name, pitches, levels }) => {
    const level = levels[kit];
    return level === undefined ? [] : [{ id, name, pitches, level }];
  });
  const source = (id: string) => {
    const track = RECORDINGS[kit][id];
    if (id === 'CH' || id === 'OH') return 'Source::Hat';
    if (!track) return 'Source::Plain';
    return (
      `Source::Tonal(Recording { span: ${float(track.span)}, noisy: ${!!track.noisy}, ` +
      `phase: [${track.phase.map(float).join(', ')}] })`
    );
  };
  return [
    ...HEADER,
    'use aeon_drums::{Recording, Sound, Source};',
    '',
    'pub const SOUNDS: &[Sound] = &[',
    ...sounds.map(
      ({ id, name, pitches, level }) =>
        `    Sound { id: ${text(id)}, name: ${text(name)}, ` +
        `pitches: ${list(pitches.map(String))}, level: ${float(level)} },`,
    ),
    '];',
    '',
    `pub(crate) static RECORDINGS: &[Source] = &[`,
    ...sounds.map(({ id }) => `    ${source(id)},`),
    '];',
    '',
  ].join('\n');
};

function ukkoSpec() {
  return [
    ...HEADER,
    'use crate::motion::{Motion, Move};',
    'use aeon_dsp::{Param, Program};',
    '',
    ...instrument(UKKO_PARAMS, UKKO_PROGRAMS),
    '',
    '/// Length of one LFO cycle in beats, by position of the Sync switch',
    `pub const SYNC_BEATS: &[f64] = ${list(SYNC_BEATS.map(float))};`,
    `pub const RAMP_BEATS: &[f64] = ${list(RAMP_BEATS.map(float))};`,
    '',
    'pub const MOTIONS: &[Motion] = &[',
    ...MOTIONS.map(
      ({ beats, moves }) =>
        `    Motion { beats: ${float(beats)}, moves: &[\n` +
        moves
          .map(
            ({ from, cycle, depth, middle }) =>
              `        Move { from: ${float(from)}, cycle: ${float(cycle)}, ` +
              `depth: ${float(depth)}, middle: ${float(middle)} },\n`,
          )
          .join('') +
        '    ] },',
    ),
    '];',
    '',
  ].join('\n');
}

/** The files of an instrument that are generated, by the name of its folder */
const files = (id: string) => ({
  id,
  specFile: `native/crates/${id}/src/spec.rs`,
  wasmFile: `client/engines/${id}/${id}-wasm.ts`,
});

/** The instruments with a signal model in Rust */
export const INSTRUMENTS: readonly (ReturnType<typeof files> & { spec: () => string })[] = [
  { ...files('c64'), spec: c64Spec },
  { ...files('hiisi'), spec: hiisiSpec },
  { ...files('ilmarinen'), spec: plainSpec(ILMARINEN_PARAMS, ILMARINEN_PROGRAMS) },
  { ...files('kaleva'), spec: recordedSpec('tr-909') },
  { ...files('kullervo'), spec: plainSpec(KULLERVO_PARAMS, KULLERVO_PROGRAMS) },
  { ...files('louhi'), spec: plainSpec(LOUHI_PARAMS, LOUHI_PROGRAMS) },
  { ...files('otava'), spec: plainSpec(OTAVA_PARAMS, OTAVA_PROGRAMS) },
  { ...files('ukko'), spec: ukkoSpec },
];

/** The drum machines in Rust that only the native app plays, so they have no WebAssembly */
export const NATIVE_KITS = [
  { id: 'tuoni', specFile: 'native/crates/tuoni/src/spec.rs', spec: recordedSpec('tr-808') },
];
