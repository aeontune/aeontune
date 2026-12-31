import { describe, expect, it, vi } from 'vitest';
import { lowCutAt } from '../shared/channel-tone.js';
import { ChannelTone, lowCutResonances, openings } from './channel-tone.js';

/** A node that remembers its connections, and parameters that remember what was written */
class FakeNode {
  readonly to = new Set<FakeNode>();
  type = '';
  readonly gain = this.param(1);
  readonly frequency = this.param(350);
  readonly Q = this.param(1);
  constructor(readonly kind: string) {}
  private param(value: number) {
    return {
      value,
      setTargetAtTime: vi.fn(),
      setValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
      cancelScheduledValues: vi.fn(),
    };
  }
  connect(target: FakeNode) {
    this.to.add(target);
    return target;
  }
  disconnect(target?: FakeNode) {
    if (!target) return this.to.clear();
    if (!this.to.delete(target)) throw new Error('The nodes are not connected');
  }
}

function channel() {
  const made: FakeNode[] = [];
  const make = (kind: string) => () => {
    const node = new FakeNode(kind);
    made.push(node);
    return node;
  };
  const context = {
    sampleRate: 48_000,
    createGain: make('gain'),
    createBiquadFilter: make('filter'),
  } as unknown as BaseAudioContext;
  const input = new FakeNode('input');
  const output = new FakeNode('output');
  const tone = new ChannelTone(
    context,
    input as unknown as AudioNode,
    output as unknown as AudioNode,
  );
  const filters = (type?: string) =>
    made.filter((node) => node.kind === 'filter' && (!type || node.type === type));
  return { tone, input, output, made, filters };
}
const passes = {
  anchor: 1,
  length: 4,
  range: { start: 0, end: 1920 * 2, loop: true },
  secondsPerTick: 4 / 3840,
  lastCycle: Infinity,
};

describe('tone of a channel', () => {
  it('is a plain connection until something is turned', () => {
    const { tone, input, output, made } = channel();
    tone.update(undefined, [], 0);
    tone.update({ lowCut: { cutoff: 0, slope: 48 }, eq: { low: { hz: 60, gainDb: 0 } } }, [], 0);
    tone.update({ bypass: true, lowCut: { cutoff: 0.5, slope: 24 } }, [{ tick: 0, value: 1 }], 0);
    tone.update({ width: 150 }, [{ tick: 0, value: 0 }], 0);
    tone.schedule(passes, 0, 1);
    expect(made).toEqual([]);
    expect([...input.to]).toEqual([output]);
  });

  it('starts at its settings with the filters of the slope in a row', () => {
    expect(lowCutResonances(12).map((db) => 10 ** (db / 20))).toEqual([expect.closeTo(0.7071, 4)]);
    expect(lowCutResonances(24).map((db) => 10 ** (db / 20))).toEqual([
      expect.closeTo(0.5412, 4),
      expect.closeTo(1.3066, 4),
    ]);
    const { tone, input, output, filters } = channel();
    const lowMid = { hz: 300, gainDb: -6, q: 2 };
    tone.update({ lowCut: { cutoff: lowCutAt(100), slope: 48 }, eq: { lowMid } }, [], 0);
    tone.schedule(passes, 0, 2);
    expect(filters('highpass')).toHaveLength(4);
    for (const { frequency } of filters('highpass'))
      expect(frequency.setValueAtTime).toHaveBeenCalledWith(expect.closeTo(100), 1);
    const [bell] = filters('peaking');
    expect([bell.frequency.value, bell.gain.value, bell.Q.value]).toEqual([300, -6, 2]);
    expect(filters('lowshelf')).toHaveLength(1);
    expect(filters('highshelf')).toHaveLength(1);
    expect(input.to.has(output)).toBe(false);
    // It does not glide to where it starts.
    const [section] = input.to;
    const [dry] = section.to;
    expect(dry.gain.setValueAtTime).toHaveBeenCalledWith(0, 0);
    expect(dry.gain.setTargetAtTime).not.toHaveBeenCalled();
  });

  it('fades to another slope and lets the old filters go', () => {
    const { tone, input, filters } = channel();
    tone.update({ lowCut: { cutoff: 0.4, slope: 12 } }, [], 0);
    tone.schedule(passes, 0, 1.2);
    const [old] = filters();
    tone.update({ lowCut: { cutoff: 0.4, slope: 24 } }, [], 2);
    tone.schedule(passes, 2, 2.2);
    const [section] = input.to;
    expect(filters()).toHaveLength(3);
    const [oldGain] = old.to;
    expect(oldGain.gain.setTargetAtTime).toHaveBeenLastCalledWith(0, 2, 0.005);
    expect(section.to.has(old)).toBe(true);
    tone.schedule(passes, 2.2, 2.4);
    expect(section.to.has(old)).toBe(false);
    expect(section.to.has(filters()[1])).toBe(true);
  });

  it('lets the sound pass by the filters wherever its lane is open', () => {
    const lane = [
      { tick: 0, value: 0 },
      { tick: 960, value: 0 },
      { tick: 1919, value: 0.5 },
      { tick: 1920, value: 0 },
    ];
    expect(openings(lane, { first: 0, last: 3839 }, 0.3)).toEqual([
      { tick: 0, open: true },
      { tick: 960, open: false },
      { tick: 1920, open: true },
    ]);
    expect(openings(lane, { first: 1000, last: 1500 }, 0)).toEqual([{ tick: 1000, open: false }]);
    // Before the first point the knob applies.
    const late = [{ tick: 960, value: 0 }];
    expect(openings(late, { first: 0, last: 3839 }, 0.3)).toEqual([
      { tick: 0, open: false },
      { tick: 960, open: true },
    ]);
    expect(openings([], { first: 0, last: 3839 }, 0)).toEqual([{ tick: 0, open: true }]);

    const { tone, input, filters } = channel();
    tone.update({ lowCut: { cutoff: 0, slope: 24 } }, lane, 0);
    tone.schedule(passes, 0, 2);
    const [section] = input.to;
    const [dry] = section.to;
    expect(dry.gain.setValueAtTime).toHaveBeenCalledWith(1, 0);
    expect(dry.gain.setTargetAtTime.mock.calls).toEqual([
      [0, expect.closeTo(2), 0.005],
      [1, expect.closeTo(3), 0.005],
    ]);
    const { frequency } = filters()[0];
    expect(frequency.exponentialRampToValueAtTime).toHaveBeenCalledWith(
      expect.closeTo(316.2, 1),
      expect.closeTo(1 + (1919 * 4) / 3840),
    );
    // The next pass of the loop is written once.
    tone.schedule(passes, 4.9, 5.1);
    tone.schedule(passes, 4.95, 5.15);
    expect(dry.gain.setTargetAtTime).toHaveBeenCalledTimes(5);
  });

  it('fades an equalizer in and out while the channel plays', () => {
    const { tone, input, made } = channel();
    tone.update(undefined, [], 0);
    const high = { hz: 8000, gainDb: 3 };
    tone.update({ eq: { high } }, [], 1);
    const [section] = input.to;
    const [dry] = section.to;
    expect(dry.gain.value).toBe(1);
    expect(dry.gain.setTargetAtTime).toHaveBeenLastCalledWith(0, 1, 0.005);
    const count = made.length;
    tone.update({ bypass: true, eq: { high } }, [], 2);
    expect(dry.gain.setTargetAtTime).toHaveBeenLastCalledWith(1, 2, 0.005);
    expect(made).toHaveLength(count);
  });
});
