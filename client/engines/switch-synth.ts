/**
 * An instrument that changes between two versions of its signal model while it plays. It runs in
 * the audio worklet and in Node alike.
 */
import type { SignalModel } from './signal-model.js';
import type { Synth, SynthNote } from './wasm-synth.js';

/**
 * A change cuts nothing: the notes that sound end in the version that started them, and the ones
 * that wait go to the other. The other starts anew with everything else, so an LFO that runs free
 * begins its cycle again. For a comparison to the sample, choose the version and then start the song.
 */
export class SwitchSynth<
  Note extends { readonly start: number } = SynthNote,
> implements Synth<Note> {
  private model: SignalModel;
  private current: Synth<Note>;
  /** Versions that play their last notes */
  private ending: Synth<Note>[] = [];
  private readonly values: Record<string, number> = {};
  /** The notes that have not started */
  private waiting: Note[] = [];
  /** Notes up to this time have started. */
  private started = -Infinity;
  private spareLeft = new Float32Array(128);
  private spareRight = new Float32Array(128);

  constructor(
    private readonly make: (model: SignalModel) => Synth<Note>,
    model: SignalModel,
    private readonly rate: number,
  ) {
    this.model = model;
    this.current = make(model);
  }

  use(model: SignalModel) {
    if (model === this.model) return;
    this.model = model;
    const before = this.current;
    before.clear();
    this.ending.push(before);
    this.current = this.make(model);
    this.current.set(this.values);
    this.current.add(this.waiting);
  }

  set(values: Readonly<Record<string, number>>) {
    Object.assign(this.values, values);
    this.current.set(values);
    for (const synth of this.ending) synth.set(values);
  }

  turn(id: string, value: number) {
    this.values[id] = value;
    this.current.turn(id, value);
    for (const synth of this.ending) synth.turn(id, value);
  }

  add(notes: readonly Note[]) {
    const late = this.ending.at(-1);
    for (const note of notes) {
      // A note that has started may come again with a new end, for the version that plays it.
      if (late && note.start <= this.started) late.add([note]);
      else {
        this.waiting.push(note);
        this.current.add([note]);
      }
    }
  }

  clear() {
    this.waiting = [];
    this.current.clear();
  }

  silence() {
    this.waiting = [];
    this.current.silence();
    for (const synth of this.ending) synth.silence();
  }

  render(left: Float32Array, right: Float32Array, time: number) {
    const { length } = left;
    this.current.render(left, right, time);
    // A note starts with the sample that is nearest to it, as in the signal models.
    this.started = time + (length - 0.5) / this.rate;
    let kept = 0;
    for (const note of this.waiting) if (note.start > this.started) this.waiting[kept++] = note;
    this.waiting.length = kept;
    if (!this.ending.length) return;
    if (this.spareLeft.length !== length) {
      this.spareLeft = new Float32Array(length);
      this.spareRight = new Float32Array(length);
    }
    for (const synth of this.ending) {
      synth.render(this.spareLeft, this.spareRight, time);
      for (let i = 0; i < length; i++) {
        right[i] += this.spareRight[i];
        // The two are one array where the output is mono.
        if (left !== right) left[i] += this.spareLeft[i];
      }
    }
    if (this.ending.some(({ finished }) => finished))
      this.ending = this.ending.filter((synth) => {
        if (synth.finished) synth.free?.();
        return !synth.finished;
      });
  }

  get finished() {
    return this.current.finished && !this.ending.length;
  }

  free() {
    this.current.free?.();
    for (const synth of this.ending) synth.free?.();
    this.ending = [];
  }
}
