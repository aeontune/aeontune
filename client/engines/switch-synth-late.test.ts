import { expect, it } from 'vitest';
import { SwitchSynth } from './switch-synth.js';
import type { Synth } from './wasm-synth.js';

const RATE = 48_000;
const BLOCK = 128;

/** An instrument whose versions ring until they are told to end, and say which notes they got */
function setup() {
  const made: { got: number[]; finished: boolean }[] = [];
  const synth = new SwitchSynth<{ start: number }>(
    () => {
      const version = {
        got: [] as number[],
        finished: false,
        add: (notes: readonly { start: number }[]) =>
          void version.got.push(...notes.map(({ start }) => start)),
        set() {},
        turn() {},
        clear() {},
        silence() {},
        render() {},
      };
      made.push(version);
      return version satisfies Synth<{ start: number }>;
    },
    'ts',
    RATE,
  );
  let block = 0;
  const play = (until: number) => {
    for (; (block * BLOCK) / RATE < until; block++)
      synth.render(new Float32Array(BLOCK), new Float32Array(BLOCK), (block * BLOCK) / RATE);
  };
  return { synth, made, play };
}

it('gives a late or repeated note to the version that was chosen when it began', () => {
  const { synth, made, play } = setup();
  synth.add([{ start: 0.1 }]);
  play(1);
  synth.use('wasm');
  synth.add([{ start: 1.5 }]);
  play(2);
  // The first version still rings. These began after the change.
  synth.add([{ start: 1.5 }, { start: 1.9 }]);
  synth.add([{ start: 0.1 }]);
  expect(made.map(({ got }) => got)).toEqual([
    [0.1, 0.1],
    [1.5, 1.5, 1.9],
  ]);
});

it('keeps the versions of several changes apart', () => {
  const { synth, made, play } = setup();
  play(1);
  synth.use('wasm');
  play(2);
  synth.use('ts');
  play(3);
  synth.add([{ start: 0.5 }, { start: 1.5 }, { start: 2.5 }]);
  expect(made.map(({ got }) => got)).toEqual([[0.5], [1.5], [2.5]]);
  // A version that has ended takes no more notes, and no other old one takes them for it.
  made[0].finished = true;
  play(3.1);
  synth.add([{ start: 0.5 }]);
  expect(made.map(({ got }) => got)).toEqual([[0.5], [1.5], [2.5, 0.5]]);
});
