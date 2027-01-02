import type { Project, ProjectGroup, ProjectTrack } from '../../shared/project.js';
import type { Channel } from '../preview.js';

/** What the mixer changes of a channel. In Pattern Play these changes last until the user leaves. */
const MIXED = ['muted', 'solo', 'gain', 'trimDb', 'pan', 'filter', 'tone', 'effects'] as const;

/**
 * The project as the mixer shows it in Pattern Play: with the changes of the performance, and
 * without lanes, which belong to places in the song. It is never saved.
 */
export function liveProject(
  project: Project,
  changes: ReadonlyMap<string, Partial<Channel>>,
): Project {
  function heard<T extends ProjectTrack | ProjectGroup>(owner: T): T {
    const changed = changes.get(owner.id);
    return {
      ...owner,
      ...(changed &&
        Object.fromEntries(MIXED.flatMap((key) => (key in changed ? [[key, changed[key]]] : [])))),
      automation: undefined,
    };
  }
  return {
    ...project,
    tracks: project.tracks.map(heard),
    ...(project.groups && { groups: project.groups.map(heard) }),
  };
}
