// Kohina: hats of full noise behind a gate. The noise hats of the other machines
// are filtered down to their top and fade out. These reach down to 300 Hz, keep
// most of their level and are then cut, as when a radio between two stations is
// switched on and off. The other drums are those of the kits that have the
// shortest ones, so that a beat can start here. The values are estimates.
import { highpass, lowpass } from './analog.js';
import { finish, seconds, whiteNoise } from './dsp.js';
import type { Render } from './dsp.js';
import { hex } from './hex.js';
import { PLAIN } from './shape.js';
import { sampsa } from './sampsa.js';

/** Hz between which the noise is full */
const BOTTOM = 300;
const TOP = 15_000;
/** Decibels that the noise falls by until the gate closes, and the seconds in which that happens */
const SAG = 6;
const CUT = 0.0015;
/** The longest fade that playback puts on the end of a sound, which has to miss the noise */
const PLAYBACK_FADE = 0.025;

/** Noise that stops after `time` seconds */
const gated = (time: number): Render => {
  return (sampleRate, { pitch, length } = PLAIN) => {
    const open = time * length;
    const samples = new Float32Array(seconds(sampleRate, open + Math.min(open / 2, PLAYBACK_FADE)));
    const noise = whiteNoise(8101);
    const bottom = highpass(sampleRate, BOTTOM * pitch);
    const top = lowpass(sampleRate, TOP * pitch);
    const end = seconds(sampleRate, open);
    const cut = seconds(sampleRate, CUT);
    for (let i = 0; i < end; i++) {
      const gate = 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, (end - i) / cut));
      samples[i] = top.process(bottom.process(noise())) * 10 ** ((-SAG * i) / end / 20) * gate;
    }
    return finish(samples, sampleRate);
  };
};

export const kohinaKit: Readonly<Record<string, Render>> = {
  BD: sampsa.BD,
  SD: sampsa.SD,
  CP: hex.CP,
  CH: gated(0.04),
  OH: gated(0.2),
  CY: sampsa.CY,
};
