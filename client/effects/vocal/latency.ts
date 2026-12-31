/** Seconds that the pitch correction needs: two periods of the lowest voice and a reading of it */
const SHIFT = 0.034;
/** Seconds of the filter of the de-esser on each side of its middle */
const REACH = 0.00065;
/** Seconds that the gain of the de-esser moves ahead of the sound */
const AHEAD = 0.002;

/** The frames that each part of the vocal processor is late by, for every pitch and setting */
export function vocalDelays(rate: number) {
  return {
    shift: Math.round(SHIFT * rate),
    reach: Math.round(REACH * rate),
    ahead: Math.round(AHEAD * rate),
  };
}

/** Frames from a sound to its place in the output of the vocal processor */
export function vocalLatency(rate: number) {
  const { shift, reach, ahead } = vocalDelays(rate);
  return shift + reach + ahead;
}
