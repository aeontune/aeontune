import type { MidiRecordingMode, RecordedMidiNote } from '../../shared/midi-recording.js';
import type { ProjectEdit } from '../../shared/project-edits.js';
import type { Project } from '../../shared/project.js';

export type { MidiRecordingMode, RecordedMidiNote };

export function buildMidiRecordingPass(
  project: Project,
  trackId: string,
  startTick: number,
  endTick: number,
  notes: readonly RecordedMidiNote[],
  mode: MidiRecordingMode,
): ProjectEdit {
  return {
    type: 'record-midi-pass',
    expectedRevision: project.revisionId,
    trackId,
    startTick,
    endTick,
    notes,
    mode,
  };
}
