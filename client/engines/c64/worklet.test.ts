import { afterAll, expect, it, vi } from 'vitest';
import { prepareChip } from './chip.js';

vi.mock('./chip.js', async (original) => {
  const chip = await original<typeof import('./chip.js')>();
  return { ...chip, prepareChip: vi.fn(chip.prepareChip) };
});

afterAll(() => vi.unstubAllGlobals());

it('has computed what both versions need when it has loaded', async () => {
  const warn = vi.spyOn(console, 'warn');
  const register = vi.fn();
  vi.stubGlobal('AudioWorkletProcessor', class {});
  vi.stubGlobal('registerProcessor', register);
  vi.stubGlobal('sampleRate', 48_000);
  await import('./worklet.js');
  expect(register).toHaveBeenCalledWith('c64', expect.any(Function));
  expect(warn).not.toHaveBeenCalled();
  expect(prepareChip).toHaveBeenCalledWith(48_000);
});
