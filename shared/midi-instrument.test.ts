import { describe, expect, it } from 'vitest';
import { exportMidi } from './midi.js';
import { isMidiTrack, MIDI_INSTRUMENT_ID, midiChannel, midiPatch } from './midi-instrument.js';
import { composeProject, DEFAULT_BRIEF } from './music.js';
import { applyProjectEdit } from './project-edits.js';
import { parseProjectJson, serializeProject } from './project.js';

describe('MIDI instrument of a track', () => {
  const project = composeProject(DEFAULT_BRIEF, 'midi');
  const drums = project.tracks.find(({ channel }) => channel === 9)!;
  const bass = project.tracks.find(({ channel }) => channel !== 9)!;
  const sound = (trackId: string, revision = project.revisionId, from = project) =>
    applyProjectEdit(from, {
      type: 'set-track-sound',
      expectedRevision: revision,
      trackId,
      presetId: MIDI_INSTRUMENT_ID,
    });

  it('starts on the channel of the track, which is 10 for drums', () => {
    const melodic = sound(bass.id).tracks.find(({ id }) => id === bass.id)!;
    expect(isMidiTrack(melodic)).toBe(true);
    expect(isMidiTrack(bass)).toBe(false);
    expect(midiChannel(melodic)).toBe(bass.channel + 1);
    const drum = sound(drums.id).tracks.find(({ id }) => id === drums.id)!;
    // The track stays a drum track with its drum notes. Only its sound is external.
    expect(drum.channel).toBe(9);
    expect(midiChannel(drum)).toBe(10);
  });

  it('saves the chosen channel in the patch of the track, as one edit that Undo knows', () => {
    const midi = sound(bass.id);
    const saved = applyProjectEdit(midi, {
      type: 'set-track-patch',
      expectedRevision: midi.revisionId,
      trackId: bass.id,
      patch: midiPatch(7),
    });
    const track = parseProjectJson(serializeProject(saved)).tracks.find(
      ({ id }) => id === bass.id,
    )!;
    expect(track.patch).toEqual({ program: 'external', values: { channel: 7 } });
    expect(midiChannel(track)).toBe(7);
    // Nothing of the devices of a computer is in the project.
    expect(serializeProject(saved)).not.toMatch(/port|input|output|device/i);
    // Another sound drops the patch, so the channel starts over.
    const back = sound(
      bass.id,
      saved.revisionId + 1,
      applyProjectEdit(saved, {
        type: 'set-track-sound',
        expectedRevision: saved.revisionId,
        trackId: bass.id,
        presetId: 'pluck',
      }),
    );
    expect(midiChannel(back.tracks.find(({ id }) => id === bass.id)!)).toBe(bass.channel + 1);
  });

  it('keeps the channel between 1 and 16 whatever a file holds', () => {
    const channel = (value: number) =>
      midiChannel({ channel: 3, patch: { program: 'external', values: { channel: value } } });
    expect([1, 16, 0, -4, 17, 99, 9.6, Number.NaN, Infinity].map(channel)).toEqual([
      1, 16, 1, 1, 16, 16, 10, 4, 4,
    ]);
    expect(midiChannel({ channel: 3, patch: { program: 'external', values: {} } })).toBe(4);
    for (const bad of [0, 17, 1.5, Number.NaN]) expect(() => midiPatch(bad)).toThrow(RangeError);
    // A file with a channel that is no number is not a project.
    const midi = sound(bass.id);
    const json = JSON.parse(serializeProject(midi)) as {
      tracks: { id: string; patch?: unknown }[];
    };
    json.tracks.find(({ id }) => id === bass.id)!.patch = {
      program: 'external',
      values: { channel: '7' },
    };
    expect(() => parseProjectJson(JSON.stringify(json))).toThrow('Invalid project');
  });

  it('refuses to change the channel of a locked track', () => {
    const midi = sound(bass.id);
    const locked = {
      ...midi,
      tracks: midi.tracks.map((track) =>
        track.id === bass.id ? { ...track, locked: true } : track,
      ),
    };
    expect(() =>
      applyProjectEdit(locked, {
        type: 'set-track-patch',
        expectedRevision: locked.revisionId,
        trackId: bass.id,
        patch: midiPatch(2),
      }),
    ).toThrow('locked');
  });

  it('leaves the exported MIDI file as it is', () => {
    const before = exportMidi(project);
    let midi = sound(bass.id);
    midi = sound(drums.id, midi.revisionId, midi);
    midi = applyProjectEdit(midi, {
      type: 'set-track-patch',
      expectedRevision: midi.revisionId,
      trackId: bass.id,
      patch: midiPatch(16),
    });
    // The file keeps the channel of each track. The chosen channel is for the live output.
    expect(exportMidi(midi)).toEqual(before);
  });
});
