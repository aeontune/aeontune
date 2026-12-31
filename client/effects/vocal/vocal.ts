import type { VocalSettings } from '../../../shared/vocal.js';
import { Compressor, gainReduction } from '../compressor.js';
import { DeEsser } from './de-esser.js';
import { vocalLatency } from './latency.js';
import { VocalShifter } from './shift.js';

/** The peaks of a vocal that keep their level however hard it is compressed, in decibels */
const LEVEL_DB = -10;
const ATTACK = 0.005;
const RELEASE = 0.12;
/** The level of the doubles at full width, against the voice */
const WIDEST = 0.8;

/** What one amount from 0 to 1 means for the compressor */
export function vocalCompression(amount: number) {
  const thresholdDb = -8 - 24 * amount;
  const ratio = 1 + 3 * amount;
  return {
    thresholdDb,
    ratio,
    attack: ATTACK,
    release: RELEASE,
    makeupDb: gainReduction(LEVEL_DB, thresholdDb, ratio),
  };
}

/** The stages of a vocal in a row: pitch, de-esser, compressor and doubles. See ADR 0028. */
export class VocalProcessor {
  /** Frames that the output is behind the input, for every setting */
  readonly latency: number;
  private readonly shifter: VocalShifter;
  private readonly deEsser: DeEsser;
  private readonly compressor: Compressor;
  private readonly side: Float32Array;
  private readonly change: Float32Array;

  constructor(rate: number, block = 128) {
    this.shifter = new VocalShifter(rate, block);
    this.deEsser = new DeEsser(rate, 3);
    this.compressor = new Compressor(rate);
    this.side = new Float32Array(block);
    this.change = new Float32Array(block);
    this.latency = vocalLatency(rate);
  }

  /** The pitch that is sung now, as a MIDI note with its cents, or nothing */
  get pitch() {
    return this.shifter.pitch;
  }

  /** Both outputs are written. Without an input it plays what is left and then silence. */
  process(
    input: readonly Float32Array[],
    left: Float32Array,
    right: Float32Array,
    settings: VocalSettings,
  ) {
    const { shifter, change } = this;
    const side = this.side.subarray(0, left.length);
    const double = settings.double / 100;
    shifter.process(input, left, right, side, {
      root: settings.root,
      scale: settings.scale,
      tune: settings.tune / 100,
      speed: settings.speedMs / 1000,
      double: double > 0,
    });
    this.deEsser.process([left, right, side], 2, shifter.voiced, settings.deEss / 100);
    const { makeupDb, ...compression } = vocalCompression(settings.compress / 100);
    this.compressor.process([left, right], change.subarray(0, left.length), compression);
    const makeup = 10 ** (makeupDb / 20);
    for (let index = 0; index < left.length; index++) {
      const gain = makeup * (1 + change[index]);
      // What the doubles give to one side they take from the other, so mono stays as it was.
      const wide = WIDEST * double * side[index];
      left[index] = gain * (left[index] + wide);
      right[index] = gain * (right[index] - wide);
    }
  }
}
