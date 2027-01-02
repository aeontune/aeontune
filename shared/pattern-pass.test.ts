import { describe, expect, it } from 'vitest';
import type { MidiRecordingMode, RecordedMidiNote } from './midi-recording.js';
import { composeProject, DEFAULT_BRIEF } from './music.js';
import { commitProjectEdit, createProjectHistory, undoProjectEdit } from './project-edits.js';
import type { ProjectHistory } from './project-edits.js';
import type { Clip, Project, ProjectNote } from './project.js';

const note = (id: string, startTick: number, pitch = 60, locked = false): ProjectNote => ({
  id,
  startTick,
  durationTicks: 100,
  pitch,
  velocity: 90,
  locked,
  origin: 'user',
});
const played = (startTick: number, pitch = 72, durationTicks = 50): RecordedMidiNote => ({
  startTick,
  durationTicks,
  pitch,
  velocity: 80,
});

function song(locked = false): Project {
  const base = composeProject(DEFAULT_BRIEF, 'song');
  const bar = base.ppq * 4;
  const clip = (id: string, startTick: number): Clip => ({
    id,
    patternId: 'riff',
    trackId: 'lead',
    startTick,
    durationTicks: bar,
    repeat: false,
    transpose: 0,
  });
  return {
    ...base,
    tracks: base.tracks.slice(5, 6).map((track) => ({
      ...track,
      id: 'lead',
      workflow: 'pattern' as const,
      locked,
    })),
    patterns: [
      {
        id: 'riff',
        trackId: 'lead',
        lengthTicks: bar,
        type: 'piano',
        notes: [note('a', 0), note('b', 480, 62, true), note('c', 960, 64)],
      },
    ],
    clips: [clip('first', 0), clip('second', 2 * bar)],
  };
}

const notesOf = ({ patterns }: Project) =>
  patterns[0].notes
    .map(({ pitch, startTick, durationTicks }) => `${pitch}@${startTick}+${durationTicks}`)
    .sort();

function pass(
  history: ProjectHistory,
  mode: MidiRecordingMode,
  notes: RecordedMidiNote[],
  endTick = history.current.patterns[0].lengthTicks,
  startTick = 0,
) {
  return commitProjectEdit(history, {
    type: 'record-pattern-pass',
    expectedRevision: history.current.revisionId,
    trackId: 'lead',
    patternId: 'riff',
    startTick,
    endTick,
    notes,
    mode,
  });
}
const undo = (history: ProjectHistory) => undoProjectEdit(history, history.current.revisionId);
const BEFORE = ['60@0+100', '62@480+100', '64@960+100'];

describe('a pass that is recorded into a pattern', () => {
  it('adds notes in Overdub, in the pattern itself and so in every place', () => {
    const before = song();
    const { current } = pass(createProjectHistory(before), 'overdub', [played(240)]);
    expect(notesOf(current)).toEqual([...BEFORE, '72@240+50']);
    expect(current.clips).toEqual(before.clips);
    expect(current.patterns).toHaveLength(1);
  });

  it('replaces what was there with Replace, but no locked note', () => {
    const { current } = pass(createProjectHistory(song()), 'replace', [played(240)]);
    expect(notesOf(current)).toEqual(['62@480+100', '72@240+50']);
  });

  it('erases with an empty pass of Replace, and one Undo brings the notes back', () => {
    const start = createProjectHistory(song());
    const erased = pass(start, 'replace', []);
    expect(notesOf(erased.current)).toEqual(['62@480+100']);
    expect(erased.past).toHaveLength(1);
    const back = undo(erased);
    expect(back.current.patterns).toEqual(start.current.patterns);
    expect(back.current.clips).toEqual(start.current.clips);
  });

  it('makes one Undo step of each pass that changed something', () => {
    let history = createProjectHistory(song());
    history = pass(history, 'replace', [played(100)]);
    history = pass(history, 'replace', [played(200)]);
    // Halfway through the third pass the recording stops, in front of the note at 200.
    history = pass(history, 'replace', [played(50)], 150);
    expect(history.past).toHaveLength(3);
    expect(notesOf(history.current)).toEqual(['62@480+100', '72@200+50', '72@50+50']);
    history = undo(history);
    expect(notesOf(history.current)).toEqual(['62@480+100', '72@200+50']);
    history = undo(history);
    expect(notesOf(history.current)).toEqual(['62@480+100', '72@100+50']);
    history = undo(history);
    expect(notesOf(history.current)).toEqual(BEFORE);
  });

  it('makes no Undo step of a pass that changed nothing', () => {
    const start = createProjectHistory(song());
    expect(pass(start, 'overdub', []).past).toHaveLength(0);
    const empty = pass(start, 'replace', []);
    expect(pass(empty, 'replace', []).past).toHaveLength(1);
  });

  it('leaves the part that a stopped pass did not reach', () => {
    const { current } = pass(createProjectHistory(song()), 'replace', [], 960);
    expect(notesOf(current)).toEqual(['62@480+100', '64@960+100']);
  });

  it('sounds a pitch once at a time', () => {
    const { current } = pass(createProjectHistory(song()), 'overdub', [
      played(50, 60, 400),
      played(900, 64, 500),
      played(500, 62, 20),
    ]);
    // The old note ends at the new one, the new one at the next, and a locked note stays alone.
    expect(notesOf(current)).toEqual([
      '60@0+50',
      '60@50+400',
      '62@480+100',
      '64@900+60',
      '64@960+100',
    ]);
  });

  it('refuses a locked track and a pass that is longer than the pattern', () => {
    expect(() => pass(createProjectHistory(song(true)), 'replace', [])).toThrow('locked');
    expect(() => pass(createProjectHistory(song()), 'replace', [], 99_999)).toThrow('outside');
  });
});
