import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { drumControls, KIT_NAMES, TRIAL_KITS, voices } from '../client/drum-sounds.js';
import type { Kit } from '../client/drum-sounds.js';
import { renderDrum } from '../client/drum-synth/index.js';
import { reshape } from '../client/drum-synth/recorded.js';
import type { EngineNote } from '../client/engines/engine.js';
import { Hiisi } from '../client/hiisi.js';
import type { DrumControl, DrumShape } from '../shared/drum-shapes.js';
import { mono, readSound } from './audio-file.js';
import { nameWithId, PRESETS } from './aeon-file.js';
import { arguments_, bars, fail, numeric } from './cli.js';
import { CATALOG_RATE, catalogValues, engineCatalog } from './engine-catalog.js';
import { fullGrid, GRID_OPTIONS } from './song-grid.js';
import { readTranscription } from './song-files.js';
import { closestShape, likeness, noteShape } from './sound-match.js';
import type { Likeness, NoteShape } from './sound-match.js';
import { allNotes, TICKS_PER_BAR } from './transcription.js';
import { studioSounds } from './studio-sounds.js';

/*
 * Which program or kit sounds most like a stem. Both play the notes of a transcription:
 *
 *   npm run match -- <stem.wav> --notes <line.json> --bars 9-10 --structure <structure.json>
 *     [--engine ukko,kullervo] [--transpose 0] [--top 15]
 *   npm run match -- <stem.wav> --notes <drums.json> --drum kick --structure <structure.json>
 *
 * The kick, the snare and the hats of the kits that come closest are tried with their controls
 * turned too, and the settings are listed as `drumShapes` takes them.
 *
 * The ranking is rough. A stem has its effects on, and the candidates are dry.
 */

const { paths, options } = arguments_([
  ...GRID_OPTIONS,
  '--notes',
  '--bars',
  '--engine',
  '--drum',
  '--transpose',
  '--top',
]);
const notesPath = options.get('--notes');
if (paths.length !== 1 || !notesPath)
  fail('Usage: npm run match -- <stem.wav> --notes <transcription.json> --structure <file>');
const grid = fullGrid(options);
const transcription = readTranscription(notesPath);
const range = options.has('--bars') ? bars(options.get('--bars')!) : { from: 1, to: Infinity };
const sound = readSound(paths[0], CATALOG_RATE, 2);
const samples = mono(sound.channels);
const second = 240 / grid.bpm / TICKS_PER_BAR;
const late = ((transcription as { offsetMs?: number }).offsetMs ?? 0) / 1000;
const drum = options.get('--drum');
const all = allNotes(transcription)
  .filter(({ tick }) => {
    const bar = Math.floor(tick / TICKS_PER_BAR) + 1;
    return bar >= range.from && bar <= range.to;
  })
  .sort((a, b) => a.tick - b.tick);
/** Kits whose controls are tried, from the closest on */
const TURNED_KITS = 4;
type Controls = readonly DrumControl[];
type Play = (shape?: DrumShape) => Float32Array;
const ranked: ({ name: string } & Likeness)[] = [];
const add = (name: string, shape: NoteShape, wanted: NoteShape) =>
  ranked.push({ name, ...likeness(shape, wanted) });

if (drum) {
  const own = all.filter((note) => note.drum === drum);
  if (!own.length)
    fail(`No ${drum} in these bars. ${[...new Set(all.map((n) => n.drum))].join(', ')}`);
  // Hits where no other drum sounds are best, if there are any.
  const together = (tick: number) =>
    all.filter((note) => note.drum !== drum && note.tick === tick).length;
  const least = [...own].sort((a, b) => together(a.tick) - together(b.tick));
  const most = together(least[Math.min(2, least.length - 1)].tick);
  const hits = least
    .filter(({ tick }) => together(tick) <= most)
    .sort((a, b) => b.velocity - a.velocity)
    .slice(0, 40);
  const wait = middleOf(hits.map(({ tick }) => nextOf(tick) * second));
  const length = Math.max(0.06, Math.min(0.4, wait));
  // The place of the drum in the spectrum, narrower where another one sounds at the same time
  const range: [number, number] =
    drum === 'kick'
      ? [0, most ? 500 : 4000]
      : ['closed', 'open', 'crash', 'ride'].includes(drum)
        ? // Alone, a noise hat shows its body. The ring of other drums is in the way otherwise.
          [most ? 3000 : 300, 16_000]
        : [100, 16_000];
  const shape = { length, range, clean: true };
  const wanted = noteShape(
    samples,
    CATALOG_RATE,
    hits.map(({ tick }) => grid.bar1 + late + tick * second),
    shape,
  );
  console.log(
    `${hits.length} hits${most ? ` with up to ${most} other drums at the same time` : ' alone'}, ` +
      `${Math.round(length * 1000)} ms of each`,
  );
  const folder = join(dirname(fileURLToPath(import.meta.url)), '../client/samples');
  const pitch = own[0].pitch;
  const like = new Set(
    pitch >= 41 && pitch <= 50 && ![42, 44, 46, 49].includes(pitch)
      ? [41, 43, 45, 47, 48, 50]
      : [38, 39, 40].includes(pitch)
        ? [37, 38, 39, 40]
        : [pitch],
  );
  const turnable: { name: string; plain: number; controls: Controls; play: Play }[] = [];
  for (const voice of voices) {
    if (!voice.pitches.some((item) => like.has(item))) continue;
    for (const [kit, level] of Object.entries(voice.levels)) {
      // A kit on trial is not for songs, so it is not offered for one.
      if (level === undefined || TRIAL_KITS.includes(kit as Kit)) continue;
      const file = join(folder, kit.slice(3), `${voice.id}.wav`);
      const recording = existsSync(file) && readSound(file, CATALOG_RATE, 1).channels[0];
      const play: Play = (turned) =>
        recording
          ? turned
            ? reshape(kit, voice.id, recording, CATALOG_RATE, turned)
            : recording
          : renderDrum(kit, voice.id, CATALOG_RATE, turned);
      const name = `${nameWithId(KIT_NAMES[kit as Kit], kit)} ${voice.name}`;
      add(name, noteShape(play(), CATALOG_RATE, [0], shape), wanted);
      const controls = drumControls(kit as Kit, voice.pitches[0]);
      const plain = ranked.at(-1)!.distance;
      if (controls.length) turnable.push({ name, plain, controls, play });
    }
  }
  turnable.sort((a, b) => a.plain - b.plain);
  for (const { name, controls, play } of turnable.slice(0, TURNED_KITS)) {
    const heard = (turned: DrumShape) => noteShape(play(turned), CATALOG_RATE, [0], shape);
    const turned = closestShape(controls, (tried) => likeness(heard(tried), wanted).distance);
    const settings = Object.entries(turned).map(([control, amount]) => `${control}: ${amount}`);
    if (settings.length) add(`${name} { ${settings.join(', ')} }`, heard(turned), wanted);
  }
} else {
  if (!all.length) fail('No notes in these bars.');
  // A few seconds tell enough, and all programs have to play them.
  const first = all[0].tick;
  const played = all.filter(({ tick }) => (tick - first) * second < 4).slice(0, 48);
  const transpose = numeric(options, '--transpose') ?? 0;
  const lead = 0.05;
  const starts = [...new Set(played.map(({ tick }) => tick))];
  const notes: EngineNote[] = played.map((note) => ({
    start: lead + (note.tick - first) * second,
    end: lead + (note.tick - first + note.ticks) * second,
    pitch: note.pitch + transpose,
    velocity: note.velocity / 127,
    ...(note.accent && { accent: true }),
  }));
  const seconds = Math.max(...notes.map(({ end }) => end)) + 0.5;
  const length = Math.max(
    0.06,
    Math.min(0.7, middleOf(starts.map((tick) => nextOf(tick) * second))),
  );
  const wanted = noteShape(
    samples,
    CATALOG_RATE,
    starts.map((tick) => grid.bar1 + late + tick * second),
    { length },
  );
  const places = starts.map((tick) => lead + (tick - first) * second);
  console.log(`${notes.length} notes, ${Math.round(length * 1000)} ms of each`);
  const engines = options.get('--engine')?.split(',');
  const catalog = await engineCatalog();
  const { engines: studio } = await studioSounds();
  for (const id of engines ?? [])
    if (id !== 'acid' && !catalog.some((engine) => engine.id === id && engine.render))
      fail(
        `${id} is not one of acid, ${catalog.flatMap((e) => (e.render ? [e.id] : [])).join(', ')}`,
      );
  for (const engine of catalog) {
    if (!engine.render || (engines && !engines.includes(engine.id))) continue;
    const name = nameWithId(studio.find(({ id }) => id === engine.id)?.label, engine.id);
    for (const { id } of engine.programs) {
      const [left, right] = engine.render(catalogValues(engine, id), notes, seconds, grid.bpm);
      add(
        `${name} ${id}`,
        noteShape(mono([left, right]), CATALOG_RATE, places, { length }),
        wanted,
      );
    }
  }
  const voicesAtOnce = played.length > starts.length;
  if (!voicesAtOnce && (!engines || engines.includes('acid')))
    for (const wave of ['saw', 'square'] as const)
      for (const cutoff of [0.15, 0.3, 0.45, 0.6, 0.8])
        for (const resonance of [0.2, 0.6, 0.9]) {
          const synth = new Hiisi(CATALOG_RATE);
          Object.assign(synth.knobs, { wave, cutoff, resonance });
          synth.add(notes.map((note) => ({ accent: false, slide: false, level: 1, ...note })));
          const out = new Float32Array(Math.ceil(seconds * CATALOG_RATE));
          for (let i = 0; i < out.length; i += 128)
            synth.render(out.subarray(i, i + 128), i / CATALOG_RATE);
          add(
            `${nameWithId(PRESETS.acid, 'acid')} ${wave} cutoff ${cutoff} resonance ${resonance}`,
            noteShape(out, CATALOG_RATE, places, { length }),
            wanted,
          );
        }
}

/** Ticks to the next note, of any drum */
function nextOf(tick: number) {
  const next = all.find((note) => note.tick > tick);
  return next ? next.tick - tick : TICKS_PER_BAR / 4;
}

function middleOf(values: number[]) {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
}

ranked.sort((a, b) => a.distance - b.distance);
console.log(`${ranked.length} sounds, the most alike first. Apart in dB, brighter (+) in octaves.`);
console.log('  all  spectrum  time  bright  sound');
for (const { name, distance, spectrum, time, brightness } of ranked.slice(
  0,
  numeric(options, '--top') ?? 15,
))
  console.log(
    `${distance.toFixed(1).padStart(5)} ${spectrum.toFixed(1).padStart(9)} ${time.toFixed(1).padStart(5)} ` +
      `${`${brightness > 0 ? '+' : ''}${brightness.toFixed(1)}`.padStart(7)}  ${name}`,
  );
