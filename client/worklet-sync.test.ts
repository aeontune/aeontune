import { afterEach, describe, expect, it, vi } from 'vitest';
import { answerSync, synced } from './worklet-sync.js';
import type { SyncMessage } from './worklet-sync.js';

afterEach(() => vi.unstubAllGlobals());

describe('Waiting for an audio worklet', () => {
  it('resolves once every message sent before it was taken', async () => {
    const { port1: page, port2: processor } = new MessageChannel();
    const taken: unknown[] = [];
    for (let note = 0; note < 100; note++) page.postMessage(note);
    let answered = false;
    const wait = synced(page).then(() => (answered = true));
    // The audio thread is busy: it takes no message, so there is no answer.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(answered).toBe(false);
    processor.onmessage = ({ data }: MessageEvent<number | SyncMessage>) => {
      if (typeof data === 'number') taken.push(data);
      else answerSync(data);
    };
    await wait;
    expect(taken).toHaveLength(100);
    page.close();
  });

  const worklets = {
    ...import.meta.glob('./engines/*/worklet.ts'),
    ...import.meta.glob('./tb303-worklet.ts'),
  };

  it('knows the worklets of all instruments', () => {
    expect(Object.keys(worklets).length).toBeGreaterThanOrEqual(8);
  });

  it.each(Object.entries(worklets))('is answered by %s, which plays on', async (_path, load) => {
    type Processor = { port: { onmessage: (event: { data: unknown }) => void } };
    let Registered: (new (options: unknown) => Processor) | undefined;
    vi.stubGlobal('sampleRate', 48_000);
    vi.stubGlobal('currentTime', 0);
    vi.stubGlobal(
      'AudioWorkletProcessor',
      class {
        port = { postMessage: vi.fn() };
      },
    );
    vi.stubGlobal('registerProcessor', (_name: string, processor: typeof Registered) => {
      Registered = processor;
    });
    await load();
    const processor = new Registered!({ processorOptions: { bpm: 120, values: {} } });
    const port = { postMessage: vi.fn() };
    processor.port.onmessage({ data: { type: 'sync', port } });
    expect(port.postMessage).toHaveBeenCalledTimes(1);
    // A processor takes a message that it does not know as the order to end.
    expect((processor as unknown as { finishing: boolean }).finishing).toBe(false);
  });
});
