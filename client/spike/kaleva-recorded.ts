// The recordings that Kaleva played up to version 0.1.117, for the listening page of issue 227.
// The studio does not load them. Everything here goes away when the comparison is over.
import { voices } from '../drum-sounds.js';
import type { Samples } from '../drum-kit.js';
import { RECORDED_LEVELS } from './kaleva-levels.js';

const files = import.meta.glob<string>('../samples/909/*.wav', {
  query: '?inline',
  import: 'default',
});

/** The recorded kit with the levels that it had, as `decodeKit` gave it */
export async function decodeRecorded(context: BaseAudioContext): Promise<Samples> {
  const samples = new Map<number, { buffer: AudioBuffer; level: number }>();
  await Promise.all(
    voices.map(async ({ id, pitches }) => {
      const level = RECORDED_LEVELS[id];
      if (level === undefined) return;
      const response = await fetch(await files[`../samples/909/${id}.wav`]());
      if (!response.ok) throw new Error('Sample unavailable');
      const buffer = await context.decodeAudioData(await response.arrayBuffer());
      for (const pitch of pitches) samples.set(pitch, { buffer, level });
    }),
  );
  return samples;
}
