import { describe, expect, it, vi } from 'vitest';
import { CHANNEL_FILTER_LANES } from '../shared/project.js';
import { ChannelStrip } from './channel-strip.js';
import type { StripSettings } from './channel-strip.js';

class FakeNode {
  readonly to = new Set<FakeNode>();
  type = '';
  readonly gain = this.param();
  readonly pan = this.param();
  readonly frequency = this.param();
  readonly Q = this.param();
  private param() {
    return {
      value: 0,
      setTargetAtTime: vi.fn(),
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
      cancelScheduledValues: vi.fn(),
    };
  }
  connect(target: FakeNode) {
    this.to.add(target);
    return target;
  }
  disconnect(target?: FakeNode) {
    if (target) this.to.delete(target);
    else this.to.clear();
  }
  reaches(target: FakeNode, seen = new Set<FakeNode>()): boolean {
    if (this.to.has(target)) return true;
    seen.add(this);
    return [...this.to].some((next) => !seen.has(next) && next.reaches(target, seen));
  }
}

const node = (value: unknown) => value as AudioNode;
const fake = (value: AudioNode) => value as unknown as FakeNode;
const lanes = {
  passes: {
    anchor: 1,
    length: 4,
    range: { start: 0, end: 3840, loop: false },
    secondsPerTick: 4 / 3840,
    lastCycle: 0,
  },
  now: 0,
  horizon: 2,
};

function strip(settings: StripSettings, destination: FakeNode, silent = false) {
  const filters: FakeNode[] = [];
  const context = {
    sampleRate: 48_000,
    currentTime: 0,
    createGain: () => new FakeNode(),
    createStereoPanner: () => new FakeNode(),
    createBiquadFilter: () => {
      const filter = new FakeNode();
      filters.push(filter);
      return filter;
    },
  } as unknown as BaseAudioContext;
  const made = new ChannelStrip(
    context,
    settings,
    { silent },
    () => node(destination),
    (input) => () => input,
    () => undefined,
  );
  made.update(settings, { silent }, lanes);
  return { strip: made, filters, level: (made as unknown as { level: FakeNode }).level };
}

describe('channel strip', () => {
  it('takes any sources, also other strips, through one chain', () => {
    const master = new FakeNode();
    const shared = strip(
      {
        gain: 0.5,
        pan: 0,
        filter: { mode: 'lowpass', enabled: true, cutoff: 0.5, resonance: 0 },
        tone: { lowCut: { cutoff: 0.3, slope: 24 }, eq: { low: { hz: 80, gainDb: 3 } } },
      },
      master,
    );
    const parts = [0, 1].map(() => strip({ gain: 1, pan: 0 }, fake(shared.strip.input)));
    for (const part of parts) {
      expect(fake(part.strip.input).reaches(master)).toBe(true);
      expect(part.filters).toEqual([]);
    }
    // One filter, two of the low cut and four bands, whatever plays into it
    expect(shared.filters).toHaveLength(7);

    parts[0].strip.dispose();
    expect(fake(parts[0].strip.input).reaches(master)).toBe(false);
    expect(fake(parts[1].strip.input).reaches(master)).toBe(true);
  });

  it('follows its lanes, and lanes of another name when cutoff belongs to the sound', () => {
    const settings: StripSettings = {
      gain: 0.5,
      pan: 0,
      filter: { mode: 'lowpass', enabled: true, cutoff: 0, resonance: 0 },
      automation: {
        cutoff: [{ tick: 0, value: 1 }],
        volume: [{ tick: 0, value: 0.8 }],
      },
    };
    const own = strip(settings, new FakeNode());
    own.strip.schedule(lanes);
    expect(own.filters[0].frequency.setValueAtTime).toHaveBeenLastCalledWith(
      expect.closeTo(20_000),
      1,
    );
    const scheduled = (automation: StripSettings['automation']) => {
      const others = strip({ ...settings, automation }, new FakeNode());
      others.strip.schedule(lanes, CHANNEL_FILTER_LANES);
      return others.filters[0];
    };
    const still = scheduled(settings.automation);
    expect(still.frequency.setValueAtTime).toHaveBeenLastCalledWith(expect.closeTo(80), 1);
    const moved = scheduled({
      ...settings.automation,
      'channel.cutoff': [{ tick: 0, value: 1 }],
      'channel.resonance': [{ tick: 0, value: 0.5 }],
    });
    expect(moved.frequency.setValueAtTime).toHaveBeenLastCalledWith(expect.closeTo(20_000), 1);
    expect(moved.Q.setValueAtTime).toHaveBeenLastCalledWith(9, 1);
    expect(own.level.gain.setValueAtTime).toHaveBeenCalledWith(0.8, 1);
  });

  it('trims the sound in front of the inserts and of the sidechains that listen', () => {
    const quiet: StripSettings = { gain: 0.5, pan: 0 };
    const { strip: made, level } = strip({ ...quiet, trimDb: 20 }, new FakeNode());
    const { gain } = fake(made.toned);
    expect(gain.value).toBeCloseTo(10);
    expect(fake(made.toned).reaches(level)).toBe(true);
    expect(level.gain.value).toBe(0.5);

    // It glides to a new trim, and nothing is written where the trim stays.
    made.update({ ...quiet, trimDb: 20, pan: 0.5 }, { silent: false }, lanes);
    expect(gain.setTargetAtTime).not.toHaveBeenCalled();
    made.update(quiet, { silent: false }, { ...lanes, now: 3 });
    expect(gain.setTargetAtTime.mock.calls).toEqual([[1, 3, expect.any(Number)]]);
  });

  it('plays a channel without a trim as it comes', () => {
    const { strip: made } = strip({ gain: 1, pan: 0 }, new FakeNode());
    expect(fake(made.toned).gain.value).toBe(1);
    expect(fake(made.toned).gain.setTargetAtTime).not.toHaveBeenCalled();
  });

  it('writes the lane of its filter anew when only that one changes', () => {
    const settings: StripSettings = {
      gain: 0.5,
      pan: 0,
      filter: { mode: 'lowpass', enabled: true, cutoff: 0, resonance: 0 },
    };
    const { strip: made, filters } = strip(settings, new FakeNode());
    made.schedule(lanes, CHANNEL_FILTER_LANES);
    const automation = { 'channel.cutoff': [{ tick: 0, value: 1 }] };
    made.update({ ...settings, automation }, { silent: false }, lanes);
    made.schedule(lanes, CHANNEL_FILTER_LANES);
    expect(filters[0].frequency.setValueAtTime).toHaveBeenLastCalledWith(expect.closeTo(20_000), 1);
  });

  it('stays silent whatever its volume lane says', () => {
    const settings: StripSettings = {
      gain: 0.5,
      pan: 0,
      automation: { volume: [{ tick: 0, value: 1 }] },
    };
    const { strip: muted, level } = strip(settings, new FakeNode(), true);
    muted.schedule(lanes);
    expect(level.gain.value).toBe(0);
    expect(level.gain.setValueAtTime).not.toHaveBeenCalled();
  });
});
