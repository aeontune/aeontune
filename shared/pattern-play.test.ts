import { describe, expect, it, vi } from 'vitest';
import { PatternPlay, UNCHANGED } from './pattern-play.js';

const PPQ = 480;
const BAR = PPQ * 4;
/** The first tick of a bar, counted from 1 */
const bar = (number: number) => (number - 1) * BAR;

const lengths: Record<string, number> = {
  one: BAR,
  three: 3 * BAR,
  four: 4 * BAR,
  five: 5 * BAR,
  seven: 7 * BAR,
  eight: 8 * BAR,
  odd: 1_001,
  other: 2 * BAR,
};
const make = (sizes = lengths) => new PatternPlay(PPQ, (id) => sizes[id]);

/** The ticks at which the cycles of a track begin */
const starts = (play: PatternPlay, track: string, from: number, to: number) =>
  [...play.parts(track, from, to)].filter((part) => part.from === 0).map(({ base }) => base);

describe('patterns that are launched live', () => {
  it('counts every pattern from its own launch', () => {
    const play = make();
    for (const id of ['one', 'three', 'four', 'eight']) play.launch(id, id, 0);
    const local = (id: string) => Math.floor(play.state(id, bar(5)).playing!.position / BAR) + 1;
    expect(['one', 'three', 'four', 'eight'].map(local)).toEqual([1, 2, 1, 5]);
  });

  it('runs lengths without a common part for many cycles in any stretches', () => {
    const play = make();
    for (const id of ['three', 'five', 'seven', 'odd']) play.launch(id, id, 0);
    const end = 200 * BAR;
    for (const id of ['three', 'five', 'seven', 'odd']) {
      const heard: number[] = [];
      let next = 0;
      let covered = 0;
      for (let tick = 0; tick < end; tick += 347) {
        for (const part of play.parts(id, tick, Math.min(end, tick + 347))) {
          expect(part.base + part.from).toBe(next);
          next = part.base + part.to;
          covered += part.to - part.from;
          if (part.from === 0) heard.push(part.base);
        }
      }
      expect(covered).toBe(end);
      expect(heard).toEqual(
        Array.from({ length: Math.ceil(end / lengths[id]) }, (_, cycle) => cycle * lengths[id]),
      );
    }
  });

  it('switches each track at the end of its own cycle', () => {
    const play = make();
    play.launch('a', 'three', 0);
    play.launch('b', 'four', 0);
    const during = bar(2) + 100;
    expect(play.launch('a', 'other', during)).toBe(bar(4));
    expect(play.launch('b', 'other', during)).toBe(bar(5));
    expect(play.state('a', bar(4) - 1)).toEqual({
      playing: { slot: 'three', position: 3 * BAR - 1, length: 3 * BAR },
      next: { slot: 'other', at: bar(4) },
    });
    expect(play.state('a', bar(4))).toEqual({
      playing: { slot: 'other', position: 0, length: 2 * BAR },
    });
    expect([...play.parts('b', bar(4), bar(6))]).toEqual([
      { patternId: 'four', base: 0, from: 3 * BAR, to: 4 * BAR },
      { patternId: 'other', base: bar(5), from: 0, to: BAR },
    ]);
  });

  it('replaces one part of 3, 5 and 7 bars without resetting the others', () => {
    const play = make();
    for (const id of ['three', 'five', 'seven']) play.launch(id, id, 0);
    const before = starts(play, 'seven', 0, bar(100));
    play.launch('five', 'four', bar(52) + 7);
    expect(starts(play, 'seven', 0, bar(100))).toEqual(before);
    expect(starts(play, 'five', bar(46), bar(66))).toEqual([
      bar(46),
      bar(51),
      ...[56, 60, 64].map(bar),
    ]);
  });

  it('plays Empty as a silent loop of one bar', () => {
    const play = make();
    play.launch('a', 'four', 0);
    expect(play.launch('a', null, bar(3))).toBe(bar(5));
    expect(starts(play, 'a', 0, bar(20))).toEqual([0]);
    for (const number of [5, 6])
      expect(play.state('a', bar(number) + 10).playing).toEqual({
        slot: null,
        position: 10,
        length: BAR,
      });
    expect(play.launch('a', 'three', bar(6) + 900)).toBe(bar(7));
    expect(starts(play, 'a', bar(5), bar(11))).toEqual([bar(7), bar(10)]);
  });

  it('launches on the next bar where nothing plays', () => {
    const play = make();
    expect(play.launch('a', 'three', bar(3) + 1)).toBe(bar(4));
    expect(play.state('a', bar(3) + 2)).toEqual({ next: { slot: 'three', at: bar(4) } });
    expect(play.launch('b', 'three', bar(3))).toBe(bar(3));
    play.stop('b');
    expect(play.launch('b', 'four', bar(3) + 1)).toBe(bar(4));
  });

  it('replaces and takes back what waits', () => {
    const play = make();
    play.launch('a', 'four', 0);
    play.launch('a', 'three', 100);
    expect(play.launch('a', 'three', 200)).toBe(UNCHANGED);
    expect(play.launch('a', null, 200)).toBe(bar(5));
    expect(play.state('a', 200).next).toEqual({ slot: null, at: bar(5) });
    expect(play.cancel('a', 300)).toBe(bar(5));
    expect(play.cancel('a', 300)).toBe(UNCHANGED);
    expect(starts(play, 'a', 0, bar(10))).toEqual([bar(1), bar(5), bar(9)]);
    // To choose what plays is the same as to take back what waits.
    play.launch('a', 'three', 400);
    expect(play.launch('a', 'four', 500)).toBe(bar(5));
    expect(play.state('a', 500).next).toBeUndefined();
  });

  it('leaves a switch alone that comes too soon to change', () => {
    const play = make();
    play.launch('a', 'four', 0);
    play.launch('a', 'three', 100);
    // The notes of the first ticks are out, so the choice follows the pattern that begins now.
    expect(play.launch('a', 'one', bar(5) + 1)).toBe(bar(8));
    expect(play.cancel('a', bar(5) + 1)).toBe(bar(8));
    expect(play.state('a', bar(5) - 1).next).toEqual({ slot: 'three', at: bar(5) });
  });

  it('stages choices before the first tick and forgets them together', () => {
    const play = make();
    const heard = vi.fn();
    play.subscribe(heard);
    play.launch('a', 'four', 0);
    play.launch('a', 'three', 0);
    play.launch('b', null, 0);
    expect(play.state('a', -1)).toEqual({ next: { slot: 'three', at: 0 } });
    expect(play.active).toBe(true);
    play.cancel('b', 0);
    play.stopAll();
    expect(play.active).toBe(false);
    expect(heard).toHaveBeenCalledTimes(5);
    expect(play.version()).toBe(5);
  });

  it('follows patterns that change their length or go away', () => {
    const sizes: Record<string, number> = { ...lengths };
    const play = make(sizes);
    const tracks = new Set(['a', 'b']);
    play.launch('a', 'four', 0);
    play.launch('b', 'three', 0);
    play.launch('c', 'one', 0);
    play.launch('a', 'one', bar(6));
    sizes.four = 2 * BAR;
    delete sizes.three;
    play.refresh(tracks, bar(6));
    expect(play.state('a', bar(6))).toEqual({
      playing: { slot: 'four', position: BAR, length: 2 * BAR },
      next: { slot: 'one', at: bar(7) },
    });
    expect(play.state('b', bar(6)).playing).toMatchObject({ slot: null, length: BAR });
    expect(play.state('c', bar(6))).toEqual({});
  });

  it('forgets launches that ended and keeps what plays', () => {
    const play = make();
    play.launch('a', 'one', 0);
    play.launch('a', 'three', 10);
    play.prune(bar(3) - 1);
    expect(play.state('a', 10).playing?.slot).toBe('one');
    play.prune(bar(3));
    expect(play.state('a', 10).playing).toBeUndefined();
    expect(play.state('a', bar(3)).playing?.slot).toBe('three');
  });
});
