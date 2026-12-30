import { describe, expect, it } from 'vitest';
import type { CompiledArrangement } from '../../shared/project.js';
import {
  AudioClipPlayer,
  clipLevels,
  clipSignature,
  clipStarts,
  levelBetween,
  playedClips,
} from './clip-player.js';
import type { ClipTiming, PlayedClip } from './clip-player.js';

/** 120 BPM at 480 PPQ: 960 ticks a second */
const secondsPerTick = 1 / 960;
const BAR = 1920;
const clip = (patch: Partial<PlayedClip> = {}): PlayedClip => ({
  id: 'clip',
  audioId: 'take',
  track: 1,
  trackId: 'voice',
  tick: BAR,
  duration: 2 * BAR,
  offset: 0.5,
  ...patch,
});
const song = (start: number, end: number, loop: boolean, anchor = 10): ClipTiming => ({
  anchor,
  length: (end - start) * secondsPerTick,
  range: { start, end },
  secondsPerTick,
  lastCycle: loop ? Infinity : 0,
});
const near = (start: { when: number; offset: number; duration: number }) => ({
  when: Number(start.when.toFixed(6)),
  offset: Number(start.offset.toFixed(6)),
  duration: Number(start.duration.toFixed(6)),
});

describe('when the clips of an audio track start', () => {
  it('starts a clip at its tick, from its place in the recording', () => {
    const whole = song(0, 8 * BAR, false);
    // Nothing is due before the clip comes into the window.
    expect(clipStarts([clip()], whole, 10, 10.12)).toEqual([]);
    const [start] = clipStarts([clip()], whole, 11.95, 12.07);
    expect(near(start)).toEqual({ when: 12, offset: 0.5, duration: 4 });
    expect(start.cycle).toBe(0);
    // The same clip in the same pass has the same key however often it is asked for.
    expect(clipStarts([clip()], whole, 12.03, 12.15)[0].key).toBe(start.key);
  });

  it('starts inside a clip as far into the recording as the song has got', () => {
    // The song began at 10, the clip at 12. A start at 13 is one second into the clip.
    const [start] = clipStarts([clip()], song(0, 8 * BAR, false), 13, 13.12);
    expect(near(start)).toEqual({ when: 13, offset: 1.5, duration: 3 });
    // A song that begins at bar 3: the anchor lies before now, and the clip is half over.
    const seeked = song(0, 8 * BAR, false, 20 - (2 * BAR) / 960);
    const [late] = clipStarts([clip()], seeked, 20, 20.12);
    expect(near(late)).toEqual({ when: 20, offset: 2.5, duration: 2 });
    // After its end the clip is over.
    expect(clipStarts([clip()], song(0, 8 * BAR, false), 16, 16.12)).toEqual([]);
  });

  it('cuts a clip to the played range and starts it again on every pass of a loop', () => {
    // The loop plays bars 3 and 4, where the clip is half over at the start and ends a bar in.
    const loop = song(2 * BAR, 4 * BAR, true);
    const [first] = clipStarts([clip()], loop, 9.95, 10.07);
    expect(near(first)).toEqual({ when: 10, offset: 2.5, duration: 2 });
    expect(first.cycle).toBe(0);
    // The pass is four seconds long. The next pass starts the clip again from the same place.
    const [second] = clipStarts([clip()], loop, 13.95, 14.07);
    expect(near(second)).toEqual({ when: 14, offset: 2.5, duration: 2 });
    expect(second.cycle).toBe(1);
    expect(second.key).not.toBe(first.key);
    // In the bar after the clip nothing starts.
    expect(clipStarts([clip()], loop, 12.5, 12.62)).toEqual([]);

    // A clip that crosses the end of the loop is cut there, and one outside never plays.
    const crossing = clip({ tick: 3 * BAR, duration: 4 * BAR, offset: 0 });
    const [cut] = clipStarts([crossing], loop, 11.95, 12.07);
    expect(near(cut)).toEqual({ when: 12, offset: 0, duration: 2 });
    expect(clipStarts([clip({ tick: 6 * BAR })], loop, 9.95, 30)).toEqual([]);
  });

  it('plays only the first pass without a loop, and several passes of a long window', () => {
    const once = song(2 * BAR, 4 * BAR, false);
    expect(clipStarts([clip()], once, 13.95, 14.07)).toEqual([]);
    // A hidden page schedules a second and a half ahead, over the end of a short loop.
    const short = song(BAR, 1.5 * BAR, true);
    const starts = clipStarts([clip()], short, 10, 11.5);
    expect(starts.map(({ cycle }) => cycle)).toEqual([0, 1]);
    expect(starts.map(near)).toEqual([
      { when: 10, offset: 0.5, duration: 1 },
      { when: 11, offset: 0.5, duration: 1 },
    ]);
  });

  it('follows a new range from the place of the song, as after a change of the loop', () => {
    // The transport keeps the place: bar 3.5 plays now, and the range became bars 3 to 6.
    const now = 50;
    const range = song(2 * BAR, 6 * BAR, true, now - (BAR / 2) * secondsPerTick);
    const [start] = clipStarts([clip()], range, now, now + 0.12);
    // The clip started at bar 2 with half a second left out: bar 3.5 is 3 seconds into it.
    expect(near(start)).toEqual({ when: 50, offset: 3.5, duration: 1 });
  });
});

describe('the level of a clip that plays', () => {
  const faded = clip({ gain: 0.5, fadeIn: BAR / 2, fadeOut: BAR, fadeEnd: 2 * BAR });
  const levels = (start: ReturnType<typeof clipStarts>[number]) =>
    clipLevels(start, start.duration, secondsPerTick);
  /** What the clip should have at a time of the song, by its own fades alone */
  const ideal = (seconds: number) =>
    0.5 * Math.max(0, Math.min(1, (seconds - 2) / 1, (6 - seconds) / 2));

  it('is the short fade at both ends for a clip without gain and fades, as before', () => {
    const [start] = clipStarts([clip()], song(0, 8 * BAR, false), 11.95, 12.07);
    expect(levels(start)).toEqual([
      { time: 0, level: 0 },
      { time: 0.004, level: 1 },
      { time: 4 - 0.004, level: 1 },
      { time: 4, level: 0 },
    ]);
  });

  it('follows the fades to their corners', () => {
    const [start] = clipStarts([faded], song(0, 8 * BAR, false), 11.95, 12.07);
    const points = levels(start);
    expect(points.map(({ time }) => Number(time.toFixed(6)))).toEqual([0, 0.004, 1, 2, 3.996, 4]);
    for (const time of [0.1, 0.5, 1, 1.5, 2, 3, 3.9])
      expect(levelBetween(points, time)).toBeCloseTo(ideal(2 + time), 9);
  });

  it('has the same level at a place of the song after a seek and in every pass of a loop', () => {
    const from = (seconds: number) => song(0, 8 * BAR, false, 10 - seconds);
    for (const seconds of [2.3, 3.5, 5.2]) {
      const [start] = clipStarts([faded], from(seconds), 10, 10.12);
      const points = levels(start);
      // It starts from silence and is in place after four milliseconds.
      expect(points[0].level).toBe(0);
      for (let at = seconds + 0.004; at < 5.99; at += 0.0371)
        expect(levelBetween(points, at - seconds)).toBeCloseTo(ideal(at), 6);
    }
    // The loop begins inside the fade-in and ends inside the fade-out.
    const loop = song(1.25 * BAR, 2.75 * BAR, true);
    const passes = [
      clipStarts([faded], loop, 9.95, 10.07)[0],
      clipStarts([faded], loop, 12.95, 13.07).at(-1)!,
    ];
    expect(passes.map(({ cycle }) => cycle)).toEqual([0, 1]);
    for (const pass of passes) {
      const points = levels(pass);
      for (const time of [0.004, 0.3, 0.5, 1, 1.5, 2, 2.9])
        expect(levelBetween(points, time)).toBeCloseTo(ideal(2.5 + time), 6);
      expect(points.at(-1)).toEqual({ time: pass.duration, level: 0 });
    }
  });

  /** An AudioParam that knows its value, as the Web Audio specification computes it */
  class Param {
    /** What it is before its first event */
    value = 1;
    events: { type: 'set' | 'ramp' | 'target'; value: number; time: number }[] = [];
    setValueAtTime(value: number, time: number) {
      this.events.push({ type: 'set', value, time });
    }
    linearRampToValueAtTime(value: number, time: number) {
      this.events.push({ type: 'ramp', value, time });
    }
    setTargetAtTime(value: number, time: number) {
      this.events.push({ type: 'target', value, time });
    }
    cancelScheduledValues(from: number) {
      this.events = this.events.filter(({ time }) => time < from);
    }
    at(time: number) {
      let { value } = this;
      let since = 0;
      for (const [index, event] of this.events.entries()) {
        if (event.time > time) {
          if (event.type === 'ramp')
            value += ((event.value - value) * (time - since)) / (event.time - since);
          break;
        }
        if (event.type === 'target') {
          const until = Math.min(time, this.events[index + 1]?.time ?? time);
          value = event.value + (value - event.value) * Math.exp((event.time - until) / 0.003);
        } else value = event.value;
        since = event.time;
      }
      return value;
    }
    /** The largest change within a tenth of a millisecond. What was before is already played. */
    jump(from: number, to: number) {
      let largest = 0;
      for (let time = from; time < to; time += 0.0001)
        largest = Math.max(largest, Math.abs(this.at(time + 0.0001) - this.at(time)));
      return largest;
    }
  }
  const arrangement = (patch: Partial<PlayedClip> = {}) => {
    const { id, audioId, tick, duration, offset, gain, fadeIn, fadeOut, fadeEnd } = {
      ...faded,
      ...patch,
    };
    const audio = { id, audioId, tick, duration, offset, gain, fadeIn, fadeOut, fadeEnd };
    return {
      title: 'Song',
      bpm: 120,
      ppq: 480,
      duration: 8 * BAR,
      sections: [],
      tracks: [{ id: 'voice', name: 'Voice', channel: 3, notes: [], audio: [audio] }],
    } as CompiledArrangement;
  };
  function playing(at: number) {
    const params: Param[] = [];
    const stops: number[] = [];
    const context = {
      currentTime: at,
      createGain: () => {
        const gain = new Param();
        params.push(gain);
        return { gain, connect: () => undefined, disconnect: () => undefined };
      },
      createBufferSource: () => ({
        connect: <T>(node: T) => node,
        start: () => undefined,
        stop: (when = 0) => stops.push(when),
      }),
    };
    const player = new AudioClipPlayer(
      context as unknown as BaseAudioContext,
      () => ({}) as AudioNode,
    );
    const buffers = new Map([['take', { duration: 60 } as AudioBuffer]]);
    player.update(arrangement(), buffers);
    player.pump(song(0, 8 * BAR, false), at, at + 0.12);
    return { params, stops, context, player, buffers };
  }

  it('does not jump when a clip is stopped in the middle of a fade', () => {
    for (const at of [12.5, 15.2]) {
      const { params, player, context } = playing(11.95);
      expect(params[0].at(at)).toBeCloseTo(ideal(at - 10), 6);
      context.currentTime = at;
      player.reset(at);
      expect(params[0].at(at)).toBeCloseTo(ideal(at - 10), 6);
      expect(params[0].jump(at, at + 0.02)).toBeLessThan(0.02);
      expect(params[0].at(at + 0.02)).toBeLessThan(0.001);
    }
  });

  it('takes a new gain and new fades while it plays, without starting again', () => {
    const { params, stops, context, player, buffers } = playing(11.95);
    // Silent before the start, so that no sample slips through at full level.
    expect(params[0].at(11.99)).toBe(0);
    context.currentTime = 12.5;
    const next = { gain: 1, fadeIn: BAR, fadeOut: undefined, fadeEnd: undefined };
    player.update(arrangement(next), buffers);
    player.pump(song(0, 8 * BAR, false), 12.5, 12.62);
    expect(params).toHaveLength(1);
    expect(stops).toEqual([]);
    expect(params[0].jump(12.5, 12.7)).toBeLessThan(0.01);
    expect(params[0].at(13)).toBeCloseTo(0.5, 6);
    expect(params[0].at(15)).toBe(1);
    // A second change right after the first goes on from the level that sounds.
    context.currentTime = 12.505;
    player.update(arrangement({ gain: 2 }), buffers);
    expect(params[0].jump(12.505, 12.7)).toBeLessThan(0.02);
    expect(params[0].at(13.5)).toBeCloseTo(2, 6);

    // A clip that has not begun takes them from its start.
    const waiting = playing(11.95);
    waiting.player.update(arrangement(next), waiting.buffers);
    expect(waiting.params[0].at(12)).toBe(0);
    expect(waiting.params[0].at(13)).toBeCloseTo(0.5, 6);
    expect(waiting.params[0].at(15)).toBe(1);
  });
});

describe('the clips of a compiled song', () => {
  const compiled: CompiledArrangement = {
    title: 'Song',
    bpm: 120,
    ppq: 480,
    duration: 8 * BAR,
    sections: [],
    tracks: [
      { id: 'drums', name: 'Drums', channel: 9, notes: [] },
      {
        id: 'voice',
        name: 'Voice',
        channel: 3,
        notes: [],
        audio: [{ id: 'clip', audioId: 'take', tick: BAR, duration: 2 * BAR, offset: 0.5 }],
      },
    ],
  };

  it('knows the bus of each clip, and tells a changed clip from the same one', () => {
    expect(playedClips(compiled)).toEqual([clip()]);
    expect(clipSignature(clip())).toBe(clipSignature(clip({ track: 0 })));
    for (const patch of [{ tick: 0 }, { duration: 1 }, { offset: 0 }, { trackId: 'other' }])
      expect(clipSignature(clip(patch))).not.toBe(clipSignature(clip()));
  });

  it('starts each clip once, into the bus of its track, and again after a reset', () => {
    const started: { when: number; offset: number; duration: number; into: string }[] = [];
    const stopped: number[] = [];
    let into = '';
    const param = () => ({
      setValueAtTime: () => undefined,
      linearRampToValueAtTime: () => undefined,
      cancelScheduledValues: () => undefined,
      setTargetAtTime: () => undefined,
    });
    const context = {
      currentTime: 11.95,
      createGain: () => ({
        gain: param(),
        connect: (node: string) => {
          into = node;
        },
        disconnect: () => undefined,
      }),
      createBufferSource: () => ({
        buffer: null,
        onended: null,
        connect: <T>(node: T) => node,
        start: (when: number, offset: number, duration: number) =>
          started.push({ ...near({ when, offset, duration }), into }),
        stop: (when = 0) => stopped.push(when),
      }),
    };
    const player = new AudioClipPlayer(context as unknown as BaseAudioContext, (track) =>
      track === 1 ? ('bus 1' as unknown as AudioNode) : undefined,
    );
    const timing = song(0, 8 * BAR, false);
    // Without its recording a clip does not start.
    player.update(compiled);
    player.pump(timing, 11.95, 12.07);
    expect(started).toEqual([]);

    // The recording has three seconds of sound, half a second of which the clip leaves out.
    const buffers = new Map([['take', { duration: 3 } as AudioBuffer]]);
    player.update(compiled, buffers);
    player.pump(timing, 11.95, 12.07);
    player.pump(timing, 11.98, 12.1);
    expect(started).toEqual([{ when: 12, offset: 0.5, duration: 2.5, into: 'bus 1' }]);

    // A jump forgets what was started. The next pump starts from the place of the song.
    context.currentTime = 13;
    player.reset(13);
    expect(stopped).toHaveLength(1);
    player.pump(timing, 13, 13.12);
    expect(started.at(-1)).toEqual({ when: 13.005, offset: 1.505, duration: 1.495, into: 'bus 1' });

    // A clip that moved fades out and starts at its new place.
    const moved = {
      ...compiled,
      tracks: [
        compiled.tracks[0],
        { ...compiled.tracks[1], audio: [{ ...compiled.tracks[1].audio![0], tick: 0 }] },
      ],
    };
    player.update(moved, buffers);
    expect(stopped).toHaveLength(2);
    player.pump(timing, 13, 13.12);
    // Three seconds after its start, half a second in: the recording has ended.
    expect(started).toHaveLength(2);
    player.stop();
  });
});
