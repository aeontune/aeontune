import type { ProjectTrack } from '../../shared/project.js';
import type { AudioTracks } from './use-audio-tracks.js';

/** What an import or the end of a recording is at */
export function ImportStatus({ track, audio }: { track: ProjectTrack; audio: AudioTracks }) {
  const { importing } = audio;
  return importing?.trackId === track.id
    ? `Reading file ${importing.file} of ${importing.files}: ${importing.name}`
    : 'Adding the clip…';
}
