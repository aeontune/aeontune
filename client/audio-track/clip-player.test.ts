import { describe, expect, it } from 'vitest';
import type { CompiledArrangement } from '../../shared/project.js';
import { AudioClipPlayer, clipSignature, clipStarts, playedClips } from './clip-player.js';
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
