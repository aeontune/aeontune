import type { Project, ProjectTrack } from '../../shared/project.js';
import { barPosition } from '../editor-controls.js';
import type { EditProject } from '../editor-controls.js';
import { clipSeconds, duplicateAudioClip } from './audio-lane.js';
import { ClipLevelControls } from './clip-level-controls.js';
import { ImportStatus } from './import-status.js';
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
  const clips = (project.audioClips ?? []).filter(({ trackId }) => trackId === track.id);
  const takeGroups = new Map<string, typeof clips>();
  for (const clip of clips) {
    if (!clip.takeGroupId) continue;
    const takes = takeGroups.get(clip.takeGroupId) ?? [];
    takes.push(clip);
    takeGroups.set(clip.takeGroupId, takes);
  }
  const shownGroups = new Set<string>();
  const ordered = [...clips]
    .sort((a, b) => a.startTick - b.startTick)
    .flatMap((clip) => {
      if (!clip.takeGroupId) return [clip];
      if (shownGroups.has(clip.takeGroupId)) return [];
      shownGroups.add(clip.takeGroupId);
      return takeGroups.get(clip.takeGroupId) ?? [];
    });
  const problem = audio.problem(track.id);
  // The module of the track says the same, but it can be out of view when files are dropped.
  const status = (problem || audio.busy === track.id) && (
    <p role="status" className="audio-import-status" data-problem={problem ? true : undefined}>
      {problem || <ImportStatus track={track} audio={audio} />}
    </p>
  );
  if (!clips.length)
    return (
      <>
        {status}
        <p>
          This track plays recordings. Record a take or import MP3 or WAV files from its module in
          Instruments, tap an empty bar of the track, or drop files on it. Several files at once get
          an audio track each.
        </p>
      </>
    );
  return (
    <>
      {status}
      <ul className="audio-clip-list" aria-label={`Clips of ${track.name}`}>
        {ordered.map((clip) => {
          const asset = assets.get(clip.audioId)!;
          const state = audio.state(asset.id);
          const copy = duplicateAudioClip(project, clip);
          const groupId = clip.takeGroupId;
          const takes = groupId ? takeGroups.get(groupId) : undefined;
          const number = takes ? takes.indexOf(clip) + 1 : undefined;
          const select = (enabledClipIds: string[]) =>
            groupId &&
            edit({
              type: 'set-audio-takes',
              trackId: track.id,
              takeGroupId: groupId,
              enabledClipIds,
            });
          return (
            <li key={clip.id} data-state={state}>
              <strong>
                {number === undefined ? asset.name : `Take ${number} of ${takes?.length}`}
              </strong>
              {takes && (
                <span className="button-group">
                  <label>
                    <input
                      type="checkbox"
                      checked={clip.takeEnabled !== false}
                      disabled={track.locked}
                      onChange={(event) =>
                        select(
                          takes
                            .filter((take) =>
                              take === clip
                                ? event.currentTarget.checked
                                : take.takeEnabled !== false,
                            )
                            .map(({ id }) => id),
                        )
                      }
                    />
                    Play take {number}
                  </label>
                  <button type="button" disabled={track.locked} onClick={() => select([clip.id])}>
                    Audition take {number}
                  </button>
                </span>
              )}
              <span>
                Bar {barPosition(clip.startTick, project.ppq)} · {clipSeconds(project, asset, clip)}
                {state === 'missing' && ' · Its sound is not in this browser, so it is silent here'}
                {state === 'loading' && ' · Loading'}
              </span>
              <ClipLevelControls
                project={project}
                clip={clip}
                label={`${asset.name} at ${barPosition(clip.startTick, project.ppq)}`}
                disabled={track.locked}
                commit={(level) => edit({ type: 'set-audio-clip-level', clipId: clip.id, level })}
              />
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
    </>
  );
}
