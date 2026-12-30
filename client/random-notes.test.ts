import { describe, expect, it } from 'vitest';
import { composeProject, DEFAULT_BRIEF } from '../shared/music.js';
import { applyProjectEdit } from '../shared/project-edits.js';
import { rangeNotes } from '../shared/range-edits.js';
import { barsLabel, randomNotesEdit, randomPart, wholeBars } from './random-notes.js';

const BAR = 1920;
const track = (role: string, presetId: string | null = null, program?: string) => ({
  role,
  presetId,
  ...(program && { patch: { program, values: {} } }),
});

describe('the part that random notes write', () => {
  it('follows the role of the track', () => {
    expect(randomPart(track('bass'))).toBe('bass');
    expect(randomPart(track('bass', 'otava', 'north-lead'))).toBe('bass');
    expect(randomPart(track('chords'))).toBe('pad');
    expect(randomPart(track('chords', 'ukko', 'northern-pad'))).toBe('pad');
    expect(randomPart(track('chords', 'otava', 'warehouse-stab'))).toBe('chords');
    expect(randomPart(track('lead'))).toBe('melody');
    expect(randomPart(track('lead', 'ukko', 'glass-pluck'))).toBe('melody');
  });

  it('follows the program of a synth engine on other tracks', () => {
    expect(randomPart(track('instrument'))).toBe('melody');
    expect(randomPart(track('instrument', 'otava', 'rolling-bass'))).toBe('bass');
    expect(randomPart(track('instrument', 'ukko', 'thunder-wobble'))).toBe('bass');
    expect(randomPart(track('instrument', 'ukko', 'sub-sine'))).toBe('bass');
    expect(randomPart(track('instrument', 'otava', 'seven-sisters'))).toBe('pad');
    expect(randomPart(track('instrument', 'otava', 'organ-stab'))).toBe('chords');
    expect(randomPart(track('instrument', 'otava', 'north-lead'))).toBe('melody');
    expect(randomPart(track('instrument', 'ukko', 'phase-pluck'))).toBe('melody');
    // The first program of an engine is the sound of a track without a patch.
    expect(randomPart(track('instrument', 'otava'))).toBe('pad');
  });

  it('holds chords for an arpeggiator to play', () => {
    expect(randomPart(track('instrument', 'otava', 'plough-pluck'))).toBe('pad');
    expect(randomPart(track('lead', 'otava', 'gate-runner'))).toBe('pad');
    // The arpeggiator can be turned off on the panel.
    const off = { program: 'plough-pluck', values: { arpMode: 0 } };
    expect(randomPart({ role: 'lead', presetId: 'otava', patch: off })).toBe('melody');
    const on = { program: 'north-lead', values: { arpMode: 1 } };
    expect(randomPart({ role: 'lead', presetId: 'otava', patch: on })).toBe('pad');
  });
});

describe('the bars that random notes fill', () => {
  const song = { ppq: 480 as const, durationTicks: 8 * BAR };

  it('takes the whole bars that a clip touches, inside the song', () => {
    expect(wholeBars(song, { startTick: 2 * BAR, durationTicks: 2 * BAR })).toEqual({
      startTick: 2 * BAR,
      durationTicks: 2 * BAR,
    });
    expect(wholeBars(song, { startTick: BAR + 480, durationTicks: BAR })).toEqual({
      startTick: BAR,
      durationTicks: 2 * BAR,
    });
    expect(wholeBars(song, { startTick: 6 * BAR, durationTicks: 8 * BAR })).toEqual({
      startTick: 6 * BAR,
      durationTicks: 2 * BAR,
    });
    expect(wholeBars(song, { startTick: 8 * BAR, durationTicks: BAR })).toBeUndefined();
    // A song that ends inside a bar has no whole bar there.
    expect(
      wholeBars({ ppq: 480, durationTicks: BAR + 100 }, { startTick: BAR, durationTicks: BAR }),
    ).toBeUndefined();
  });

  it('names the bars', () => {
    expect(barsLabel(song, { startTick: 4 * BAR, durationTicks: BAR })).toBe('bar 5');
    expect(barsLabel(song, { startTick: 4 * BAR, durationTicks: 4 * BAR })).toBe('bars 5–8');
  });

  it('makes an edit that the project accepts for each melodic track', () => {
    const project = composeProject(DEFAULT_BRIEF, 'song');
    for (const item of project.tracks.filter(({ channel }) => channel !== 9)) {
      const range = { startTick: 8 * BAR, durationTicks: 4 * BAR };
      const edit = randomNotesEdit(project, item, range);
      expect(edit).toMatchObject({ type: 'replace-range', ...range });
      const next = applyProjectEdit(project, { ...edit, expectedRevision: project.revisionId });
      const notes = rangeNotes(next, { ...range, trackId: item.id });
      expect(notes.map(({ pitch, startTick }) => [startTick, pitch])).toEqual(
        edit.tracks[0].notes.map(({ pitch, startTick }) => [startTick, pitch]),
      );
    }
  });
});
