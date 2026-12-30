import { describe, expect, it } from 'vitest';
import { anyOrder, inOrder } from './ordered-sum.js';

class FakeGain {
  readonly inputs: FakeGain[] = [];
  connect(destination: FakeGain) {
    destination.inputs.push(this);
    return destination;
  }
}

function fixture() {
  const gains: FakeGain[] = [];
  const context = {
    createGain: () => {
      const gain = new FakeGain();
      gains.push(gain);
      return gain;
    },
  } as unknown as BaseAudioContext;
  const node = new FakeGain();
  const input = inOrder(context, node as unknown as AudioNode);
  return { gains, node, input };
}

describe('Sums in a fixed order', () => {
  it('lets no more than two sounds meet in one node', () => {
    const { gains, node, input } = fixture();
    const sounds = Array.from({ length: 6 }, () => new FakeGain());
    for (const sound of sounds) sound.connect(input() as unknown as FakeGain);
    expect(node.inputs).toEqual([gains[0]]);
    expect(gains).toHaveLength(6);
    // Every sound and the rest of the row behind it, down to the last one
    gains.forEach((gain, index) => {
      const rest = gains[index + 1];
      expect(new Set(gain.inputs)).toEqual(new Set(rest ? [rest, sounds[index]] : [sounds[index]]));
    });
  });

  it('gives a sound the place of one that has ended and rung out', () => {
    const { gains, input } = fixture();
    const first = input(0, 1);
    const second = input(0.5, 3);
    expect(second).not.toBe(first);
    expect(input(1.1, 2)).not.toBe(first);
    expect(input(1.25, 2)).toBe(first);
    expect(gains).toHaveLength(3);
  });

  it('plays straight into the node where the order does not matter', () => {
    const node = {} as AudioNode;
    expect(anyOrder(node)(0, 1)).toBe(node);
  });
});
