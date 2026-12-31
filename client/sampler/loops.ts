import type { AudioAsset, ProjectTrack } from '../../shared/project.js';
import { trackLoops } from '../../shared/sampler.js';
import type { EngineLoops, EngineSample } from '../engines/engine.js';

/** What the sampler of a track plays: its loops whose sound is at hand. Undefined without any. */
export function engineLoops(
  track: ProjectTrack,
  assets: readonly AudioAsset[] = [],
  buffers: ReadonlyMap<string, AudioBuffer>,
): EngineLoops | undefined {
  const loops = new Map<string, EngineSample>();
  for (const [id, { audioId, slices }] of trackLoops(track)) {
    const asset = assets.find((item) => item.id === audioId);
    const buffer = asset && buffers.get(audioId);
    if (buffer) loops.set(id, { buffer, sampleRate: asset.sampleRate, slices });
  }
  return loops.size ? loops : undefined;
}

/** The recordings of the loops of a track, by the ID of the loop */
export const loopRecordings = (track: ProjectTrack): ReadonlyMap<string, string> =>
  new Map([...trackLoops(track)].map(([id, { audioId }]) => [id, audioId]));
