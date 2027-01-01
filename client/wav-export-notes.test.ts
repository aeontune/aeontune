import { expect, it } from 'vitest';
import louhi from './engines/louhi/engine.js';
import { tooManyWaiting } from './wav-export.js';

const events = (count: number, track = 0) => Array.from({ length: count }, () => ({ track }));
const hiisi = [{ preset: 'acid' as const }];
const melodic = [{ channel: 0 }];

it('refuses a Hiisi track that its version in Rust would cut short', () => {
  expect(tooManyWaiting(events(4096), melodic, hiisi, true)).toBe(false);
  expect(tooManyWaiting(events(4097), melodic, hiisi, true)).toBe(true);
  // The version in TypeScript keeps them all, and drums on that preset play a kit.
  expect(tooManyWaiting(events(4097), melodic, hiisi, false)).toBe(false);
  expect(tooManyWaiting(events(4097), [{ channel: 9 }], hiisi, true)).toBe(false);
});

it('counts the notes of each synth engine apart', () => {
  const engine = { engine: louhi, values: {} };
  const channels = [0, 1].map(() => ({ preset: 'acid' as const, engine }));
  const tracks = [...melodic, ...melodic];
  expect(tooManyWaiting([...events(4000), ...events(4000, 1)], tracks, channels, false)).toBe(
    false,
  );
  expect(tooManyWaiting(events(4097, 1), tracks, channels, false)).toBe(true);
});
