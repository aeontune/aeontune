import { voices } from '../../drum-sounds.js';

/** The sounds of Kaleva, in the order in which its version in Rust has them */
export const KALEVA_SOUNDS = voices.flatMap(({ id, name, pitches, levels }) => {
  const level = levels['tr-909'];
  return level === undefined ? [] : [{ id, name, pitches, level }];
});
