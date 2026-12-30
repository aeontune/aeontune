/** The width of the bend at the threshold, in decibels */
export const KNEE_DB = 6;

/** Decibels that a steady level is turned down by, with a soft bend around the threshold */
export function gainReduction(levelDb: number, thresholdDb: number, ratio: number) {
  const over = levelDb - thresholdDb;
  if (2 * over <= -KNEE_DB) return 0;
  const slope = 1 - 1 / ratio;
  return 2 * over < KNEE_DB ? (slope * (over + KNEE_DB / 2) ** 2) / (2 * KNEE_DB) : slope * over;
}

export interface CompressorSettings {
  readonly thresholdDb: number;
  readonly ratio: number;
  /** Seconds */
  readonly attack: number;
  readonly release: number;
}

const DB = 20 / Math.LN10;
/** A gain this close to unity cannot be heard, and leaving it out saves the logarithms. */
const REST_DB = 1e-4;

/**
 * The detector of a compressor: it hears a signal and gives the gain for another one, or for the
 * same. Feed-forward in decibels with the smooth decoupled peak detector of D. Giannoulis,
 * M. Massberg and J. D. Reiss, "Digital Dynamic Range Compressor Design", JAES 60 (6), 2012.
 */
export class Compressor {
  private released = 0;
  private reduction = 0;

  constructor(private readonly rate: number) {}

  /**
   * Write the change of the gain for each frame, which is the gain minus one, so that zero leaves
   * the sound alone. The channels of the key share one detector. Without channels it is silent.
   */
  process(key: readonly Float32Array[], change: Float32Array, settings: CompressorSettings) {
    const { thresholdDb, ratio } = settings;
    const attack = Math.exp(-1 / (settings.attack * this.rate));
    const release = Math.exp(-1 / (settings.release * this.rate));
    // Below this level the bend has not begun.
    const floor = Math.exp((thresholdDb - KNEE_DB / 2) / DB);
    let { released, reduction } = this;
    for (let frame = 0; frame < change.length; frame++) {
      let peak = 0;
      for (const channel of key) peak = Math.max(peak, Math.abs(channel[frame]));
      const wanted = peak > floor ? gainReduction(DB * Math.log(peak), thresholdDb, ratio) : 0;
      released = Math.max(wanted, release * released + (1 - release) * wanted);
      reduction = attack * reduction + (1 - attack) * released;
      if (wanted === 0 && released < REST_DB && reduction < REST_DB) released = reduction = 0;
      change[frame] = reduction === 0 ? 0 : Math.exp(-reduction / DB) - 1;
    }
    this.released = released;
    this.reduction = reduction;
  }
}
