import { voices } from './drum-sounds.js';
import type { Kit } from './drum-sounds.js';
import { isSynthKit, renderDrum } from './drum-synth/index.js';

// The names and levels of the sounds are apart, because tools read them outside Vite.
export * from './drum-sounds.js';
export type Samples = ReadonlyMap<number, { buffer: AudioBuffer; level: number }>;

// Keep the samples out of the landing bundle and load each as a lazy Vite
// module so the production and isolated preview builds use identical assets.
const files = import.meta.glob<string>('./samples/*/*.wav', {
  query: '?inline',
  import: 'default',
});

export async function decodeKit(kit: Kit, context: BaseAudioContext): Promise<Samples> {
  const samples = new Map<number, { buffer: AudioBuffer; level: number }>();
  if (isSynthKit(kit)) {
    for (const { id, pitches, levels } of voices) {
      const level = levels[kit];
      if (level === undefined) continue;
      const rendered = renderDrum(kit, id, context.sampleRate);
      const buffer = context.createBuffer(1, rendered.length, context.sampleRate);
      buffer.getChannelData(0).set(rendered);
      for (const pitch of pitches) samples.set(pitch, { buffer, level });
    }
    return samples;
  }
  await Promise.all(
    voices.map(async ({ id, pitches, levels }) => {
      const level = levels[kit];
      if (level === undefined) return;
      const url = await files['./samples/' + kit.slice(3) + '/' + id + '.wav']();
      const response = await fetch(url);
      if (!response.ok) throw new Error('Sample unavailable');
      const buffer = await context.decodeAudioData(await response.arrayBuffer());
      for (const pitch of pitches) samples.set(pitch, { buffer, level });
    }),
  );
  return samples;
}
