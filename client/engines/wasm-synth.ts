/**
 * Plays an instrument of `native/` whose signal model is WebAssembly. It runs in the audio worklet
 * and in Node alike, so it uses nothing of a page: a worklet has no `atob`, no `fetch` and no
 * `TextDecoder`.
 */

/** What `native/crates/web` exports for an instrument. A player is an address in the memory. */
interface Exports {
  readonly memory: WebAssembly.Memory;
  aeon_prepare(): void;
  aeon_max_frames(): number;
  aeon_new(rate: number, bpm: number): number;
  aeon_free(player: number): void;
  aeon_output(player: number): number;
  aeon_set(player: number, index: number, value: number): void;
  aeon_add(
    player: number,
    start: number,
    end: number,
    pitch: number,
    velocity: number,
    slideFrom: number,
    beat: number,
  ): void;
  aeon_clear(player: number): void;
  aeon_silence(player: number): void;
  aeon_render(player: number, frames: number, time: number): void;
  aeon_finished(player: number): number;
  aeon_sounding(player: number): number;
}

export interface SynthNote {
  readonly start: number;
  readonly end: number;
  readonly pitch: number;
  readonly velocity: number;
  readonly slideFrom?: number;
  readonly beat?: number;
}

/** An instrument as its worklet plays it, whatever its signal model is written in */
export interface Synth<Note = SynthNote> {
  set(values: Readonly<Record<string, number>>): void;
  turn(id: string, value: number): void;
  add(notes: readonly Note[]): void;
  clear(): void;
  silence(): void;
  render(left: Float32Array, right: Float32Array, time: number): void;
  readonly finished: boolean;
  /** Give back memory that the garbage collector does not see. The synth is silent after this. */
  free?(): void;
}

/** Also says how many voices sound and are not fading out after a cut. */
export type CountedSynth = Synth & { readonly sounding: number };

const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function decodeBase64(text: string) {
  const digits = new Uint8Array(128);
  for (let i = 0; i < DIGITS.length; i++) digits[DIGITS.charCodeAt(i)] = i;
  const end = text.indexOf('=');
  const length = end < 0 ? text.length : end;
  const bytes = new Uint8Array((length * 3) >> 2);
  let bits = 0;
  let held = 0;
  let at = 0;
  for (let i = 0; i < length; i++) {
    held = (held << 6) | digits[text.charCodeAt(i)];
    bits += 6;
    if (bits < 8) continue;
    bits -= 8;
    bytes[at++] = held >> bits;
    held &= (1 << bits) - 1;
  }
  return bytes;
}

/**
 * One copy of the instrument with all that its players share, such as wavetables. This computes
 * them, so call it before anything plays. It throws where the browser does not run WebAssembly.
 */
export function loadWasm(base64: string) {
  // Not in the background: a worklet has to be ready when its module has loaded.
  const module = new WebAssembly.Module(decodeBase64(base64));
  const exports = new WebAssembly.Instance(module).exports as unknown as Exports;
  exports.aeon_prepare();
  return exports;
}

/** All that an instrument in WebAssembly does alike, whatever its notes say */
export class WasmPlayer {
  protected player: number;
  private readonly most: number;
  private left: Float32Array;
  private right: Float32Array;

  constructor(
    protected readonly wasm: ReturnType<typeof loadWasm>,
    /** The place of each control in the list, by its ID */
    private readonly places: Readonly<Record<string, number>>,
    private readonly rate: number,
    bpm = 120,
  ) {
    this.most = wasm.aeon_max_frames();
    this.player = wasm.aeon_new(rate, bpm);
    [this.left, this.right] = this.views();
  }

  private views() {
    const { memory } = this.wasm;
    const at = this.wasm.aeon_output(this.player);
    const bytes = this.most * Float32Array.BYTES_PER_ELEMENT;
    return [
      new Float32Array(memory.buffer, at, this.most),
      new Float32Array(memory.buffer, at + bytes, this.most),
    ];
  }

  set(values: Readonly<Record<string, number>>) {
    for (const id in values) this.turn(id, values[id]);
  }

  turn(id: string, value: number) {
    // Every object has names like `toString`, which are no controls.
    if (!this.player || !Object.hasOwn(this.places, id)) return;
    this.wasm.aeon_set(this.player, this.places[id], value);
  }

  clear() {
    if (this.player) this.wasm.aeon_clear(this.player);
  }

  silence() {
    if (this.player) this.wasm.aeon_silence(this.player);
  }

  render(left: Float32Array, right: Float32Array, time: number) {
    if (!this.player) {
      left.fill(0);
      right.fill(0);
      return;
    }
    // Another player can make the memory grow, which takes the old views away.
    if (this.left.buffer !== this.wasm.memory.buffer) [this.left, this.right] = this.views();
    for (let at = 0; at < left.length; at += this.most) {
      const count = Math.min(this.most, left.length - at);
      this.wasm.aeon_render(this.player, count, time + at / this.rate);
      for (let i = 0; i < count; i++) {
        right[at + i] = this.right[i];
        left[at + i] = this.left[i];
      }
    }
  }

  get finished() {
    return !this.player || this.wasm.aeon_finished(this.player) !== 0;
  }

  get sounding() {
    return this.player ? this.wasm.aeon_sounding(this.player) : 0;
  }

  /** Give the memory back. The synth stays silent after this. */
  free() {
    if (this.player) this.wasm.aeon_free(this.player);
    this.player = 0;
  }
}

export class WasmSynth extends WasmPlayer implements Synth {
  add(notes: readonly SynthNote[]) {
    if (!this.player) return;
    for (const { start, end, pitch, velocity, slideFrom = NaN, beat = NaN } of notes) {
      // Only a plugin has keys without an end.
      if (![start, end, pitch, velocity].every(Number.isFinite)) continue;
      this.wasm.aeon_add(this.player, start, end, pitch, velocity, slideFrom, beat);
    }
  }
}
