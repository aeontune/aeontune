/**
 * Renders the sounds of a drum machine of `native/` whose code is WebAssembly. A drum is rendered
 * before it plays, so this runs on the page and in Node and not in a worklet.
 */
import { DRUM_SETTINGS } from '../../shared/drum-shapes.js';
import type { DrumShape } from '../../shared/drum-shapes.js';
import { decodeBase64 } from './wasm-synth.js';

/** What `native/crates/web-drums` exports for a drum machine. A kit is an address in the memory. */
interface Exports {
  readonly memory: WebAssembly.Memory;
  kit_new(rate: number): number;
  kit_input(kit: number, count: number): number;
  kit_record(kit: number, sound: number): void;
  kit_render(
    kit: number,
    sound: number,
    tune: number,
    length: number,
    body: number,
    fall: number,
    tone: number,
  ): number;
  kit_output(kit: number): number;
}

export class WasmKit {
  private readonly wasm: Exports;
  /** One kit for each sample rate, with the recordings that it has by sound */
  private readonly kits = new Map<number, { kit: number; recordings: Map<string, Float32Array> }>();

  /** Throws where the browser does not run WebAssembly. */
  constructor(
    base64: string,
    /** IDs of the sounds in the order of the version in Rust */
    private readonly sounds: readonly string[],
  ) {
    const module = new WebAssembly.Module(decodeBase64(base64));
    this.wasm = new WebAssembly.Instance(module).exports as unknown as Exports;
  }

  /**
   * A recorded sound with a shape. What is read from a recording is kept until another array comes
   * for the same sound and rate.
   */
  reshape(id: string, samples: Float32Array, rate: number, shape: DrumShape) {
    const sound = this.sounds.indexOf(id);
    if (sound < 0) throw new RangeError(`No sound ${id} in this kit`);
    let held = this.kits.get(rate);
    if (!held)
      this.kits.set(rate, (held = { kit: this.wasm.kit_new(rate), recordings: new Map() }));
    const { kit, recordings } = held;
    if (recordings.get(id) !== samples) {
      const at = this.wasm.kit_input(kit, samples.length);
      new Float32Array(this.wasm.memory.buffer, at, samples.length).set(samples);
      this.wasm.kit_record(kit, sound);
      recordings.set(id, samples);
    }
    const value = (name: keyof DrumShape) => shape[name] ?? DRUM_SETTINGS[name].initial;
    const count = this.wasm.kit_render(
      kit,
      sound,
      value('tune'),
      value('length'),
      value('body'),
      value('fall'),
      value('tone'),
    );
    // The memory may have grown, so the view is made after the work.
    return new Float32Array(this.wasm.memory.buffer, this.wasm.kit_output(kit), count).slice();
  }
}
