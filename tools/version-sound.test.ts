import { describe, expect, it } from 'vitest';
import { SOUND_LIMITS, soundDifference, withinLimits } from './version-sound.js';

const RATE = 48_000;
/** A chord that swells, so that no shift of it is the same */
const sound = (change: (x: number, at: number) => number = (x) => x, frames = RATE) => {
  const channel = Float32Array.from({ length: frames }, (_, at) => {
    const time = at / RATE;
    return change((Math.sin(2 * Math.PI * 220 * time) + Math.sin(1900 * time)) * 0.2 * time, at);
  });
  return { rate: RATE, channels: [channel, channel.slice()] };
};

describe('difference of two renders', () => {
  it('finds none between equal sounds and between silent ones', () => {
    const same = soundDifference(sound(), sound());
    expect(same).toMatchObject({ lag: 0, peak: -Infinity, level: -Infinity, loudness: 0 });
    expect(withinLimits(same, SOUND_LIMITS.raw)).toBe(true);
    const silence = sound(() => 0);
    expect(soundDifference(silence, silence)).toMatchObject({ lag: 0, loudness: 0, truePeak: 0 });
  });

  it('finds a click and where it is', () => {
    const found = soundDifference(
      sound(),
      sound((x, at) => (at === 12_000 ? x + 0.1 : x)),
    );
    expect(found.peak).toBeCloseTo(-20, 3);
    expect(found.at).toBe(0.25);
  });

  it('measures a change of the level', () => {
    const found = soundDifference(
      sound(),
      sound((x) => x * 0.5),
    );
    expect(found.loudness).toBeCloseTo(-6.02, 1);
    expect(withinLimits(found, SOUND_LIMITS.mixer)).toBe(false);
  });

  it('tells a late sound from another sound, and does not let it pass', () => {
    const { rate, channels } = sound();
    const late = {
      rate,
      channels: channels.map((x) => Float32Array.from([...Array(7).fill(0), ...x])),
    };
    const found = soundDifference({ rate, channels }, late);
    expect(found).toMatchObject({ lag: 7, level: -Infinity });
    expect(withinLimits(found, SOUND_LIMITS.mixer)).toBe(false);
  });

  it('counts sound that only one of them has', () => {
    const { rate, channels } = sound();
    const cut = { rate, channels: channels.map((x) => x.slice(0, RATE / 2)) };
    expect(soundDifference(cut, { rate, channels }).peak).toBeGreaterThan(-20);
  });
});
