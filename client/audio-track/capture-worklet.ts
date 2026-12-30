/** Hands the samples of an input to the page, block by block. Loaded as its own module. */
export type CaptureMessage =
  | { type: 'block'; frame: number; channels: Float32Array[] }
  /** The last block has been sent. */
  | { type: 'done' };

declare const currentFrame: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void;

/** Frames that are sent together: about a tenth of a second */
const BLOCK = 4096;

class CaptureProcessor extends AudioWorkletProcessor {
  private stopped = false;
  private block: Float32Array[] = [];
  private filled = 0;
  private first = 0;

  constructor() {
    super();
    this.port.onmessage = () => {
      this.stopped = true;
    };
  }

  private send() {
    if (!this.filled) return;
    const channels = this.block.map((channel) => channel.slice(0, this.filled));
    const message: CaptureMessage = { type: 'block', frame: this.first, channels };
    this.port.postMessage(
      message,
      channels.map(({ buffer }) => buffer),
    );
    this.filled = 0;
  }

  process(inputs: Float32Array[][]) {
    if (this.stopped) {
      this.send();
      this.port.postMessage({ type: 'done' } satisfies CaptureMessage);
      return false;
    }
    const input = inputs[0];
    // An input that is not connected yet has no channels.
    if (!input?.length) return true;
    if (!this.block.length) this.block = input.map(() => new Float32Array(BLOCK));
    if (!this.filled) this.first = currentFrame;
    const frames = input[0].length;
    this.block.forEach((channel, index) =>
      channel.set(input[Math.min(index, input.length - 1)], this.filled),
    );
    this.filled += frames;
    if (this.filled + frames > BLOCK) this.send();
    return true;
  }
}

registerProcessor('aeontune-capture', CaptureProcessor as unknown as typeof AudioWorkletProcessor);
