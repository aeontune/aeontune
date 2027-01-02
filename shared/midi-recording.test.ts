import { describe, expect, it } from 'vitest';
import { composeProject, DEFAULT_BRIEF } from './music.js';
import { compileProject } from './project.js';
import type { Project, ProjectNote } from './project.js';
import {
  applyProjectEdit,
  commitProjectEdit,
  createProjectHistory,
  undoProjectEdit,
} from './project-edits.js';
import type { MidiRecordingMode } from './midi-recording.js';

const note = (id: string, startTick: number, locked = false): ProjectNote => ({
  id,
  startTick,
  durationTicks: 10,
  pitch: 60,
  velocity: 90,
  locked,
  origin: 'user',
});

function song(): Project {
  const base = composeProject(DEFAULT_BRIEF, 'song');
  return {
    ...base,
    tracks: base.tracks.slice(5, 6).map((track) => ({ ...track, id: 'lead' })),
    patterns: [
      { id: 'source', lengthTicks: 100, notes: [note('a', 5), note('b', 25, true), note('c', 35)] },
    ],
    clips: [
      {
        id: 'loop',
        patternId: 'source',
        trackId: 'lead',
        startTick: 0,
        durationTicks: 300,
        repeat: true,
        transpose: 2,
      },
      {
        id: 'shared',
        patternId: 'source',
        trackId: 'lead',
        startTick: 400,
        durationTicks: 100,
        repeat: false,
        transpose: 0,
      },
    ],
  };
}

const pass = (
  project: Project,
  mode: MidiRecordingMode,
  notes = [{ startTick: 106, durationTicks: 50, pitch: 65, velocity: 72 }],
) => ({
  type: 'record-midi-pass' as const,
  expectedRevision: project.revisionId,
  trackId: 'lead',
  startTick: 105,
  endTick: 135,
  notes,
  mode,
});

const heard = (project: Project) =>
  compileProject(project).tracks[0].notes.map(({ tick, duration, pitch }) => [
    tick,
    duration,
    pitch,
  ]);

describe('recording a MIDI pass', () => {
  it('overdubs user notes without updating the played pattern', () => {
    const before = song();
    const recorded = applyProjectEdit(before, pass(before, 'overdub'));
    expect(heard(recorded)).toContainEqual([106, 29, 65]);
    expect(heard(recorded)).toContainEqual([105, 10, 62]);
    expect(recorded.patterns[0]).toEqual(before.patterns[0]);
    expect(recorded.patterns.at(-1)?.notes[0].origin).toBe('user');
  });

  it('replaces only starts inside the pass, keeps locks and respects shared patterns', () => {
    const before = song();
    const recorded = applyProjectEdit(before, pass(before, 'replace', []));
    expect(heard(recorded)).toEqual(heard(before).filter(([tick]) => tick !== 105));
    expect(recorded.patterns[0]).toEqual(before.patterns[0]);
  });

  it('ignores an empty overdub for undo history', () => {
    const before = song();
    const history = createProjectHistory(before);
    expect(commitProjectEdit(history, pass(before, 'overdub', []))).toBe(history);
  });

  it('commits one undo step per pass, including a partial pass', () => {
    const before = song();
    const first = commitProjectEdit(createProjectHistory(before), pass(before, 'overdub'));
    const second = commitProjectEdit(first, pass(first.current, 'replace', []));
    expect(heard(second.current)).not.toContainEqual([106, 29, 65]);
    expect(heard(undoProjectEdit(second, second.current.revisionId).current)).toEqual(
      heard(first.current),
    );
  });
});
