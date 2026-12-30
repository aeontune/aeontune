import type { Project, ProjectTrack } from '../../shared/project.js';
import { barPosition } from '../editor-controls.js';
import type { EditProject } from '../editor-controls.js';
import { clipSeconds, duplicateAudioClip } from './audio-lane.js';
import type { AudioTracks } from './use-audio-tracks.js';

/**
 * What the editor panel shows for an audio track, which has no notes: its clips in the order
 * that they play, with what can be done to each.
 */
export function AudioEditor({
  project,
  track,
  audio,
  edit,
}: {
  project: Project;
  track: ProjectTrack;
  audio: AudioTracks;
  edit: EditProject;
}) {
  const assets = new Map((project.audio ?? []).map((asset) => [asset.id, asset]));
  const clips = (project.audioClips ?? [])
    .filter(({ trackId }) => trackId === track.id)
    .sort((a, b) => a.startTick - b.startTick);
  if (!clips.length)
    return (
      <p>
        This track plays recordings. Record a take or import an MP3 or a WAV file from its module in
        Instruments, tap an empty bar of the track, or drop a file on it.
      </p>
    );
  return (
    <ul className="audio-clip-list" aria-label={`Clips of ${track.name}`}>
      {clips.map((clip) => {
        const asset = assets.get(clip.audioId)!;
        const state = audio.state(asset.id);
        const copy = duplicateAudioClip(project, clip);
        return (
          <li key={clip.id} data-state={state}>
            <strong>{asset.name}</strong>
            <span>
              Bar {barPosition(clip.startTick, project.ppq)} · {clipSeconds(project, asset, clip)}
              {state === 'missing' && ' · Its sound is not in this browser, so it is silent here'}
              {state === 'loading' && ' · Loading'}
            </span>
            <span className="button-group">
              <button
                type="button"
                disabled={track.locked || !copy}
                title="Play it again right after itself"
                onClick={() => copy && edit(copy)}
              >
                Duplicate
              </button>
              <button
                type="button"
                disabled={track.locked}
                onClick={() => edit({ type: 'delete-audio-clip', clipId: clip.id })}
              >
                Remove
              </button>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
