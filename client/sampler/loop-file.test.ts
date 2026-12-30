import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseRex } from '../../shared/rex.js';
import { rx2File } from '../../shared/rex-fixture.js';
import { decodeSound } from '../audio-track/import.js';
import { importLoop } from './loop-file.js';

describe('the file of a REX loop', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is kept as it was imported and decodes to the same sound again', async () => {
    // A stand-in for the decoder of the browser, which gets the loop as a WAV file
    const decoded: Uint8Array[] = [];
    vi.stubGlobal(
      'OfflineAudioContext',
      class {
        decodeAudioData(bytes: ArrayBuffer) {
          decoded.push(new Uint8Array(bytes));
          return Promise.resolve({});
        }
      },
    );
    const channel = Array.from({ length: 4000 }, (_, frame) => ((frame * 37) % 2000) - 1000);
    const rex = rx2File({
      channels: [channel],
      slices: [
        { start: 0, frames: 2000 },
        { start: 2000, frames: 2000 },
      ],
    });
    const { asset, bytes, loop } = await importLoop(new File([rex.slice()], 'Beat.rx2'), 'loop', {
      rate: 48_000,
      bpm: 120,
    });
    expect(new Uint8Array(bytes)).toEqual(rex);
    expect(asset.file).toMatchObject({ bytes: rex.length, format: 'rx2' });
    expect(asset.frames).toBe(parseRex(rex).channels[0].length);
    expect(loop.slices).toHaveLength(2);

    await decodeSound(bytes, asset.file.format, 48_000);
    expect(String.fromCharCode(...decoded[1].subarray(0, 4))).toBe('RIFF');
    expect(decoded[1]).toEqual(decoded[0]);
  });
});
