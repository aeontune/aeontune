import { sidechainSources } from '../shared/channel-effects.js';
import { activeWidth } from '../shared/channel-tone.js';
import { MIDI_INSTRUMENT_ID } from '../shared/midi-instrument.js';
import type { CompiledArrangement, ProjectGroup } from '../shared/project.js';
import { groupTracks, silences } from '../shared/track-groups.js';
import { FIRST_LOOP } from '../shared/sampler.js';
import { encodeWav } from './audio-track/wav.js';
import type { WavFormat } from './audio-track/wav.js';
import { insertLatency } from './channel-effects.js';
import { limiterLatency } from './effects/limiter.js';
import { loadEffects } from './effects/node.js';
import {
  instrumentSettings,
  setOfflineInstrumentSettings,
  signalModel,
} from './engines/signal-model.js';
import { decodeKit } from './drum-kit.js';
import type { Kit, Samples } from './drum-kit.js';
import { everOpen, playbackEvents, Transport, TRANSPORT_LEAD } from './preview.js';
import type { Channel, Tap } from './preview.js';
import { loadHiisi } from './hiisi-node.js';
import { measureLoudness, measurePeaks } from '../shared/loudness.js';
import { zip } from '../shared/zip.js';

/**
 * Saves the sound of a song as WAV files. An OfflineAudioContext renders the song faster than it
 * plays, through the transport and the signal path of playback, so a file sounds as the song does.
 * See docs/WAV_EXPORT.md.
 */

export const WAV_RATE = 48_000;

/**
 * How the file of a track is made: as the track sounds in the mix, without its insert effects, or
 * raw, which is the instrument alone without automation, filter, tone, trim, effects, fader and pan. No
 * file of a track has the channel of its group in it. The first two also save each group, which
 * is its tracks through its channel. A raw save leaves the groups out.
 */
export type StemMode = 'mixed' | 'dry' | 'raw';

export type WavJob =
  /** Floats keep what the limiter lets through above full scale, for measuring. Not in the studio. */
  | { kind: 'mix'; format?: WavFormat }
  /** One file for each track and group, or `only` for one of them, by its ID */
  | { kind: 'stems'; mode: StemMode; only?: string }
  /** The song of the source is one pattern, which is saved raw from the track at this place */
  | { kind: 'pattern'; track: number; name: string };

export interface WavSource {
  title: string;
  song: CompiledArrangement;
  /** The channel of every track of the song, as the project has it */
  channels: readonly Channel[];
  /** The groups that channels play through, each as `groupChannel` gives it */
  groups?: readonly ProjectGroup[];
  master: number;
  /** The recordings of the audio clips that are at hand, by their ID */
  audio?: ReadonlyMap<string, AudioBuffer>;
  /** The recordings of the loops of each track with a slice sampler, by the ID of the loop */
  loops?: readonly ReadonlyMap<string, string>[];
}

/** How loud a saved stereo mix is, by ITU-R BS.1770-4 */
export interface MixLoudness {
  /** The whole file in LUFS. -Infinity for a file that is silent or shorter than 400 ms. */
  integrated: number;
  /** The highest point of its wave in dBTP, between the samples too */
  truePeak: number;
}

export interface WavFile {
  name: string;
  extension: '.wav' | '.zip';
  blob: Blob;
  /** Of a stereo mix that was asked to be measured */
  loudness?: MixLoudness;
}

/** A failure with a message for the user */
export class WavExportError extends Error {}

/** One render: a song that is cut down to the tracks it needs, and what is heard of it */
export interface RenderPlan {
  /** The name of the heard track or group, or of the song for the mix */
  name: string;
  song: CompiledArrangement;
  channels: Channel[];
  /** The groups that the channels of the plan play through */
  groups: ProjectGroup[];
  tap: Tap;
}

/** The mixer of a song: the channels of its tracks, and its groups */
type Channels = readonly Channel[];
type Groups = readonly ProjectGroup[];

type Track = CompiledArrangement['tracks'][number];

/** A track that plays external gear makes no sound in the browser. */
const external = (channel: Channel) => channel.engine?.engine.id === MIDI_INSTRUMENT_ID;
const kitDrums = (track: Track, channel: Channel) => track.channel === 9 && !channel.engine;

/** The tracks that sound in the mix: not muted, in the solo if there is one, and not empty */
export function heardTracks(song: CompiledArrangement, channels: Channels, groups: Groups = []) {
  const { unheard } = silences(channels, groups);
  const closed = new Set(groups.flatMap((group) => (everOpen(group) ? [] : [group.id])));
  return playingTracks(song, channels, unheard).map(
    (plays, index) => plays && !closed.has(channels[index].groupId ?? ''),
  );
}

/** The tracks that have a sound and whose own channels let it through */
const playingTracks = (song: CompiledArrangement, channels: Channels, silent: readonly boolean[]) =>
  song.tracks.map(
    (track, index) =>
      !external(channels[index]) &&
      !silent[index] &&
      everOpen(channels[index]) &&
      (track.notes.length > 0 || !!track.audio?.length),
  );

/** The groups that sound in the mix, in the order of the project */
export function heardGroups(song: CompiledArrangement, channels: Channels, groups: Groups = []) {
  const heard = heardTracks(song, channels, groups);
  return groups.filter(({ id }) =>
    channels.some(({ groupId }, index) => heard[index] && groupId === id),
  );
}

/**
 * What else a render has to play, because compressors listen to it. A track is heard before its
 * inserts and its fader. A group is heard before those too, and it needs the tracks that play into
 * it with all of their channels, whose compressors may listen to more.
 */
function sidechains(
  song: CompiledArrangement,
  channels: Channels,
  groups: Groups,
  heard: readonly boolean[],
  heardGroups: ReadonlySet<string>,
) {
  const playing = playingTracks(song, channels, silences(channels, groups).tracks);
  const sources = new Set<string>();
  /** The tracks of a group that something listens to and that is not heard itself */
  const feeding = new Set<number>();
  const listen = (effects: Channel['effects']) => {
    for (const source of sidechainSources(effects)) {
      if (sources.has(source)) continue;
      sources.add(source);
      if (heardGroups.has(source) || !groups.some(({ id }) => id === source)) continue;
      channels.forEach(({ groupId, effects }, index) => {
        if (groupId !== source || !playing[index]) return;
        feeding.add(index);
        listen(effects);
      });
    }
  };
  channels.forEach(({ effects }, index) => heard[index] && listen(effects));
  for (const { id, effects } of groups) if (heardGroups.has(id)) listen(effects);
  return {
    tracks: song.tracks.map(
      ({ id }, index) => !heard[index] && sources.has(id) && !external(channels[index]),
    ),
    feeding,
    groups: new Set(groups.flatMap(({ id }) => (sources.has(id) ? [id] : []))),
  };
}

/** What is heard of a song: some of its tracks, and the groups that they are heard through */
interface Heard {
  readonly tracks: readonly boolean[];
  readonly groups: ReadonlySet<string>;
}
const NO_GROUPS: ReadonlySet<string> = new Set();

/**
 * The song with only the tracks that a render needs: the heard ones and the ones that their
 * compressors listen to, which play muted and without inserts, because a sidechain hears none. A
 * group that only a compressor listens to is muted in place of its tracks. Every other track is
 * left out, so its instrument costs no time, and a track of external gear sends no notes.
 */
function cutDown(
  song: CompiledArrangement,
  channels: Channels,
  groups: Groups,
  heard: Heard,
  shape: Shape,
) {
  const shaped = channels.map(shape);
  const shapedGroups = groups.map(shape);
  const listened = sidechains(song, shaped, shapedGroups, heard.tracks, heard.groups);
  const tracks: Track[] = [];
  const kept: Channel[] = [];
  const places = new Map<number, number>();
  const audible = { muted: false, solo: false };
  song.tracks.forEach((track, index) => {
    const { groupId, ...channel } = channels[index];
    if (heard.tracks[index] || listened.feeding.has(index)) {
      places.set(index, tracks.length);
      tracks.push(track);
      const grouped = heard.groups.has(groupId ?? '') || listened.feeding.has(index);
      kept.push({ ...shaped[index], ...audible, groupId: grouped ? groupId : undefined });
    } else if (listened.tracks[index]) {
      tracks.push(track);
      kept.push({ ...channel, muted: true, solo: false, effects: [] });
    }
  });
  const keptGroups = shapedGroups.flatMap((group): ProjectGroup[] => {
    if (heard.groups.has(group.id)) return [{ ...group, ...audible }];
    if (!listened.groups.has(group.id)) return [];
    return [{ ...group, muted: true, solo: false, effects: [] }];
  });
  return { song: { ...song, tracks }, channels: kept, groups: keptGroups, places };
}

/** What a kind of file takes away from the channel of a track or of a group */
type Shape = <T extends Channel | ProjectGroup>(channel: T) => T;
const same: Shape = (channel) => channel;
const shapes: Record<StemMode, Shape> = {
  mixed: same,
  dry: (channel) => ({ ...channel, effects: [] }),
  raw: (channel) => ({
    ...channel,
    gain: 1,
    trimDb: undefined,
    pan: 0,
    filter: undefined,
    tone: undefined,
    effects: [],
    automation: {},
  }),
};

/** The whole song as it plays, behind the master fader and the limiter of the master bus */
export function mixPlan(
  song: CompiledArrangement,
  channels: Channels,
  groups: Groups = [],
): RenderPlan {
  const heard = {
    tracks: heardTracks(song, channels, groups),
    groups: new Set(heardGroups(song, channels, groups).map(({ id }) => id)),
  };
  const cut = cutDown(song, channels, groups, heard, same);
  return {
    name: song.title,
    song: cut.song,
    channels: cut.channels,
    groups: cut.groups,
    tap: 'master',
  };
}

/** One render for each track that sounds in the mix, and then one for each group that does */
export function stemPlans(
  song: CompiledArrangement,
  channels: Channels,
  mode: StemMode,
  groups: Groups = [],
  only?: string,
): RenderPlan[] {
  const wanted = (id: string) => only === undefined || only === id;
  const all = heardTracks(song, channels, groups);
  const tracks = all.flatMap((heard, index): RenderPlan[] => {
    if (!heard || !wanted(song.tracks[index].id)) return [];
    const alone = song.tracks.map((_, other) => other === index);
    const cut = cutDown(song, channels, groups, { tracks: alone, groups: NO_GROUPS }, shapes[mode]);
    return [
      {
        name: song.tracks[index].name,
        song: cut.song,
        channels: cut.channels,
        groups: cut.groups,
        tap: { track: cut.places.get(index)!, raw: mode === 'raw' },
      },
    ];
  });
  if (mode === 'raw') return tracks;
  const grouped = heardGroups(song, channels, groups).flatMap(({ id, name }): RenderPlan[] => {
    if (!wanted(id)) return [];
    const parts = channels.map(({ groupId }, index) => all[index] && groupId === id);
    const heard = { tracks: parts, groups: new Set([id]) };
    const cut = cutDown(song, channels, groups, heard, shapes[mode]);
    return [
      {
        name: `${name} (group)`,
        song: cut.song,
        channels: cut.channels,
        groups: cut.groups,
        tap: { group: id },
      },
    ];
  });
  return [...tracks, ...grouped];
}

/** One track of a song that is a pattern, raw and whether or not the track is muted */
export function patternPlan(
  song: CompiledArrangement,
  channels: readonly Channel[],
  track: number,
  name: string,
): RenderPlan {
  if (!song.tracks[track] || !channels[track])
    throw new WavExportError('This pattern is not in the project any more.');
  if (external(channels[track]))
    throw new WavExportError('A MIDI track plays external gear and has no sound to save.');
  if (!song.tracks[track].notes.length) throw new WavExportError('This pattern has no notes.');
  const alone = song.tracks.map((_, other) => other === track);
  const cut = cutDown(song, channels, [], { tracks: alone, groups: NO_GROUPS }, shapes.raw);
  return {
    name,
    song: cut.song,
    channels: cut.channels,
    groups: cut.groups,
    tap: { track: cut.places.get(track)!, raw: true },
  };
}

/** Recordings that the clips and samplers of the needed tracks play and this browser does not have */
export function missingRecordings(source: WavSource) {
  const { song, channels, groups = [] } = source;
  const heard = heardTracks(song, channels, groups);
  const through = new Set(heardGroups(song, channels, groups).map(({ id }) => id));
  const listened = sidechains(song, channels, groups, heard, through);
  const ids = source.song.tracks.flatMap(({ audio, notes }, index) => {
    if (!heard[index] && !listened.tracks[index] && !listened.feeding.has(index)) return [];
    // A loop that no note plays is not missed.
    const played = new Set(notes.map(({ loop = FIRST_LOOP }) => loop));
    const loops = [...(source.loops?.[index] ?? [])].filter(([loop]) => played.has(loop));
    return [...(audio ?? []).map(({ audioId }) => audioId), ...loops.map(([, id]) => id)];
  });
  return new Set(ids.filter((id) => !source.audio?.has(id))).size;
}

/** Seconds that a render goes on behind the end of the song, for echoes and releases */
const TAIL_SECONDS = 12;
/** Seconds of the song between two stops of a render, in which the next notes are queued */
const STEP_SECONDS = 1;
/** A sound below this level, -80 dBFS, has ended. */
const SILENCE = 1e-4;
/** Seconds that are kept behind the last sound */
const PAD_SECONDS = 0.1;
/** Seconds of the fade where a sound is cut that has not ended */
const FADE_SECONDS = 0.05;
/** Notes that the voice of a synth engine, or Hiisi in Rust, keeps waiting. Without stops they all wait at once. */
const MAX_WAITING_NOTES = 4096;
/** The floats of all tracks of a multitrack save are in memory at once. */
const MAX_STEM_BYTES = 1.5 * 2 ** 30;

type OfflineClock = Pick<OfflineAudioContext, 'length' | 'sampleRate' | 'startRendering'> &
  Partial<Pick<OfflineAudioContext, 'suspend' | 'resume'>>;

/** Seconds after which an instrument that does not answer is taken to have failed */
const ANSWER_SECONDS = 10;

export interface RenderOptions {
  /** From 0 to 1 */
  progress?: (done: number) => void;
  signal?: AbortSignal;
  /** Measure the loudness and the true peak of a stereo mix, which takes a moment */
  measure?: boolean;
}

const aborted = () => new DOMException('The save was cancelled.', 'AbortError');

/**
 * Render a context whose sound is queued a step at a time: the context stops every second of
 * its clock and `queue` schedules what starts in the two seconds after it, as the timer of
 * playback does. A context with everything scheduled at once computes every waiting note in
 * every block, which takes far longer for a long song. Firefox cannot stop an offline context,
 * so there everything is queued before the start.
 *
 * The render goes on when `queue` is done. Notes for an audio worklet travel as messages, and the
 * audio thread takes none while it renders: a note that is still on its way when the render goes
 * on would wait for the next stop. So `queue` ends when the audio thread has the notes.
 */
export async function renderInSteps(
  context: OfflineClock,
  queue: (horizon: number) => void | Promise<void>,
  { progress, signal }: RenderOptions = {},
  /** Silence the graph, so that a cancelled render ends soon */
  cancel: () => void = () => {},
) {
  if (!context.suspend || !context.resume) {
    await queue(Infinity);
    if (signal?.aborted) throw aborted();
    const buffer = await context.startRendering();
    if (signal?.aborted) throw aborted();
    return buffer;
  }
  const seconds = context.length / context.sampleRate;
  let failure: unknown;
  let stopped = false;
  await queue(2 * STEP_SECONDS);
  if (signal?.aborted) throw aborted();
  for (let time = STEP_SECONDS; time < seconds; time += STEP_SECONDS) {
    void context.suspend(time).then(
      async () => {
        try {
          if (signal?.aborted && !stopped) {
            stopped = true;
            cancel();
          }
          if (!stopped) {
            await queue(time + 2 * STEP_SECONDS);
            progress?.(time / seconds);
          }
        } catch (error) {
          failure = error;
          stopped = true;
        }
        void context.resume!();
      },
      // A stop that the context refuses leaves the notes of an earlier one to play.
      () => undefined,
    );
  }
  const buffer = await context.startRendering();
  if (failure) throw failure;
  if (signal?.aborted) throw aborted();
  return buffer;
}

/** Whether a promise resolves in time. A processor that failed never answers. */
export async function inTime(promise: Promise<void>, seconds = ANSWER_SECONDS) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), seconds * 1000);
  });
  try {
    return await Promise.race([promise.then(() => true as const), late]);
  } finally {
    clearTimeout(timer);
  }
}

/** The frames up to the last one that is louder than silence */
export function soundingFrames(channels: readonly Float32Array[], floor = SILENCE) {
  let last = 0;
  for (const channel of channels) {
    for (let index = channel.length - 1; index >= last; index--) {
      if (Math.abs(channel[index]) > floor) {
        last = index + 1;
        break;
      }
    }
  }
  return last;
}

/** Where a render ends: behind its last sound, and not before the end of the song */
export function endFrame(sounding: number, song: number, rendered: number, rate = WAV_RATE) {
  return Math.min(rendered, Math.max(song, sounding + Math.round(PAD_SECONDS * rate)));
}

/** The first frames of a sound. Where that cuts a sound that has not ended, it fades out. */
export function cutSound(channels: readonly Float32Array[], frames: number, rate = WAV_RATE) {
  const cut = channels.map((channel) => channel.subarray(0, frames));
  if (soundingFrames(channels) > frames) {
    const fade = Math.min(frames, Math.round(FADE_SECONDS * rate));
    for (const channel of cut) {
      for (let index = 0; index < fade; index++) channel[frames - 1 - index] *= index / fade;
    }
  }
  return cut;
}

/** A name that every system takes as a file inside an archive */
export function fileName(name: string, fallback: string) {
  // eslint-disable-next-line no-control-regex
  const safe = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').trim();
  return safe.replace(/^[.\s-]+|[.\s-]+$/g, '') || fallback;
}

interface Sounds {
  instruments: ReturnType<typeof instrumentSettings>;
  master: number;
  audio?: ReadonlyMap<string, AudioBuffer>;
  /** Drum machines that an earlier render of the same save has decoded */
  kits: Map<Kit, Samples>;
}

const songFrames = ({ duration, bpm, ppq }: CompiledArrangement) =>
  Math.round(((duration * 60) / bpm / ppq) * WAV_RATE);
/** The frames before the first tick, in which the mixer settles. The file leaves them out. */
const leadFrames = () => Math.round(TRANSPORT_LEAD * WAV_RATE);
const renderedFrames = (song: CompiledArrangement) =>
  songFrames(song) + Math.round(TAIL_SECONDS * WAV_RATE);

/**
 * The frames that the sound of a plan is late by. In the mix every channel waits for the one whose
 * inserts are the latest, and a track alone is as late as its own. A raw track is heard before them.
 * A group is as late as its latest track and its own inserts together.
 */
export function lateFrames({ tap, channels, groups }: RenderPlan) {
  const late = ({ effects }: Pick<Channel, 'effects'>) => insertLatency(effects, WAV_RATE);
  const lateGroup = (group: ProjectGroup) =>
    late(group) + Math.max(0, ...groupTracks(channels, group.id).map(late));
  if (tap === 'master')
    return limiterLatency(WAV_RATE) + Math.max(0, ...channels.map(late), ...groups.map(lateGroup));
  if ('group' in tap) return lateGroup(groups.find(({ id }) => id === tap.group)!);
  return tap.raw ? 0 : late(channels[tap.track]);
}

/**
 * Whether a track has more notes than its voice keeps waiting. Hiisi keeps any number in
 * TypeScript, and its version in Rust has the limit of the synth engines.
 */
export function tooManyWaiting(
  events: Iterable<{ readonly track: number }>,
  tracks: readonly Pick<Track, 'channel'>[],
  channels: readonly Pick<Channel, 'engine' | 'preset'>[],
  hiisiInRust: boolean,
) {
  const waiting = new Map<number, number>();
  for (const { track } of events) {
    const { engine, preset } = channels[track];
    const hiisi = !engine && preset === 'acid' && tracks[track].channel !== 9;
    if (!engine && !(hiisi && hiisiInRust)) continue;
    const count = (waiting.get(track) ?? 0) + 1;
    if (count > MAX_WAITING_NOTES) return true;
    waiting.set(track, count);
  }
  return false;
}

/** The two channels of a plan, from the first tick of its song to the end of the tail */
async function render(plan: RenderPlan, sounds: Sounds, options: RenderOptions) {
  const { song, channels, groups } = plan;
  // The limiter of the master bus and some inserts delay the sound. The file leaves that out, like
  // the lead.
  const skipped = leadFrames() + lateFrames(plan);
  const context = new OfflineAudioContext({
    numberOfChannels: 2,
    length: skipped + renderedFrames(song),
    sampleRate: WAV_RATE,
  });
  setOfflineInstrumentSettings(context, sounds.instruments);
  const range = { start: 0, end: song.duration, loop: false };
  if (!('suspend' in context)) {
    const hiisiInRust = signalModel(context, 'acid') === 'wasm';
    if (tooManyWaiting(playbackEvents(song, range, channels), song.tracks, channels, hiisiInRust))
      throw new WavExportError(
        'This song has too many notes to save in this browser. Try Chrome, Edge or Safari.',
      );
  }
  const drums = song.tracks.map((track, index) => kitDrums(track, channels[index]));
  const loads: Promise<unknown>[] = [];
  if (channels.some(({ engine, preset }, index) => !engine && preset === 'acid' && !drums[index]))
    loads.push(loadHiisi(context));
  // Playback leaves out an insert that cannot load, and falls back to another limiter. A file
  // must not.
  if (
    plan.tap === 'master' ||
    [...channels, ...groups].some(
      ({ effects, tone }) =>
        !!activeWidth(tone) ||
        effects?.some(({ type }) => ['reverb', 'compressor', 'vocal'].includes(type)),
    )
  )
    loads.push(loadEffects(context));
  // Playback falls back to a plain sound where an engine cannot load. A file must not.
  for (const engine of new Set(channels.flatMap(({ engine }) => engine?.engine ?? [])))
    loads.push(engine.load(context));
  const kits = new Set(channels.flatMap(({ kit }, index) => (drums[index] && kit ? [kit] : [])));
  for (const kit of kits) {
    if (!sounds.kits.has(kit))
      loads.push(decodeKit(kit, context).then((samples) => sounds.kits.set(kit, samples)));
  }
  await Promise.all(loads);
  if (options.signal?.aborted) throw aborted();

  let failure: string | undefined;
  const transport = new Transport(
    context,
    song,
    range,
    { channels, groups, master: sounds.master, kits: sounds.kits, audio: sounds.audio },
    () => {},
    (error) => {
      failure = error;
    },
    0,
    plan.tap,
  );
  try {
    const buffer = await renderInSteps(
      context,
      async (horizon) => {
        transport.queue(horizon);
        if (failure) throw new WavExportError(failure);
        // A browser without stops may take messages only once it renders, so there it goes on.
        if (!(await inTime(transport.synced())) && 'suspend' in context)
          throw new WavExportError('An instrument did not answer. Reload the page and try again.');
      },
      options,
      () => transport.stop(),
    );
    return [0, 1].map((channel) => buffer.getChannelData(channel).subarray(skipped));
  } finally {
    transport.stop();
  }
}

/** Let the page draw between two long steps. */
const pause = () => new Promise((resolve) => setTimeout(resolve));

/** Frames whose peaks are measured between two pauses */
const MEASURED_FRAMES = WAV_RATE / 2;

/** The loudness and the true peak of a sound, measured in parts so that the page stays alive */
export async function measureMix(
  channels: readonly Float32Array[],
  signal?: AbortSignal,
): Promise<MixLoudness> {
  const { integrated } = measureLoudness(channels, WAV_RATE);
  let truePeak = -Infinity;
  for (let from = 0; from < (channels[0]?.length ?? 0); from += MEASURED_FRAMES) {
    await pause();
    if (signal?.aborted) throw aborted();
    truePeak = Math.max(truePeak, measurePeaks(channels, from, from + MEASURED_FRAMES).truePeak);
  }
  return { integrated, truePeak };
}

/** Render a job and return its file: a WAV, or a ZIP archive with a WAV for each track. */
export async function renderWav(
  job: WavJob,
  source: WavSource,
  { progress, signal, measure }: RenderOptions = {},
): Promise<WavFile> {
  const { song, channels, groups, title } = source;
  if (!(song.duration > 0)) throw new WavExportError('This song is empty.');
  const plans =
    job.kind === 'mix'
      ? [mixPlan(song, channels, groups)]
      : job.kind === 'stems'
        ? stemPlans(song, channels, job.mode, groups, job.only)
        : [patternPlan(song, channels, job.track, job.name)];
  if (!plans.length || !plans[0].song.tracks.length)
    throw new WavExportError('Nothing to save: no track of the song makes a sound.');
  if (plans.length * renderedFrames(song) * 8 > MAX_STEM_BYTES)
    throw new WavExportError(
      'This song is too long to save as a multitrack in the browser. Save a stereo mix, or solo fewer tracks at a time.',
    );

  const sounds: Sounds = {
    master: source.master,
    audio: source.audio,
    kits: new Map(),
    instruments: instrumentSettings(),
  };
  const rendered: Float32Array[][] = [];
  for (const [index, plan] of plans.entries()) {
    rendered.push(
      await render(plan, sounds, {
        signal,
        progress: (done) => progress?.((index + done) / plans.length),
      }),
    );
    progress?.((index + 1) / plans.length);
  }

  // The files of a multitrack save have one length, so that they line up at both ends.
  const sounding = Math.max(...rendered.map((sound) => soundingFrames(sound)));
  const frames = endFrame(sounding, songFrames(song), renderedFrames(song));
  if (job.kind === 'mix') {
    const sound = cutSound(rendered[0], frames);
    const bytes = encodeWav(sound, WAV_RATE, job.format ?? 'pcm24');
    return {
      name: title,
      extension: '.wav',
      blob: new Blob([bytes], { type: 'audio/wav' }),
      ...(measure && { loudness: await measureMix(sound, signal) }),
    };
  }
  // A track alone has no limiter behind it and can be louder than full scale. Floats keep that.
  if (job.kind === 'pattern') {
    const bytes = encodeWav(cutSound(rendered[0], frames), WAV_RATE, 'float32');
    return {
      name: `${title} ${job.name}`,
      extension: '.wav',
      blob: new Blob([bytes], { type: 'audio/wav' }),
    };
  }
  const files = [];
  const digits = Math.max(2, String(plans.length).length);
  for (const [index, plan] of plans.entries()) {
    await pause();
    if (signal?.aborted) throw aborted();
    const number = String(index + 1).padStart(digits, '0');
    files.push({
      name: `${number} ${fileName(plan.name, 'Track')}.wav`,
      data: new Uint8Array(encodeWav(cutSound(rendered[index], frames), WAV_RATE, 'float32')),
    });
    // The floats of the track are not needed any more.
    rendered[index] = [];
  }
  return { name: `${title} multitrack`, extension: '.zip', blob: zip(files) };
}
