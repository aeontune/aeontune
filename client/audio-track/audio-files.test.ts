import { createHash } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { clipLines } from './audio-lane.js';
import { MAX_SOUND_BYTES } from '../../shared/project.js';
import {
  audioAsset,
  audioFileProblem,
  MAX_AUDIO_FILE_BYTES,
  recordingName,
  soundFile,
} from './import.js';
import { blockPeaks, peakColumns } from './peaks.js';
import { inputConstraints, inputDevices, inputProblem, roundTripLatency } from './recorder.js';
import { createAudioStore } from './store.js';
import { takeSeconds } from './use-audio-tracks.js';
import { encodeWav } from './wav.js';

/** A sine of a number of frames, made here so that the repository holds no sound */
function sine(frames: number, level = 0.5, cycle = 48) {
  return Float32Array.from(
    { length: frames },
    (_, frame) => level * Math.sin((2 * Math.PI * frame) / cycle),
  );
}

describe('files of audio tracks', () => {
  it('takes MP3 and WAV files up to the size limit', () => {
    const file = (name: string, type: string, size = 1000) => ({ name, type, size });
    expect(audioFileProblem(file('take.wav', 'audio/wav'))).toBeUndefined();
    expect(audioFileProblem(file('take.mp3', 'audio/mpeg'))).toBeUndefined();
    // Some systems name no type, or another one for the same file.
    expect(audioFileProblem(file('Take.WAV', ''))).toBeUndefined();
    expect(audioFileProblem(file('take', 'audio/x-wav'))).toBeUndefined();
    expect(audioFileProblem(file('song.mid', 'audio/midi'))).toBe('Choose an MP3 or a WAV file.');
    expect(audioFileProblem(file('notes.txt', 'text/plain'))).toBe('Choose an MP3 or a WAV file.');
    expect(audioFileProblem(file('take.wav', 'audio/wav', 0))).toBe('This file is empty.');
    expect(audioFileProblem(file('take.wav', 'audio/wav', MAX_AUDIO_FILE_BYTES + 1))).toContain(
      '64 MB',
    );
  });

  it('names a recording after its file', () => {
    expect(recordingName('Lead  vocal (take 2).wav')).toBe('Lead vocal (take 2)');
    expect(recordingName('.mp3')).toBe('Audio');
    expect(recordingName('a'.repeat(150) + '.mp3')).toHaveLength(100);
  });

  it('describes a recording for the project without its sound', async () => {
    const left = sine(4800);
    const file = await soundFile(encodeWav([left], 48_000));
    const asset = audioAsset('take', 'Take', file, { length: 4800, sampleRate: 48_000 }, [
      left,
      left,
    ]);
    expect(asset).toMatchObject({ id: 'take', name: 'Take', frames: 4800, sampleRate: 48_000 });
    expect(asset.channels).toBe(2);
    expect(asset.peaks.length).toBeLessThanOrEqual(256);
    expect(Math.max(...asset.peaks)).toBe(128);
    expect(JSON.stringify(asset).length).toBeLessThan(2000);
  });

  it('writes a WAV file with 24-bit samples of every channel', () => {
    const left = Float32Array.from([0, 0.5, -1, 2]);
    const right = Float32Array.from([1, -0.5, 0, Number.NaN]);
    const view = new DataView(encodeWav([left, right], 44_100));
    const text = (offset: number) =>
      String.fromCharCode(...[0, 1, 2, 3].map((index) => view.getUint8(offset + index)));
    expect([text(0), text(8), text(12), text(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data']);
    expect(view.byteLength).toBe(44 + 4 * 2 * 3);
    expect(view.getUint32(4, true)).toBe(view.byteLength - 8);
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(2);
    expect(view.getUint32(24, true)).toBe(44_100);
    expect(view.getUint16(34, true)).toBe(24);
    expect(view.getUint32(40, true)).toBe(24);
    const sample = (index: number) => {
      const offset = 44 + index * 3;
      const value =
        view.getUint8(offset) |
        (view.getUint8(offset + 1) << 8) |
        (view.getUint8(offset + 2) << 16);
      return value >= 0x800000 ? value - 0x1000000 : value;
    };
    // Frames interleave the channels. Samples beyond full scale are held at it.
    expect([0, 1, 2, 3, 4, 5, 6, 7].map(sample)).toEqual([
      0, 0x7fffff, 0x400000, -0x400000, -0x800000, 0, 0x7fffff, 0,
    ]);
  });

  it('keeps sounds in the browser by their hash', async () => {
    const factory = new IDBFactory();
    const store = createAudioStore(factory);
    const bytes = encodeWav([sine(100)], 48_000);
    const { sha256 } = await soundFile(bytes);
    await store.put({ sha256, bytes });
    const kept = await createAudioStore(factory).get(sha256);
    expect(new Uint8Array(kept!.bytes)).toEqual(new Uint8Array(bytes));
    expect(kept!.savedAt).toBeGreaterThan(0);
    expect(await store.has(sha256)).toBe(true);
    // A sound that this browser never had, or no longer has, is simply not there.
    expect(await store.get('other')).toBeUndefined();
    expect(await store.has('other')).toBe(false);
    await store.remove(sha256);
    expect(await store.get(sha256)).toBeUndefined();
    await expect(createAudioStore(undefined).get(sha256)).rejects.toThrow('no storage');
  });

  it('describes a file by its hash, size and first bytes', async () => {
    const bytes = encodeWav([sine(100)], 48_000);
    expect(await soundFile(bytes)).toEqual({
      sha256: createHash('sha256').update(new Uint8Array(bytes)).digest('hex'),
      bytes: bytes.byteLength,
      format: 'wav',
    });
    expect((await soundFile(new Uint8Array([0xff, 0xfb, 0x90, 0]).buffer)).format).toBe('mp3');
  });

  it('ends a take before its file is larger than a sound can be', () => {
    expect(takeSeconds(48_000)).toBe(600);
    for (const rate of [96_000, 192_000]) {
      expect(takeSeconds(rate)).toBeLessThan(600);
      expect(takeSeconds(rate) * rate * 6 + 44).toBeLessThan(MAX_SOUND_BYTES.wav);
    }
  });
});

describe('the outline of a recording', () => {
  it('keeps the loudest sample of each block over all channels', () => {
    const left = new Float32Array(600);
    const right = new Float32Array(600);
    left[5] = 0.25;
    right[300] = -0.75;
    left[599] = 1;
    expect([...blockPeaks([left, right], 256)]).toEqual([0.25, 0.75, 1]);
    expect(blockPeaks([], 256)).toHaveLength(0);
  });

  it('spreads a stretch of the outline over the columns of a drawing', () => {
    const peaks = [0.1, 0.9, 0.2, 0.4, 0.3, 0.8];
    // Fewer columns than peaks: each takes the loudest of its part.
    expect(peakColumns(peaks, 0, 6, 3)).toEqual([0.9, 0.4, 0.8]);
    // More columns than peaks: neighbours show the same peak.
    expect(peakColumns(peaks, 0, 2, 4)).toEqual([0.1, 0.1, 0.9, 0.9]);
    // A stretch inside the outline, and one that runs past its end into silence.
    expect(peakColumns(peaks, 2, 4, 2)).toEqual([0.2, 0.4]);
    expect(peakColumns(peaks, 4, 8, 4)).toEqual([0.3, 0.8, 0, 0]);
    expect(peakColumns(peaks, 3, 3, 2)).toEqual([0, 0]);
    expect(peakColumns(peaks, 0, 6, 0)).toEqual([]);
  });

  it('puts clips that overlap on lines below each other', () => {
    const clip = (id: string, startTick: number, durationTicks: number) => ({
      id,
      startTick,
      durationTicks,
    });
    const lines = clipLines([clip('c', 300, 100), clip('a', 0, 200), clip('b', 100, 200)]);
    expect(lines.map((line) => line.map(({ id }) => id))).toEqual([['a', 'c'], ['b']]);
    expect(clipLines([])).toEqual([]);
  });
});

describe('the input of a recording', () => {
  it('asks for the input as it is, without the processing of a call', () => {
    expect(inputConstraints('usb')).toEqual({
      audio: {
        deviceId: { exact: 'usb' },
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
      video: false,
    });
    expect(inputConstraints('').audio).not.toHaveProperty('deviceId');
  });

  it('lists the inputs with a name for those that the browser does not name yet', async () => {
    const device = (kind: string, deviceId: string, label: string) => ({ kind, deviceId, label });
    const media = {
      enumerateDevices: async () => [
        device('audioinput', 'default', 'Default'),
        device('audioinput', 'a', ''),
        device('audiooutput', 'out', 'Speakers'),
        device('audioinput', 'b', 'USB interface'),
        device('videoinput', 'cam', 'Camera'),
        device('audioinput', 'c', ''),
      ],
    } as unknown as MediaDevices;
    expect(await inputDevices(media)).toEqual([
      { id: 'a', label: 'Input 1' },
      { id: 'b', label: 'USB interface' },
      { id: 'c', label: 'Input 2' },
    ]);
    expect(await inputDevices({} as MediaDevices)).toEqual([]);
  });

  it('explains why an input did not open', () => {
    const named = (name: string) => Object.assign(new Error('raw'), { name });
    expect(inputProblem(named('NotAllowedError'))).toContain('did not allow the microphone');
    expect(inputProblem(named('NotFoundError'))).toContain('not connected');
    expect(inputProblem(named('OverconstrainedError'))).toContain('not connected');
    expect(inputProblem(named('NotReadableError'))).toContain('in use');
    expect(inputProblem(new Error('This browser cannot record audio.'))).toBe(
      'This browser cannot record audio.',
    );
    expect(inputProblem('odd')).toBe('Recording could not start in this browser.');
  });

  it('allows for the way out to the speakers and the way in from the input', () => {
    expect(
      roundTripLatency({ baseLatency: 0.005, outputLatency: 0.02 }, { latency: 0.01 }),
    ).toBeCloseTo(0.035);
    // Browsers that tell nothing get no allowance, and a wild value does not cut a take away.
    expect(roundTripLatency({}, {})).toBe(0);
    expect(roundTripLatency({ outputLatency: 3 }, {})).toBe(0.5);
    expect(roundTripLatency({ outputLatency: Number.NaN }, {})).toBe(0);
  });
});
