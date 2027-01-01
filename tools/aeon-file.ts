import { drumControls, KIT_NAMES } from '../client/drum-sounds.js';
import type { Kit, Voice } from '../client/drum-sounds.js';
import { controlLane } from '../client/engines/engine.js';
import type { EngineParam, EngineProgram, InstrumentEngine } from '../client/engines/engine.js';
import { MIDI_INSTRUMENT_ID } from '../shared/midi-instrument.js';
import {
  AUDIO_PRESET_ID,
  automationParameters,
  CHANNEL_FILTER_LANES,
  compileProject,
} from '../shared/project.js';
import type { LaneName, Project, ProjectTrack } from '../shared/project.js';
import { FIRST_LOOP, SAMPLER_ID, sliceOfPitch, trackLoops } from '../shared/sampler.js';
import { groupTracks } from '../shared/track-groups.js';

/*
 * What `npm run aeon` knows about a song: whether the studio has its sounds, what each track
 * plays, and the list of instruments in the skill for .aeon files. Validation of a project
 * accepts every well-formed sound ID, because the instruments live in the client. A misspelled
 * program would open and play another sound without a word.
 */

/** The sounds of the studio. The caller loads them, as the registry needs Vite. */
export interface StudioSounds {
  readonly engines: readonly InstrumentEngine[];
  readonly kits: readonly Kit[];
  readonly voices: readonly Voice[];
}

/** Melodic sounds that are no engine, with their names */
export const PRESETS: Readonly<Record<string, string>> = { acid: 'Hiisi', pluck: 'Glass pluck' };
const DRUM_CHANNEL = 9;

const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/**
 * A sound as people and files call it. The name on the panel and the ID in the file differ for
 * some, such as Kaleva (tr-909), and whoever writes a file needs both.
 */
export const nameWithId = (name: string | undefined, id: string) =>
  name === undefined || slug(name) === id ? id : `${name} (${id})`;

export interface Findings {
  /** The studio would play something else than the project says */
  readonly problems: readonly string[];
  /** Valid, and most often a mistake */
  readonly warnings: readonly string[];
}

export function checkSounds(project: Project, sounds: StudioSounds): Findings {
  const problems: string[] = [];
  const warnings: string[] = [];
  const compiled = new Map(compileProject(project).tracks.map((track) => [track.id, track]));
  for (const { id } of project.groups ?? [])
    if (!groupTracks(project.tracks, id).length) warnings.push(`${id}: the group has no tracks`);
  for (const track of project.tracks) {
    const { notes, audio } = compiled.get(track.id)!;
    const say = (list: string[], text: string) => list.push(`${track.id}: ${text}`);
    if (!notes.length && !audio?.length) say(warnings, 'plays nothing');
    const engine = sounds.engines.find(({ id }) => id === track.presetId);
    const melodic = track.channel === DRUM_CHANNEL ? undefined : engine;
    for (const lane of Object.keys(track.automation ?? {}) as LaneName[]) {
      if (automationParameters(track).some((parameter) => parameter === lane)) continue;
      const id = melodic?.automated?.find((id) => controlLane(melodic, id) === lane);
      const param = melodic?.params.find((param) => param.id === id);
      const [plain] = Object.entries(CHANNEL_FILTER_LANES).find(([, name]) => name === lane) ?? [];
      if (!param)
        say(
          warnings,
          `its sound does not play the lane ${lane}` +
            (plain ? `. Its channel filter has the lane ${plain}` : ''),
        );
      else {
        const wrong = track.automation![lane]!.find(({ value }) => valueProblem(param, value));
        if (wrong)
          say(problems, `${lane} at tick ${wrong.tick}: ${valueProblem(param, wrong.value)}`);
      }
    }
    if (track.presetId === AUDIO_PRESET_ID) continue;
    if (track.channel === DRUM_CHANNEL && track.presetId !== MIDI_INSTRUMENT_ID) {
      const kit = sounds.kits.find((id) => id === track.presetId);
      if (!kit) {
        say(problems, `no drum machine ${track.presetId}`);
        continue;
      }
      const missing = new Set(
        notes
          .map(({ pitch }) => pitch)
          .filter((pitch) => !kitVoices(sounds, kit).some((v) => v.pitches.includes(pitch))),
      );
      if (missing.size)
        say(
          warnings,
          `${nameWithId(KIT_NAMES[kit], kit)} has no sound for ${[...missing].join(', ')}`,
        );
      continue;
    }
    if (!engine) {
      if (!Object.hasOwn(PRESETS, track.presetId ?? ''))
        say(problems, `no instrument ${track.presetId ?? 'is named'}`);
    } else if (track.patch) {
      const { program, values } = track.patch;
      if (!engine.programs.some(({ id }) => id === program))
        say(problems, `${engine.id} has no program ${program}`);
      for (const [id, value] of Object.entries(values)) {
        const param = engine.params.find((param) => param.id === id);
        if (!param) say(problems, `${engine.id} has no control ${id}`);
        else {
          const problem = valueProblem(param, value);
          if (problem) say(problems, problem);
        }
      }
    }
    if (track.presetId === SAMPLER_ID && !track.sampler)
      say(warnings, 'the sampler has no loop and is silent');
    for (const [id, loop] of trackLoops(track)) {
      const name = loop.name ?? (id || 'the first loop');
      const played = notes.filter((note) => (note.loop ?? FIRST_LOOP) === id);
      if (notes.length && !played.length) say(warnings, `no note plays ${name}`);
      const empty = new Set(
        played.filter(({ pitch }) => !sliceOfPitch(loop.slices, pitch)).map(({ pitch }) => pitch),
      );
      if (empty.size) say(warnings, `${name} has no slice for ${[...empty].join(', ')}`);
    }
    const spoken = notes.some(({ lyric }) => lyric);
    if (spoken && !engine?.lyrics) say(warnings, 'its instrument does not say the words');
    // A voice that is made to hum too has a switch for what it sings without words.
    const hums = engine?.params.some(({ id }) => id === 'sound');
    if (engine?.lyrics && notes.length && !spoken && !hums)
      say(warnings, 'no words, so it sings "ah"');
  }
  return { problems, warnings };
}

/** What is wrong with a value of a control, in a patch or in a lane */
function valueProblem({ id, min, max, options }: EngineParam, value: number) {
  if (value < min || value > max) return `${id} is ${value}, outside ${min} to ${max}`;
  if (options && !Number.isInteger(value)) return `${id} is a switch and needs a whole number`;
  return undefined;
}

const kitVoices = ({ voices }: StudioSounds, kit: Kit) =>
  voices.filter(({ levels }) => levels[kit] !== undefined);

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const name = (pitch: number) => NAMES[pitch % 12] + (Math.floor(pitch / 12) - 1);

/**
 * A song in words: its length, and with `table` what each track plays. With the sounds of the
 * studio it names each instrument beside its ID.
 */
export function describeProject(project: Project, table = true, sounds?: StudioSounds): string[] {
  const song = compileProject(project);
  const bar = song.ppq * 4;
  const seconds = (song.duration / song.ppq) * (60 / song.bpm);
  const rows = [
    `${song.title}: ${song.duration / bar} bars at ${song.bpm} BPM, ` +
      `${Math.round(seconds)} s, ${project.tracks.length} tracks` +
      (project.groups?.length
        ? `, ${project.groups.length} group${project.groups.length === 1 ? '' : 's'}`
        : ''),
  ];
  if (!table) return rows;
  for (const [index, track] of song.tracks.entries()) {
    const events = track.audio ?? track.notes;
    const pitches = track.notes.map(({ pitch }) => pitch);
    const range = pitches.length
      ? `${name(Math.min(...pitches))} to ${name(Math.max(...pitches))}`
      : '';
    rows.push(
      [
        '  ' + track.name.padEnd(22),
        soundName(project.tracks[index], sounds).padEnd(30),
        `${String(events.length).padStart(5)} ${track.audio ? 'clips' : 'notes'}`,
        range.padEnd(12),
        `bars ${spans(events.map(({ tick }) => Math.floor(tick / bar) + 1))}`,
      ].join('  ') + trimmed(project.tracks[index]),
    );
  }
  for (const group of project.groups ?? []) {
    const names = groupTracks(project.tracks, group.id).map((track) => track.name);
    rows.push(`  Group ${group.name}: ${names.join(', ') || 'no tracks'}${trimmed(group)}`);
  }
  return rows;
}

const trimmed = ({ trimDb }: Pick<ProjectTrack, 'trimDb'>) =>
  trimDb ? `, trim ${trimDb > 0 ? '+' : ''}${trimDb} dB` : '';

function soundName({ presetId, patch, moreLoops }: ProjectTrack, sounds?: StudioSounds) {
  const id = String(presetId);
  const label =
    (KIT_NAMES as Record<string, string>)[id] ??
    PRESETS[id] ??
    sounds?.engines.find((engine) => engine.id === id)?.label;
  const name = sounds ? nameWithId(label, id) : id;
  return (
    (patch ? `${name} ${patch.program}` : name) +
    (moreLoops ? `, ${moreLoops.length + 1} loops` : '')
  );
}

/** Bars as ranges, such as 1-4, 9-16 */
function spans(bars: readonly number[]) {
  const ranges: [number, number][] = [];
  for (const bar of [...new Set(bars)].sort((a, b) => a - b)) {
    const last = ranges.at(-1);
    if (last && bar === last[1] + 1) last[1] = bar;
    else ranges.push([bar, bar]);
  }
  return ranges.map(([from, to]) => (from === to ? `${from}` : `${from}-${to}`)).join(', ');
}

function control({ id, min, max, options, format }: EngineParam) {
  const range = options
    ? options.map((option, index) => `${min + index} ${option}`).join(', ')
    : `${min} to ${max}${format ? ` (${format(min)} to ${format(max)})` : ''}`;
  return `- \`${id}\`: ${range}`;
}

/** The number that starts the ID of a General MIDI program is not in its name. */
const programWithName = ({ id, name }: EngineProgram) =>
  `\`${id}\`` + (slug(name) === id.replace(/^gm-\d{3}-/, '') ? '' : ` (${name})`);

/** The list of every sound of the studio in Markdown, for the skill that writes .aeon files */
export function instrumentCatalogue(sounds: StudioSounds): string {
  const rows = [
    '# Sounds of AeonTune',
    '',
    'Generated from the code of the studio by `npm run aeon -- --instruments`. Do not edit.',
    '',
    '## Drum machines',
    '',
    'The `presetId` of a track on channel 9 with its name in the studio, and the MIDI pitches that have a sound. The controls are those of `drumShapes`, whose ranges are in [format.md](format.md).',
  ];
  for (const kit of sounds.kits) {
    const list = kitVoices(sounds, kit).map(
      (voice) => `${voice.pitches.join('/')} ${voice.names?.[kit] ?? voice.name}`,
    );
    const controls = kitVoices(sounds, kit).flatMap(({ pitches: [pitch] }) => {
      const names = drumControls(kit, pitch);
      return names.length ? [`${pitch} \`${names.join('`, `')}\``] : [];
    });
    rows.push('', `### \`${kit}\` (${KIT_NAMES[kit]})`, '', `${list.join(', ')}.`);
    rows.push('', `Controls: ${controls.join('; ')}.`);
  }
  rows.push(
    '',
    '## Instruments',
    '',
    'The `presetId` of a melodic track. The `program` of its `patch` is one of the programs, and',
    '`values` holds only the controls that are turned away from the program. The value of a switch',
    'is the number before its name. The first program is the default. A name in parentheses is what the',
    'studio shows, where it is not the ID.',
  );
  for (const engine of sounds.engines) {
    rows.push('', `### \`${engine.id}\` (${engine.label})`, '', 'Programs:', '');
    for (const category of new Set(engine.programs.map((program) => program.category))) {
      const programs = engine.programs.filter((program) => program.category === category);
      rows.push(`- ${category}: ${programs.map(programWithName).join(', ')}`);
    }
    rows.push('', 'Controls:', '');
    rows.push(...engine.params.filter(({ hidden }) => !hidden).map(control));
    if (engine.automated) {
      const lanes = engine.automated.map((id) => `\`${controlLane(engine, id)}\``);
      rows.push('', `Lanes with the values of these controls: ${lanes.join(', ')}.`);
    }
  }
  return rows.join('\n') + '\n';
}
