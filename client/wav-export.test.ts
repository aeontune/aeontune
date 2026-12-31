import { describe, expect, it, vi } from 'vitest';
import { newEffect } from '../shared/channel-effects.js';
import type { ChannelEffect } from '../shared/channel-effects.js';
import { MIDI_INSTRUMENT_ID } from '../shared/midi-instrument.js';
import type { CompiledArrangement, ProjectGroup } from '../shared/project.js';
import { measureLoudness, measurePeaks } from '../shared/loudness.js';
import { encodeWav } from './audio-track/wav.js';
import type { InstrumentEngine } from './engines/engine.js';
import { limiterLatency } from './effects/limiter.js';
import { vocalLatency } from './effects/vocal/latency.js';
import type { Channel } from './preview.js';
import {
  cutSound,
  endFrame,
  fileName,
  heardTracks,
  inTime,
  lateFrames,
  measureMix,
  missingRecordings,
  mixPlan,
  patternPlan,
  renderInSteps,
  renderWav,
  soundingFrames,
  stemPlans,
  WAV_RATE,
  WavExportError,
} from './wav-export.js';
import type { StemMode } from './wav-export.js';

const note = (pitch: number, tick = 0) => ({ pitch, tick, duration: 120, velocity: 100 });
const channel: Channel = { preset: 'pluck', gain: 0.6, pan: 0.25, muted: false, solo: false };
const drums: Channel = { ...channel, kit: 'TR-808' };
const delay = { id: 'echo', type: 'delay', timeMs: 200, mix: 50, feedback: 40, bypass: false };
const worn: Channel = {
  ...channel,
  filter: { mode: 'lowpass', enabled: true, cutoff: 0.5, resonance: 0.2 },
  tone: { lowCut: { cutoff: 0.3, slope: 24 }, spread: 30 },
  effects: [delay as NonNullable<Channel['effects']>[number]],
  automation: { cutoff: [{ tick: 0, value: 0.3 }], velocity: [{ tick: 0, value: 0.8 }] },
};
const external = { engine: { id: MIDI_INSTRUMENT_ID } as InstrumentEngine, values: {} };

function song(tracks: CompiledArrangement['tracks']): CompiledArrangement {
  return { title: 'Song', bpm: 120, ppq: 480, duration: 1920, sections: [], tracks };
}
const track = (id: string, notes = [note(60)], drum = false) => ({
  id,
  name: id,
  channel: drum ? 9 : 0,
  notes,
});

describe('WAV export plans', () => {
  it('hears the tracks that sound in the mix', () => {
    const tracks = ['a', 'b', 'c', 'd', 'e'].map((id) => track(id));
    tracks[3].notes = [];
    const mixed = [
      channel,
      { ...channel, muted: true },
      { ...channel, engine: external },
      channel,
      { ...channel, gain: 0 },
    ];
    expect(heardTracks(song(tracks), mixed)).toEqual([true, false, false, false, false]);
    const solo = [channel, { ...channel, solo: true }, { ...channel, solo: true, muted: true }];
    expect(heardTracks(song(tracks.slice(0, 3)), solo)).toEqual([false, true, false]);
    // An audio track has clips in place of notes.
    const clip = { id: 'c', audioId: 'take', tick: 0, duration: 480, offset: 0 };
    const audio = { ...track('audio', []), audio: [clip] };
    expect(heardTracks(song([audio]), [channel])).toEqual([true]);
  });

  it('leaves silent tracks out of the mix and never plays external gear', () => {
    const tracks = [track('lead'), track('muted'), track('gear'), track('bass')];
    const channels = [
      { ...channel, solo: true },
      { ...channel, muted: true },
      { ...channel, engine: external },
      { ...worn, solo: true },
    ];
    const plan = mixPlan(song(tracks), channels);
    expect(plan.tap).toBe('master');
    expect(plan.song.tracks.map(({ id }) => id)).toEqual(['lead', 'bass']);
    // The heard tracks keep their mixer settings, and the solo is spent.
    expect(plan.channels).toEqual([channel, { ...worn }]);
    expect(plan.channels.some(({ engine }) => engine)).toBe(false);
  });

  it('plays the source of a sidechain unheard, wherever its compressor is heard', () => {
    const duck = (sidechainTrackId: string) =>
      ({ ...newEffect('compressor', 'duck'), sidechainTrackId }) as ChannelEffect;
    const tracks = [track('kick', [note(36)], true), track('hats', [note(42), note(39)], true)];
    tracks.push(track('pad'), track('gear'));
    const pad = { ...channel, effects: [duck('kick')] };
    const kick = { ...drums, muted: true, effects: worn.effects };
    const channels = [kick, drums, pad, { ...channel, engine: external }];
    const ids = (plan: { song: CompiledArrangement }) => plan.song.tracks.map(({ id }) => id);

    const mix = mixPlan(song(tracks), channels);
    expect(ids(mix)).toEqual(['kick', 'hats', 'pad']);
    // Neither its fader nor its own inserts reach the sidechain.
    expect(mix.channels[0]).toEqual({ ...drums, muted: true, effects: [] });
    expect(mix.channels[2].effects).toEqual(pad.effects);

    const stems = stemPlans(song(tracks), channels, 'mixed');
    expect(stems.map(({ name }) => name)).toEqual(['hats', 'pad']);
    expect(ids(stems[1])).toEqual(['kick', 'pad']);
    expect(stems[1].tap).toEqual({ track: 1, raw: false });
    // Without its inserts the pad listens to nothing.
    for (const mode of ['dry', 'raw'] as const)
      expect(ids(stemPlans(song(tracks), channels, mode)[1])).toEqual(['pad']);

    // External gear makes no sound to listen to, and an export never plays it.
    const geared = [kick, drums, { ...pad, effects: [duck('gear')] }, channels[3]];
    expect(ids(mixPlan(song(tracks), geared))).toEqual(['hats', 'pad']);

    // The other hats cut the hats of a source, as they do in playback.
    const open = [track('open', [note(46)], true), tracks[1], tracks[2]];
    const cut = stemPlans(song(open), [kick, drums, { ...pad, effects: [duck('open')] }], 'mixed');
    expect(ids(cut[1])).toEqual(['open', 'hats', 'pad']);
    expect(cut[1].song.tracks[1].notes).toEqual([note(42)]);
  });

  it('leaves the delay of a vocal processor out of the file', () => {
    const sung = { ...channel, effects: [newEffect('vocal', 'voice')] };
    const tracks = [track('keys'), track('voice')];
    const mix = mixPlan(song(tracks), [channel, sung]);
    const late = vocalLatency(WAV_RATE);
    expect(lateFrames(mixPlan(song(tracks), [channel, channel]))).toBe(limiterLatency(WAV_RATE));
    expect(lateFrames(mix)).toBe(limiterLatency(WAV_RATE) + late);
    const frames = (mode: StemMode) =>
      stemPlans(song(tracks), [channel, sung], mode).map(lateFrames);
    expect(frames('mixed')).toEqual([0, late]);
    expect(frames('dry')).toEqual([0, 0]);
    expect(frames('raw')).toEqual([0, 0]);
    // A muted voice is left out of the mix, and nothing waits for it.
    const muted = mixPlan(song(tracks), [channel, { ...sung, muted: true }]);
    expect(lateFrames(muted)).toBe(limiterLatency(WAV_RATE));
  });

  it('keeps the gain and fades of audio clips, also of a clip that only a sidechain hears', () => {
    const level = { gain: 0.5, fadeIn: 120, fadeOut: 240, fadeEnd: 960 };
    const clip = { id: 'c', audioId: 'take', tick: 0, duration: 480, offset: 0, ...level };
    const stem = (id: string) => ({ ...track(id, []), audio: [{ ...clip, id: `${id}-clip` }] });
    const tracks = [stem('kick'), stem('pad')];
    const duck = { ...newEffect('compressor', 'duck'), sidechainTrackId: 'kick' } as ChannelEffect;
    const pad = { ...channel, effects: [newEffect('reverb', 'hall'), duck] };
    const channels = [{ ...channel, muted: true }, pad];
    const [saved] = stemPlans(song(tracks), channels, 'mixed');
    for (const plan of [mixPlan(song(tracks), channels), saved]) {
      expect(plan.song.tracks).toEqual(tracks);
      expect(plan.channels.map(({ muted }) => muted)).toEqual([true, false]);
      expect(plan.channels[1].effects).toEqual(pad.effects);
    }
  });

  it('renders each heard track alone in one of three ways', () => {
    const tracks = [track('lead'), track('muted'), track('bass')];
    const channels = [worn, { ...channel, muted: true }, channel];
    const mixed = stemPlans(song(tracks), channels, 'mixed');
    expect(mixed.map(({ name }) => name)).toEqual(['lead', 'bass']);
    expect(mixed.map(({ song }) => song.tracks.map(({ id }) => id))).toEqual([['lead'], ['bass']]);
    expect(mixed[0].tap).toEqual({ track: 0, raw: false });
    expect(mixed[0].channels).toEqual([worn]);

    const [dry] = stemPlans(song(tracks), channels, 'dry');
    expect(dry.channels).toEqual([{ ...worn, effects: [] }]);
    expect(dry.tap).toEqual({ track: 0, raw: false });

    const [raw] = stemPlans(song(tracks), channels, 'raw');
    expect(raw.tap).toEqual({ track: 0, raw: true });
    expect(raw.channels).toEqual([
      {
        ...worn,
        gain: 1,
        pan: 0,
        filter: undefined,
        tone: undefined,
        effects: [],
        automation: {},
      },
    ]);
  });

  it('saves a track whose fader is down and whose volume lane opens it, with its lanes', () => {
    const automation = {
      volume: [
        { tick: 0, value: 0 },
        { tick: 960, value: 1 },
      ],
      pan: [{ tick: 0, value: 0.1 }],
    };
    const opened = { ...worn, gain: 0, automation };
    const closed = { ...channel, automation: { volume: [{ tick: 0, value: 0 }] } };
    const tracks = [track('opened'), track('closed')];
    const channels = [opened, closed];
    expect(mixPlan(song(tracks), channels).channels).toEqual([opened]);
    for (const mode of ['mixed', 'dry'] as const) {
      const [stem, ...others] = stemPlans(song(tracks), channels, mode);
      expect(others).toEqual([]);
      expect(stem.channels[0].automation).toEqual(automation);
    }
    expect(stemPlans(song(tracks), channels, 'raw')[0].channels[0]).toMatchObject({
      gain: 1,
      automation: {},
    });
  });

  it('keeps the hi-hats of the other drum machines, which cut the hats of the heard one', () => {
    const tracks = [
      track('bass'),
      track('kit', [note(36), note(46, 240)], true),
      track('hats', [note(42, 480), note(38, 480)], true),
      track('toms', [note(45)], true),
    ];
    const channels = [channel, drums, { ...drums, muted: true, effects: [] }, drums];
    const plans = stemPlans(song(tracks), channels, 'mixed');
    expect(plans.map(({ name }) => name)).toEqual(['bass', 'kit', 'toms']);
    const [bass, kit, toms] = plans;
    expect(bass.song.tracks.map(({ id }) => id)).toEqual(['bass']);
    // Only the hats of the other machine are there, and they are muted.
    expect(kit.song.tracks.map(({ id }) => id)).toEqual(['kit', 'hats']);
    expect(kit.song.tracks[1].notes).toEqual([note(42, 480)]);
    expect(kit.channels[1]).toMatchObject({ muted: true, kit: 'TR-808' });
    expect(kit.tap).toEqual({ track: 0, raw: false });
    // A track without hats has no hat to be cut.
    expect(toms.song.tracks.map(({ id }) => id)).toEqual(['toms']);

    const mix = mixPlan(song(tracks), channels);
    expect(mix.song.tracks.map(({ id }) => id)).toEqual(['bass', 'kit', 'hats', 'toms']);
    expect(mix.channels[2].muted).toBe(true);
  });

  it('saves a pattern raw, also from a muted track', () => {
    const tracks = [track('other', []), track('lead')];
    const channels = [channel, { ...worn, muted: true }];
    const plan = patternPlan(song(tracks), channels, 1, 'lead pattern 2');
    expect(plan.name).toBe('lead pattern 2');
    expect(plan.song.tracks.map(({ id }) => id)).toEqual(['lead']);
    expect(plan.tap).toEqual({ track: 0, raw: true });
    expect(plan.channels[0]).toMatchObject({
      muted: false,
      gain: 1,
      pan: 0,
      effects: [],
      automation: {},
    });
    expect(plan.channels[0].filter).toBeUndefined();
    expect(plan.channels[0].tone).toBeUndefined();
    const gear = [channel, { ...channel, engine: external }];
    expect(() => patternPlan(song(tracks), gear, 1, 'x')).toThrow(WavExportError);
    expect(() => patternPlan(song(tracks), channels, 0, 'x')).toThrow('no notes');
    expect(() => patternPlan(song(tracks), channels, 5, 'x')).toThrow(WavExportError);
  });

  it('counts the recordings that are not at hand', () => {
    const clip = (audioId: string) => ({ id: audioId, audioId, tick: 0, duration: 480, offset: 0 });
    const tracks = [
      { ...track('a', []), audio: [clip('one'), clip('two'), clip('two')] },
      { ...track('b', []), audio: [clip('three')] },
    ];
    const source = { title: 'Song', song: song(tracks), master: 0.7 };
    const channels = [channel, { ...channel, muted: true }];
    expect(missingRecordings({ ...source, channels })).toBe(2);
    const audio = new Map([['one', {} as AudioBuffer]]);
    expect(missingRecordings({ ...source, channels, audio })).toBe(1);
  });

  it('counts the missing loops of slice samplers that are heard', () => {
    const source = {
      title: 'Song',
      master: 1,
      song: song([track('a'), track('b'), track('c')]),
      channels: [channel, channel, { ...channel, muted: true }],
      loops: [
        new Map([
          ['', 'one'],
          ['fill', 'three'],
        ]),
        new Map(),
        new Map([['', 'two']]),
      ],
    };
    expect(missingRecordings(source)).toBe(1);
    const audio = new Map([['one', {} as AudioBuffer]]);
    expect(missingRecordings({ ...source, audio })).toBe(0);
    // A loop beside the first one counts once a note plays it.
    const one = track('a');
    const filled = { ...one, notes: [...one.notes, { ...one.notes[0], loop: 'fill' }] };
    expect(missingRecordings({ ...source, song: song([filled, track('b'), track('c')]) })).toBe(2);
  });

  it('keeps the sound of a slice sampler in every kind of render', () => {
    const loops = new Map([['', { buffer: {} as AudioBuffer, sampleRate: 44_100, slices: [] }]]);
    const channels = [{ ...channel, loops }];
    const one = song([track('a')]);
    const plans = [
      mixPlan(one, channels),
      ...(['mixed', 'dry', 'raw'] as const).flatMap((mode) => stemPlans(one, channels, mode)),
      patternPlan(one, channels, 0, 'Pattern'),
    ];
    for (const plan of plans) expect(plan.channels[0].loops).toBe(loops);
  });

  it('refuses a song that makes no sound before it renders', async () => {
    const source = { title: 'Song', master: 0.7, channels: [{ ...channel, muted: true }] };
    await expect(
      renderWav({ kind: 'mix' }, { ...source, song: song([track('a')]) }),
    ).rejects.toThrow('no track of the song makes a sound');
    await expect(
      renderWav({ kind: 'stems', mode: 'raw' }, { ...source, song: song([track('a')]) }),
    ).rejects.toThrow(WavExportError);
    await expect(
      renderWav({ kind: 'mix' }, { ...source, song: { ...song([track('a')]), duration: 0 } }),
    ).rejects.toThrow('empty');
  });
});

describe('WAV export of groups', () => {
  const bus = (changes: Partial<ProjectGroup> = {}): ProjectGroup => ({
    id: 'bus',
    name: 'Bass',
    muted: false,
    solo: false,
    gain: 0.8,
    pan: 0,
    ...changes,
  });
  const grouped: Channel = { ...worn, groupId: 'bus' };
  const tracks = ['sub', 'top', 'keys', 'kick'].map((id) => track(id));
  const channels = [grouped, { ...channel, groupId: 'bus' }, channel, channel];
  const duck = (sidechainTrackId: string) =>
    ({ ...newEffect('compressor', `duck-${sidechainTrackId}`), sidechainTrackId }) as ChannelEffect;
  const ids = (plan: { song: CompiledArrangement }) => plan.song.tracks.map(({ id }) => id);
  const names = (plans: { name: string }[]) => plans.map(({ name }) => name);

  it('keeps the groups in the mix, with their mute and solo resolved', () => {
    const mix = mixPlan(song(tracks), channels, [bus()]);
    expect(mix.channels).toEqual(channels);
    expect(mix.groups).toEqual([bus()]);

    const muted = mixPlan(song(tracks), channels, [bus({ muted: true })]);
    expect(ids(muted)).toEqual(['keys', 'kick']);
    expect(muted.groups).toEqual([]);

    const solo = mixPlan(song(tracks), channels, [bus({ solo: true })]);
    expect(ids(solo)).toEqual(['sub', 'top']);
    expect(solo.groups).toEqual([bus()]);

    // A track that plays solo is heard through its group.
    const one = [{ ...grouped, solo: true }, ...channels.slice(1)];
    const alone = mixPlan(song(tracks), one, [bus()]);
    expect(ids(alone)).toEqual(['sub']);
    expect(alone.channels).toEqual([grouped]);
    expect(alone.groups).toEqual([bus()]);

    // A group whose fader is down, and no lane opens it
    expect(ids(mixPlan(song(tracks), channels, [bus({ gain: 0 })]))).toEqual(['keys', 'kick']);
  });

  it('saves the tracks without the group, and the group in a file of its own', () => {
    const effects = [delay as ChannelEffect];
    const plans = stemPlans(song(tracks), channels, 'mixed', [bus({ effects })]);
    expect(names(plans)).toEqual(['sub', 'top', 'keys', 'kick', 'Bass (group)']);
    const [sub, , , , group] = plans;
    expect(sub.channels).toEqual([worn]);
    expect(sub.groups).toEqual([]);
    expect(ids(group)).toEqual(['sub', 'top']);
    expect(group.channels).toEqual(channels.slice(0, 2));
    expect(group.groups).toEqual([bus({ effects })]);
    expect(group.tap).toEqual({ group: 'bus' });

    const dry = stemPlans(song(tracks), channels, 'dry', [bus({ effects })]).at(-1)!;
    expect(dry.channels[0].effects).toEqual([]);
    expect(dry.groups).toEqual([bus({ effects: [] })]);

    expect(names(stemPlans(song(tracks), channels, 'raw', [bus()]))).toEqual([
      'sub',
      'top',
      'keys',
      'kick',
    ]);
    // The pattern of a track in a group is the instrument alone too.
    expect(patternPlan(song(tracks), channels, 0, 'x').channels[0].groupId).toBeUndefined();
  });

  it('saves one track or one group of the song as it is among the others', () => {
    const only = (id: string) => stemPlans(song(tracks), channels, 'mixed', [bus()], id);
    const all = stemPlans(song(tracks), channels, 'mixed', [bus()]);
    expect(only('top')).toEqual([all[1]]);
    expect(only('bus')).toEqual([all[4]]);
    expect(only('gone')).toEqual([]);
  });

  it('plays a group that only a compressor hears, muted and with all that it hears itself', () => {
    const listening = [
      { ...grouped, effects: [duck('kick')] },
      { ...channel, groupId: 'bus', muted: true },
      { ...channel, effects: [duck('bus')] },
      channel,
    ];
    const group = bus({ effects: [duck('keys')], gain: 0.4 });
    const keys = stemPlans(song(tracks), listening, 'mixed', [group]).find(
      ({ name }) => name === 'keys',
    )!;
    // The kick turns the sub down, and the group is heard with that.
    expect(ids(keys)).toEqual(['sub', 'keys', 'kick']);
    expect(keys.channels[0]).toEqual(listening[0]);
    expect(keys.channels[2]).toEqual({ ...channel, muted: true, effects: [] });
    expect(keys.groups).toEqual([{ ...group, muted: true, effects: [] }]);
    expect(keys.tap).toEqual({ track: 1, raw: false });

    // The same where the group is muted in the mixer. Its tracks still play into it.
    const mix = mixPlan(song(tracks), listening, [{ ...group, muted: true }]);
    expect(ids(mix)).toEqual(['sub', 'keys', 'kick']);
    expect(mix.groups).toEqual([{ ...group, muted: true, effects: [] }]);
    expect(mix.channels[0]).toEqual(listening[0]);
  });

  it('counts the delay of a group behind that of its latest track', () => {
    const vocal = newEffect('vocal', 'voice');
    const late = vocalLatency(WAV_RATE);
    const sung = [{ ...grouped, effects: [vocal] }, ...channels.slice(1)];
    const group = bus({ effects: [{ ...vocal, id: 'both' }] });
    expect(lateFrames(mixPlan(song(tracks), sung, [group]))).toBe(
      limiterLatency(WAV_RATE) + 2 * late,
    );
    expect(stemPlans(song(tracks), sung, 'mixed', [group]).map(lateFrames)).toEqual([
      late,
      0,
      0,
      0,
      2 * late,
    ]);
    expect(stemPlans(song(tracks), sung, 'dry', [group]).map(lateFrames)).toEqual([0, 0, 0, 0, 0]);
  });

  it('misses no recording of a muted group, unless a compressor hears it', () => {
    const clip = { id: 'c', audioId: 'take', tick: 0, duration: 480, offset: 0 };
    const recorded = [{ ...track('sub', []), audio: [clip] }, ...tracks.slice(1)];
    const missing = (channels: Channel[]) =>
      missingRecordings({
        title: 'Song',
        song: song(recorded),
        channels,
        groups: [bus({ muted: true })],
        master: 1,
        audio: new Map(),
      });
    expect(missing(channels)).toBe(0);
    const heard = [...channels.slice(0, 2), { ...channel, effects: [duck('bus')] }, channel];
    expect(missing(heard)).toBe(1);
  });
});

describe('offline render in steps', () => {
  /** An offline context that stops where it was asked to and goes on when it is resumed */
  function context(seconds: number) {
    const stops = new Map<number, () => void>();
    let finish: (buffer: AudioBuffer) => void = () => {};
    let time = 0;
    const buffer = {} as AudioBuffer;
    const run = () => {
      const next = [...stops.keys()].filter((stop) => stop > time).sort((a, b) => a - b)[0];
      if (next === undefined) return finish(buffer);
      time = next;
      stops.get(next)!();
    };
    return {
      buffer,
      now: () => time,
      clock: {
        length: seconds * 48_000,
        sampleRate: 48_000,
        suspend: (at: number) => new Promise<void>((resolve) => stops.set(at, resolve)),
        resume: () => Promise.resolve().then(run),
        startRendering: () =>
          new Promise<AudioBuffer>((resolve) => {
            finish = resolve;
            run();
          }),
      },
    };
  }

  it('queues two seconds ahead at every second of the context', async () => {
    const { clock, buffer, now } = context(4.5);
    const queued: [number, number][] = [];
    const progress = vi.fn();
    const queue = (horizon: number) => void queued.push([now(), horizon]);
    const result = await renderInSteps(clock, queue, { progress });
    expect(result).toBe(buffer);
    expect(queued).toEqual([
      [0, 2],
      [1, 3],
      [2, 4],
      [3, 5],
      [4, 6],
    ]);
    expect(progress.mock.calls.map(([done]) => done)).toEqual([1, 2, 3, 4].map((s) => s / 4.5));
  });

  it.each([
    ['stops', true],
    ['cannot stop', false],
  ])('renders nothing before the notes have arrived, where a context %s', async (_name, stops) => {
    const { clock, now } = context(3);
    const order: string[] = [];
    const startRendering = () => {
      order.push('start');
      return clock.startRendering();
    };
    const resume = () => {
      order.push(`resume ${now()}`);
      return clock.resume();
    };
    const queue = async () => {
      order.push(`queue ${now()}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
      order.push(`arrived ${now()}`);
    };
    await renderInSteps(
      { ...clock, startRendering, resume, ...(!stops && { suspend: undefined }) },
      queue,
    );
    expect(order).toEqual([
      'queue 0',
      'arrived 0',
      'start',
      ...(stops
        ? [1, 2].flatMap((time) => [`queue ${time}`, `arrived ${time}`, `resume ${time}`])
        : []),
    ]);
  });

  it('starts no render that was cancelled while the notes travelled', async () => {
    const { clock } = context(3);
    const startRendering = vi.fn(clock.startRendering);
    const controller = new AbortController();
    const queue = async () => controller.abort();
    await expect(
      renderInSteps({ ...clock, startRendering }, queue, { signal: controller.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(startRendering).not.toHaveBeenCalled();
  });

  it('gives up on an instrument that does not answer', async () => {
    expect(await inTime(Promise.resolve(), 0.01)).toBe(true);
    expect(await inTime(new Promise(() => {}), 0.01)).toBe(false);
    await expect(inTime(Promise.reject(new Error('gone')), 0.01)).rejects.toThrow('gone');
  });

  it('queues everything at once where a context cannot stop', async () => {
    const { clock, buffer } = context(4);
    const queue = vi.fn();
    const result = await renderInSteps({ ...clock, suspend: undefined }, queue);
    expect(result).toBe(buffer);
    expect(queue.mock.calls).toEqual([[Infinity]]);
  });

  it('silences a cancelled render, lets it end and reports the cancel', async () => {
    const { clock, now } = context(6);
    const controller = new AbortController();
    const cancel = vi.fn();
    const queued: number[] = [];
    const render = renderInSteps(
      clock,
      (horizon) => {
        queued.push(horizon);
        if (now() === 2) controller.abort();
      },
      { signal: controller.signal },
      cancel,
    );
    await expect(render).rejects.toMatchObject({ name: 'AbortError' });
    expect(queued).toEqual([2, 3, 4]);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(now()).toBe(5);
  });

  it('ends the render and passes on a failure of the queue', async () => {
    const { clock, now } = context(6);
    const failure = new WavExportError('Too many notes');
    const render = renderInSteps(clock, () => {
      if (now() === 1) throw failure;
    });
    await expect(render).rejects.toBe(failure);
    expect(now()).toBe(5);
  });
});

describe('WAV export files', () => {
  it('ends a sound behind its last frame that is louder than silence', () => {
    const left = new Float32Array(1000);
    const right = new Float32Array(1000);
    expect(soundingFrames([left, right])).toBe(0);
    left[99] = 0.5;
    right[399] = -0.001;
    right[700] = 0.00005;
    left[800] = Number.NaN;
    expect(soundingFrames([left, right])).toBe(400);
    expect(soundingFrames([right, left])).toBe(400);
    // A tenth of a second stays behind the sound, and the song is never cut.
    expect(endFrame(400, 300, 1000, 1000)).toBe(500);
    expect(endFrame(400, 800, 1000, 1000)).toBe(800);
    expect(endFrame(950, 300, 1000, 1000)).toBe(1000);
    expect(endFrame(0, 300, 1000, 1000)).toBe(300);
  });

  it('fades a sound that is cut before it has ended, and leaves others as they are', () => {
    const ended = Float32Array.from({ length: 200 }, (_, index) => (index < 100 ? 1 : 0));
    expect([...cutSound([ended], 150, 1000)[0]]).toEqual([...ended.subarray(0, 150)]);
    const ringing = new Float32Array(200).fill(1);
    const [cut] = cutSound([ringing], 150, 1000);
    expect(cut).toHaveLength(150);
    // The last 50 ms fall to silence.
    expect(cut[99]).toBe(1);
    expect(cut[100]).toBeCloseTo(49 / 50);
    expect(cut[149]).toBe(0);
    expect(cut.every((sample, index) => index === 0 || sample <= cut[index - 1])).toBe(true);
  });

  it('measures the loudness and the true peak of a mix in parts, and stops when cancelled', async () => {
    // Two seconds whose peaks fall between the samples, so that the parts must agree on them
    const wave = (hz: number, level: number) =>
      Float32Array.from(
        { length: 96_000 },
        (_, frame) => level * Math.sin((2 * Math.PI * hz * frame) / 48_000 + 0.7),
      );
    const mix = [wave(12_000, 0.5), wave(997, 0.25)];
    const measured = await measureMix(mix);
    expect(measured.integrated).toBe(measureLoudness(mix, 48_000).integrated);
    expect(measured.truePeak).toBe(measurePeaks(mix).truePeak);
    expect(measured.truePeak).toBeGreaterThan(measurePeaks(mix).sample);
    expect(await measureMix([new Float32Array(48_000)])).toEqual({
      integrated: -Infinity,
      truePeak: -Infinity,
    });
    const cancelled = new AbortController();
    cancelled.abort();
    await expect(measureMix(mix, cancelled.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('names the file of a track so that every system takes it', () => {
    expect(fileName('Bass / lead: "A"', 'Track')).toBe('Bass - lead- -A');
    expect(fileName('  ..hidden.  ', 'Track')).toBe('hidden');
    expect(fileName('Sähkö ♫', 'Track')).toBe('Sähkö ♫');
    expect(fileName('???', 'Track')).toBe('Track');
  });

  it('writes float samples that keep what is louder than full scale', () => {
    const left = Float32Array.from([0, 0.5, -1.5]);
    const right = Float32Array.from([1, Number.NaN, 2]);
    const view = new DataView(encodeWav([left, right], 48_000, 'float32'));
    const text = (offset: number) =>
      String.fromCharCode(...[0, 1, 2, 3].map((index) => view.getUint8(offset + index)));
    expect([text(0), text(8), text(12), text(38), text(50)]).toEqual([
      'RIFF',
      'WAVE',
      'fmt ',
      'fact',
      'data',
    ]);
    expect(view.byteLength).toBe(58 + 3 * 2 * 4);
    expect(view.getUint32(4, true)).toBe(view.byteLength - 8);
    // IEEE float, with the longer format chunk and the frame count that such a file has.
    expect(view.getUint32(16, true)).toBe(18);
    expect(view.getUint16(20, true)).toBe(3);
    expect(view.getUint16(22, true)).toBe(2);
    expect(view.getUint32(24, true)).toBe(48_000);
    expect(view.getUint32(28, true)).toBe(48_000 * 8);
    expect(view.getUint16(32, true)).toBe(8);
    expect(view.getUint16(34, true)).toBe(32);
    expect(view.getUint16(36, true)).toBe(0);
    expect(view.getUint32(46, true)).toBe(3);
    expect(view.getUint32(54, true)).toBe(24);
    const samples = Array.from({ length: 6 }, (_, index) => view.getFloat32(58 + index * 4, true));
    expect(samples).toEqual([0, 1, 0.5, 0, -1.5, 2]);
  });
});
