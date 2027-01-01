import { afterAll, expect, it, vi } from 'vitest';
import { wavetables } from './tables.js';

vi.mock('./tables.js', async (original) => {
  const tables = await original<typeof import('./tables.js')>();
  return { ...tables, wavetables: vi.fn(tables.wavetables) };
});

afterAll(() => vi.unstubAllGlobals());

it('has the tables of TypeScript when it has loaded, also where WebAssembly plays', async () => {
  const warn = vi.spyOn(console, 'warn');
  const register = vi.fn();
  vi.stubGlobal('AudioWorkletProcessor', class {});
  vi.stubGlobal('registerProcessor', register);
  await import('./worklet.js');
  expect(register).toHaveBeenCalledWith('ukko', expect.any(Function));
  expect(warn).not.toHaveBeenCalled();
  expect(wavetables).toHaveBeenCalled();
});
