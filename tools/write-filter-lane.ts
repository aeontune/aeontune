import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { engineValues } from '../client/engines/engine.js';
import {
  DEFAULT_TRACK_FILTER,
  filterLanes,
  ownLanes,
  trackFilter,
  validateProject,
} from '../shared/project.js';
import type { AutomationPoint, LaneName, Project, TrackAutomation } from '../shared/project.js';
import { openProjectFile, packProject, soundFiles } from '../shared/project-file.js';
import { DEFAULT_TB303 } from '../shared/tb303-settings.js';
import { mono, readSound } from './audio-file.js';
import { arguments_, bars, fail, numeric } from './cli.js';
import {
  fitLane,
  laneSteps,
  laneWith,
  partReport,
  stepRanges,
  stepSounds,
  swingOf,
} from './filter-lane.js';
import type { StepSound, StepState } from './filter-lane.js';
import { renderFiles } from './render-files.js';
import { evenParts, fullGrid, GRID_OPTIONS } from './song-grid.js';
import type { Part } from './sound-compare.js';
import { studioSounds } from './studio-sounds.js';
import { TICKS_PER_BAR } from './transcription.js';

/*
 * Write the filter movement of a recording into a lane of a track, as points that hold:
 *
 *   npm run filter-lane -- <stem.wav> <song.aeon> --track bass --bars 17-24
 *     --structure <structure.json> [--notes <bass.json>] --out <lane.json> [--song <new.aeon>]
 *     [--lane channel.cutoff] [--rounds 3] [--tolerance 0.01] [--nearest]
 *     [--swing 20] [--offset 4] [--steps 16] [--floor 30] [--every 4] [--jobs 3]
 *
 * It measures the spectrum of the stem on every sixteenth, plays the track with its filter at nine
 * places, takes the closest place for each step, and corrects what it chose for a few rounds. The track
 * is played as it is in the song, with its effects. A group can take the place of the track, and
 * then its filter moves for all of its tracks.
 *
 * Steps where the stem or the track is silent, or that the filter cannot reach, stay as they were
 * and are listed. `--nearest` turns the filter as far as it goes for the last kind.
 */

const { paths, options, flags } = arguments_(
  [
    ...GRID_OPTIONS,
    '--track',
    '--bars',
    '--lane',
    '--notes',
    '--swing',
    '--offset',
    '--steps',
    '--rounds',
    '--tolerance',
    '--floor',
    '--every',
    '--jobs',
    '--out',
    '--song',
  ],
  ['--nearest'],
);
const [stemPath, songPath] = paths.map((path) => resolve(path));
const wantedTrack = options.get('--track');
if (paths.length !== 2 || !wantedTrack || !options.has('--bars'))
  fail(
    'Usage: npm run filter-lane -- <stem.wav> <song.aeon> --track bass --bars 17-24 ' +
      '--structure <structure.json> [--out lane.json] [--song new.aeon]',
  );
for (const path of [stemPath, songPath]) if (!existsSync(path)) fail(`There is no file ${path}`);
const savePath = options.has('--song') ? resolve(options.get('--song')!) : undefined;
if (savePath && existsSync(savePath)) fail(`${savePath} exists. Give the song a new name.`);
const whole = (name: string, fallback: number, least: number, most: number) => {
  const value = numeric(options, name) ?? fallback;
  if (!Number.isInteger(value) || value < least || value > most)
    fail(`${name} is a whole number from ${least} to ${most}.`);
  return value;
};
const rounds = whole('--rounds', 3, 0, 20);
const jobs = whole('--jobs', 3, 1, 16);
const perBar = whole('--steps', 16, 4, 32);
if (TICKS_PER_BAR % perBar) fail('--steps is 4, 8, 12, 16, 24 or 32.');
const tolerance = numeric(options, '--tolerance') ?? 0.01;
if (tolerance < 0) fail('--tolerance is 0 or more.');
const floorDb = numeric(options, '--floor');

const opened = await openProjectFile(new Blob([readFileSync(songPath)]));
const { project } = opened;
const grid = fullGrid(options);
const bpm = project.tempoMap[0].bpm;
if (Math.abs(bpm / grid.bpm - 1) > 0.005)
  fail(`The song has ${bpm} BPM and the recording ${grid.bpm}.`);
const length = Math.ceil((project.songEndTick ?? project.durationTicks) / TICKS_PER_BAR);
const asked = bars(options.get('--bars')!);
if (asked.from > length) fail(`The song has ${length} bars.`);
const range = { from: asked.from, to: Math.min(asked.to, length) };

const named = ({ id, name }: { id: string; name: string }) =>
  id === wantedTrack || name.toLowerCase() === wantedTrack.toLowerCase();
const track = project.tracks.find(named);
const group = track ? undefined : project.groups?.find(named);
const owner = track ?? group;
if (!owner)
  fail(
    `There is no track ${wantedTrack}. ` +
      [...project.tracks, ...(project.groups ?? [])].map(({ id }) => id).join(', '),
  );
const channelLane = filterLanes(track).cutoff;
const ownLane = track && ownLanes(track)?.includes('cutoff') ? 'cutoff' : undefined;
const lane = (options.get('--lane') ?? ownLane ?? channelLane) as LaneName;
if (lane !== ownLane && lane !== channelLane)
  fail(
    `The filter lanes of ${owner.name} are ${[ownLane, channelLane].filter(Boolean).join(', ')}.`,
  );
const points = (owner.automation as TrackAutomation | undefined)?.[lane] ?? [];

/** What applies where the lane has no point before */
async function base() {
  if (lane === channelLane) return (owner!.filter ?? DEFAULT_TRACK_FILTER).cutoff;
  if (track!.presetId === 'acid') return (track!.tb303 ?? DEFAULT_TB303).cutoff;
  const engine = (await studioSounds()).engines.find(({ id }) => id === track!.presetId);
  return engineValues(engine as Parameters<typeof engineValues>[0], track!.patch).cutoff;
}
if (track && lane === channelLane) {
  const moved = { ...track, automation: { ...track.automation, [lane]: [{ tick: 0, value: 1 }] } };
  if (!trackFilter(moved)?.enabled)
    fail(`The filter of the channel of ${track.name} is off, so its lane is not heard.`);
}

const notes = options.get('--notes');
const transcription = notes
  ? (JSON.parse(readFileSync(notes, 'utf8')) as { offsetMs?: number; swingTicks?: number })
  : undefined;
const offset = (numeric(options, '--offset') ?? transcription?.offsetMs ?? 0) / 1000;
const swing =
  perBar === 16
    ? Math.round(numeric(options, '--swing') ?? transcription?.swingTicks ?? swingOf(noteTicks()))
    : 0;
if (Math.abs(swing) >= TICKS_PER_BAR / perBar / 2) fail('--swing is less than 60 ticks.');

/** Where the notes of the track or of the tracks of the group start */
function noteTicks() {
  const own = new Set(
    project.tracks
      .filter(({ id, groupId }) => (track ? id === track.id : groupId === group!.id))
      .map(({ id }) => id),
  );
  const patterns = new Map(project.patterns.map((pattern) => [pattern.id, pattern]));
  return project.clips
    .filter(({ trackId }) => own.has(trackId))
    .flatMap(
      ({ patternId }) => patterns.get(patternId)?.notes.map(({ startTick }) => startTick) ?? [],
    );
}

const steps = laneSteps(range, { perBar, swing });
const end = steps.at(-1)!.tick + steps.at(-1)!.ticks;
const second = 240 / bpm / TICKS_PER_BAR;
const spans = (start: number) =>
  steps.map(({ tick, ticks }) => [start + tick * second, start + (tick + ticks) * second] as const);
const stem = readSound(stemPath, 48_000, 2);
const barOne = grid.bar1 + offset;
const wanted = stepSounds(mono(stem.channels), stem.rate, spans(barOne));

/** Play the track with a lane in place of its own, and measure every step */
async function heardWith(lanePoints: readonly AutomationPoint[]): Promise<StepSound[]> {
  let found: { number: number; steps: StepSound[] } | undefined;
  await renderFiles(
    songPath,
    {
      mix: false,
      stems: 'mixed',
      only: [owner!.id],
      endBar: Math.min(length, range.to + 1),
      lanes: [{ owner: owner!.id, parameter: lane, points: lanePoints }],
      jobs: 1,
    },
    (name, path) => {
      // The files of groups come after those of the tracks. A track is measured without its group.
      const number = Number.parseInt(name);
      const own = track
        ? project.tracks[number - 1]?.id === track.id
        : project.groups?.[number - project.tracks.length - 1]?.id === group!.id;
      if (!own) return;
      const sound = readSound(path, 48_000, 2);
      found = { number, steps: stepSounds(mono(sound.channels), sound.rate, spans(0)) };
    },
  );
  if (!found) throw new Error(`${owner!.name} makes no sound in these bars. Is it muted?`);
  return found.steps;
}

const started = performance.now();
const initial = await base();
const lanePoints = (values: readonly (number | undefined)[], states?: readonly StepState[]) =>
  laneWith(
    points,
    initial,
    steps,
    values,
    steps.map((_, step) => states?.[step] === 'silent'),
    project.durationTicks,
  );
/** Several renders side by side */
async function play(lanes: (readonly AutomationPoint[])[]) {
  const heard: StepSound[][] = [];
  const queue = [...lanes.entries()];
  await Promise.all(
    Array.from({ length: jobs }, async () => {
      for (let next = queue.shift(); next; next = queue.shift())
        heard[next[0]] = await heardWith(next[1]);
    }),
  );
  return heard;
}

async function run() {
  const [before] = await play([points]);
  const fit = await fitLane(wanted, (lanes) => play(lanes.map((values) => lanePoints(values))), {
    rounds,
    tolerance,
    nearest: flags.has('--nearest'),
    ...(floorDb !== undefined && { floorDb }),
  });
  return { before, fit };
}
const { before, fit } = await run().catch((error: unknown) =>
  fail(error instanceof Error ? error.message : String(error)),
);
const written = lanePoints(fit.values, fit.states);
const moved: Project = validateProject({
  ...project,
  tracks: project.tracks.map(withLane),
  ...(project.groups && { groups: project.groups.map(withLane) }),
});
function withLane<T extends { id: string; automation?: object }>(item: T): T {
  return item.id === owner!.id
    ? { ...item, automation: { ...item.automation, [lane]: written } }
    : item;
}

const sections = project.sections
  .map(({ label, startTick, durationTicks }) => ({
    name: label,
    from: Math.max(range.from, Math.round(startTick / TICKS_PER_BAR) + 1),
    to: Math.min(range.to, Math.round((startTick + durationTicks) / TICKS_PER_BAR)),
  }))
  .filter(({ from, to }) => to >= from)
  .sort((a, b) => a.from - b.from);
const every = options.has('--every') ? whole('--every', 4, 1, 999) : undefined;
const parts: Part[] = every
  ? evenParts(range.from, range.to, every)
  : sections.length
    ? sections
    : evenParts(range.from, range.to, 8);
const all = { name: 'All', ...range };
const report = [...parts, ...(parts.length > 1 ? [all] : [])].flatMap(
  (part) => partReport(part, steps, wanted, before, fit) ?? [],
);

const table = (cells: readonly (string | number)[]) =>
  cells.map((cell, i) => String(cell).padStart([7, 6, 7, 9, 6, 9, 6, 6, 9, 6][i] ?? 0)).join(' ');
const share = ({ moves }: { moves: number }, stem: number) =>
  stem > 0.05 ? `${Math.round((100 * moves) / stem)} %` : '–';
console.log(
  `${owner.name}, ${lane}, bars ${range.from}-${range.to}, swing ${swing} ticks: ` +
    `${fit.states.filter((state) => state === 'written').length} of ${steps.length} steps written`,
);
console.log(
  'Distance of the spectrum in dB. Movement of the brightness in octaves, and how much of',
);
console.log(
  'it the track has. Together is 1 where it moves with the stem, and 0 where it does not.',
);
console.log(table(['', '', '', 'Distance', '', 'Movement', '', '', 'Together', '']));
console.log(
  table([
    'Bars',
    'Steps',
    'Beyond',
    'before',
    'after',
    'stem',
    'before',
    'after',
    'before',
    'after',
  ]),
);
for (const { name, from, to, steps, beyond, stem, before, after } of report)
  console.log(
    `${table([
      `${from}-${to}`,
      steps,
      beyond,
      before.off.toFixed(1),
      after.off.toFixed(1),
      stem.moves.toFixed(2),
      share(before, stem.moves),
      share(after, stem.moves),
      before.together.toFixed(2),
      after.together.toFixed(2),
    ])}  ${name}`,
  );
console.log(`Distance after each round: ${fit.rounds.map((off) => off.toFixed(2)).join(', ')}`);
const left = (state: StepState) =>
  steps.filter((_, step) => fit.states[step] === state).map(({ tick }) => tick);
const names: [StepState, string][] = [
  ['too dark', 'The stem is darker than the filter can make it'],
  ['too bright', 'The stem is brighter than the filter can make it'],
  ['stem silent', 'The stem is silent'],
  ['track silent', 'The track is silent'],
];
for (const [state, text] of names) {
  const ticks = left(state);
  if (!ticks.length) continue;
  const done =
    state.startsWith('too ') && flags.has('--nearest') ? 'as near as it goes' : 'left alone';
  console.log(`${text} (${ticks.length}, ${done}): ${stepRanges(ticks)}`);
}
const fresh = written.filter(({ tick }) => tick >= steps[0].tick && tick < end).length;
console.log(
  `${fresh} points in these bars, ${written.length} in the lane, ` +
    `${((performance.now() - started) / 1000).toFixed(0)} s`,
);

const out = options.get('--out');
if (out) {
  mkdirSync(dirname(resolve(out)), { recursive: true });
  const result = {
    track: owner.id,
    lane,
    bars: range,
    /** As `automate` of the song kit takes them */
    points: written.map(({ tick, value, hold }) => [
      tick / TICKS_PER_BAR + 1,
      value,
      ...(hold ? ['hold'] : []),
    ]),
    report,
    leftAlone: Object.fromEntries(names.map(([state]) => [state, left(state)])),
  };
  writeFileSync(out, JSON.stringify(result, null, 1) + '\n');
}
if (savePath) {
  const sounds = new Map<string, Uint8Array>();
  for await (const { sha256, bytes } of opened.sounds(
    new Set(soundFiles(project).map(({ sha256 }) => sha256)),
  ))
    sounds.set(sha256, new Uint8Array(bytes));
  const { file, missing } = await packProject(moved, async ({ sha256 }) => sounds.get(sha256));
  if (missing.length)
    console.warn(`${missing.length} recordings are missing in ${basename(songPath)}`);
  mkdirSync(dirname(savePath), { recursive: true });
  writeFileSync(savePath, new Uint8Array(await file.arrayBuffer()));
  console.log(savePath);
}
