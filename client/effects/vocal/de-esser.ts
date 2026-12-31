/** An S lies above this frequency, and nearly all of a vowel lies below it. */
const SPLIT_HZ = 4500;
/** Seconds of the filter on each side of its middle */
const REACH = 0.00065;
/** Seconds that the gain moves ahead of the sound */
const AHEAD = 0.002;
/** Seconds in which the level of the S is measured, and in which the gain falls and comes back */
const RISE = 0.0007;
const FALL = 0.006;
const ATTACK = 0.001;
const RELEASE = 0.015;
/** Seconds of voice that the level of the vowels is a mean of */
const MEMORY = 0.5;
/** What an S is measured against before the first vowel, as the power of a vowel at -20 dB */
const FIRST = 0.01;
/** Between these shares of the treble in decibels a sound turns from a vowel into an S. */
const VOWEL_SHARE = -12;
const S_SHARE = -5;

const decibels = (power: number) => 10 * Math.log10(power + 1e-12);

/** Seconds that the de-esser is late by, in frames */
export const deEsserLatency = (rate: number) => Math.round(REACH * rate) + Math.round(AHEAD * rate);

/**
 * Turns the treble of an S down and leaves everything else as it is. The sound is split by a
 * symmetric filter into two parts that add up to it exactly, and only the upper part has a gain.
 * The gain asks how much of the sound is treble, and how loud the treble is against the vowels
 * that were sung before. So it does the same for a quiet and for a loud recording.
 */
export class DeEsser {
  private readonly filter: Float32Array;
  private readonly rings: Float32Array[];
  private readonly highs: Float32Array[];
  private readonly mask: number;
  private readonly reach: number;
  private readonly ahead: number;
  private readonly slow: Uint8Array;
  private readonly follow: (seconds: number) => number;
  private frame = 0;
  private high = 0;
  private all = 0;
  private reduction = 0;
  private vowel = 0;
  private sung = 0;

  constructor(
    private readonly rate: number,
    channels: number,
  ) {
    this.reach = Math.round(REACH * rate);
    this.ahead = Math.round(AHEAD * rate);
    const taps = 2 * this.reach + 1;
    const cutoff = (2 * SPLIT_HZ) / rate;
    const low = Float64Array.from({ length: taps }, (_, index) => {
      const x = index - this.reach;
      const sinc = x === 0 ? cutoff : Math.sin(Math.PI * cutoff * x) / (Math.PI * x);
      return sinc * (0.5 + 0.5 * Math.cos((Math.PI * x) / (this.reach + 1)));
    });
    const sum = low.reduce((total, value) => total + value, 0);
    this.filter = Float32Array.from(low, (value, index) =>
      index === this.reach ? 1 - value / sum : -value / sum,
    );
    const frames = 2 ** Math.ceil(Math.log2(taps + this.ahead + 1));
    this.mask = frames - 1;
    this.rings = Array.from({ length: channels }, () => new Float32Array(frames));
    this.highs = Array.from({ length: channels }, () => new Float32Array(frames));
    this.slow = new Uint8Array(frames);
    this.follow = (seconds) => 1 - Math.exp(-1 / (seconds * rate));
  }

  /**
   * Change the channels in place. The first `keys` of them are listened to.
   * @param voiced Whether each frame comes from a voice
   * @param amount From 0 to 1
   */
  process(channels: readonly Float32Array[], keys: number, voiced: Uint8Array, amount: number) {
    const { filter, rings, highs, mask, reach, ahead, follow } = this;
    const rise = follow(RISE);
    const fall = follow(FALL);
    const attack = follow(ATTACK);
    const release = follow(RELEASE);
    const memory = MEMORY * this.rate;
    const deepest = 4 + 14 * amount;
    for (let index = 0; index < channels[0].length; index++) {
      const { frame } = this;
      let highPower = 0;
      let allPower = 0;
      for (let channel = 0; channel < channels.length; channel++) {
        const ring = rings[channel];
        ring[frame & mask] = channels[channel][index];
        let value = 0;
        // The two halves of the filter are the same.
        for (let tap = 0; tap < reach; tap++)
          value +=
            filter[tap] * (ring[(frame - tap) & mask] + ring[(frame - 2 * reach + tap) & mask]);
        value += filter[reach] * ring[(frame - reach) & mask];
        highs[channel][frame & mask] = value;
        if (channel < keys) {
          highPower += value * value;
          allPower += ring[(frame - reach) & mask] ** 2;
        }
      }
      highPower /= keys;
      allPower /= keys;
      this.slow[frame & mask] = voiced[index];
      this.high += (highPower - this.high) * (highPower > this.high ? rise : fall);
      this.all += (allPower - this.all) * (allPower > this.all ? rise : fall);

      let wanted = 0;
      if (amount > 0) {
        const high = decibels(this.high);
        const share = high - decibels(this.all);
        if (share > VOWEL_SHARE) {
          const turn = Math.min(1, (share - VOWEL_SHARE) / (S_SHARE - VOWEL_SHARE));
          const vowel = decibels(this.sung ? this.vowel : FIRST);
          const over = high - (vowel - 20 * amount);
          wanted = turn * turn * (3 - 2 * turn) * Math.max(0, Math.min(deepest, over));
        }
        // An S over a held note says nothing about the level of the vowels.
        if (this.slow[(frame - reach) & mask] && highPower < allPower / 4) {
          this.sung = Math.min(memory, this.sung + 1);
          this.vowel += (allPower - this.vowel) / this.sung;
        }
      }
      this.reduction += (wanted - this.reduction) * (wanted > this.reduction ? attack : release);
      const change = this.reduction < 1e-4 ? 0 : 10 ** (-this.reduction / 20) - 1;
      const heard = frame - ahead;
      for (let channel = 0; channel < channels.length; channel++)
        channels[channel][index] =
          rings[channel][(heard - reach) & mask] + change * highs[channel][heard & mask];
      this.frame++;
    }
  }
}
