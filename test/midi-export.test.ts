import { parseMidi } from 'midi-file';
import type { MidiEvent } from 'midi-file';
import { describe, expect, it } from 'vitest';
import { GM_ENGINE_ID, GM_KIT_ID, GM_PROGRAMS, gmProgramId } from '../shared/general-midi.js';
import { exportMidi } from '../shared/midi.js';
import { compose, composeProject } from '../shared/music.js';
import type { Note, Song } from '../shared/music.js';
import { applyProjectEdit } from '../shared/project-edits.js';
import type { Project, ProjectTrack } from '../shared/project.js';
import { REFERENCE_BRIEFS } from './fixtures/reference-briefs.js';

const withTicks = (events: MidiEvent[]) => {
  let tick = 0;
  return events.map((event) => ({ tick: (tick += event.deltaTime), event }));
};

/** Pair note-ons with note-offs in file order, as a DAW importer does. */
function decodeNotes(events: MidiEvent[]) {
  const open = new Map<number, Note>();
  const notes: Note[] = [];
  const channels = new Set<number>();
  for (const { tick, event } of withTicks(events)) {
    if (event.type === 'noteOn') {
      expect(open.has(event.noteNumber)).toBe(false);
      const note = { pitch: event.noteNumber, tick, duration: 0, velocity: event.velocity };
      open.set(event.noteNumber, note);
      notes.push(note);
      channels.add(event.channel);
    } else if (event.type === 'noteOff') {
      const note = open.get(event.noteNumber);
      expect(note).toBeDefined();
      note!.duration = tick - note!.tick;
      open.delete(event.noteNumber);
    }
  }
  expect(open.size).toBe(0);
  return { notes, channels: [...channels] };
}

const order = (notes: Note[]) =>
  [...notes].sort((a, b) => a.tick - b.tick || a.pitch - b.pitch || a.duration - b.duration);

const counts: Record<string, number[]> = {
  'progressive-house': [96, 88, 44, 120, 72, 128],
  'melodic-house-techno': [96, 88, 44, 120, 72, 128],
  trance: [96, 88, 44, 80, 72, 128],
};

describe.each(Object.entries(REFERENCE_BRIEFS))(
  'MIDI export decoded independently: %s',
  (id, brief) => {
    const song = compose(brief);
    const midi = parseMidi(exportMidi(song));

    it('writes the header, tempo, meter and section markers', () => {
      expect(midi.header).toMatchObject({ format: 1, numTracks: 7, ticksPerBeat: 480 });
      const conductor = withTicks(midi.tracks[0]);
      const find = (type: MidiEvent['type']) =>
        conductor.filter(({ event }) => event.type === type);
      expect(find('trackName')).toMatchObject([{ tick: 0, event: { text: brief.title } }]);
      expect(find('setTempo')).toMatchObject([
        { tick: 0, event: { microsecondsPerBeat: Math.round(60_000_000 / brief.bpm) } },
      ]);
      expect(find('timeSignature')).toMatchObject([
        { tick: 0, event: { numerator: 4, denominator: 4 } },
      ]);
      expect(
        find('marker').map(({ tick, event }) => [tick, 'text' in event && event.text]),
      ).toEqual([
        [0, 'Intro'],
        [15360, 'A'],
        [30720, 'Breakdown'],
        [46080, 'B / Outro'],
      ]);
    });

    it('preserves every note, track name and channel, with equal track lengths', () => {
      for (const [index, track] of song.tracks.entries()) {
        const events = midi.tracks[index + 1];
        expect(events[0]).toMatchObject({ type: 'trackName', text: track.name });
        const decoded = decodeNotes(events);
        expect(order(decoded.notes)).toEqual(order(track.notes));
        expect(decoded.channels).toEqual([track.channel]);
        expect(withTicks(events).at(-1)).toMatchObject({
          tick: song.duration,
          event: { type: 'endOfTrack' },
        });
      }
      expect(song.tracks.map((track) => track.notes.length)).toEqual(counts[id]);
    });

    it('uses General MIDI kick, closed hat and hand clap on channel 10', () => {
      const drums = midi.tracks.slice(1, 4).map((events) => decodeNotes(events));
      expect(drums.map(({ notes }) => [...new Set(notes.map(({ pitch }) => pitch))])).toEqual([
        [36],
        [42],
        [39],
      ]);
      expect(drums.flatMap(({ channels }) => channels)).toEqual([9, 9, 9]);
    });

    it('exports the same bytes from the editable project', () => {
      expect(exportMidi(composeProject(brief, 'reference'))).toEqual(exportMidi(song));
    });
  },
);

it.each([
  ['progressive-house', [29, 37, 32, 39]],
  ['melodic-house-techno', [33, 38, 41, 40]],
  ['trance', [38, 34, 36, 33]],
])('plays the %s bass in its intended octave', (id, pitches) => {
  const bass = compose(REFERENCE_BRIEFS[id]).tracks.find((track) => track.id === 'bass')!;
  expect([...new Set(bass.notes.map(({ pitch }) => pitch))]).toEqual(pitches);
});

it('keeps the generated bass between E1 and A#2 in every key', () => {
  for (const mode of ['major', 'minor'] as const) {
    for (let root = 0; root < 12; root++) {
      for (let chord = 0; chord < 7; chord++) {
        const brief = {
          ...REFERENCE_BRIEFS.trance,
          mode,
          root,
          chordDegrees: Array(4).fill(chord),
        };
        const bass = compose(brief).tracks.find((track) => track.id === 'bass')!;
        const pitches = new Set(bass.notes.map(({ pitch }) => pitch));
        expect(pitches.size).toBe(1);
        const [pitch] = pitches;
        expect(pitch).toBeGreaterThanOrEqual(28);
        expect(pitch).toBeLessThanOrEqual(46);
        expect(pitch % 12).toBe(compose(brief).tracks[4].notes[0].pitch % 12);
      }
    }
  }
});

describe('MIDI export edge cases', () => {
  it('ends a repeated pitch before restarting it, and keeps UTF-8 names', () => {
    const song: Song = {
      ...compose(REFERENCE_BRIEFS.trance),
      tracks: [
        {
          id: 'lead',
          name: 'Yö',
          channel: 2,
          notes: [
            { pitch: 60, tick: 240, duration: 240, velocity: 90 },
            { pitch: 60, tick: 0, duration: 240, velocity: 100 },
          ],
        },
      ],
    };
    const [, events] = parseMidi(exportMidi(song)).tracks;
    expect(decodeNotes(events).notes).toEqual(order(song.tracks[0].notes));
    const [name] = events;
    if (name.type !== 'trackName') throw new Error('Missing track name');
    expect(Buffer.from(name.text, 'latin1').toString('utf8')).toBe('Yö');
  });
});

describe('MIDI export of General MIDI programs', () => {
  const brief = REFERENCE_BRIEFS.trance;
  const plain = composeProject(brief, 'general-midi');
  const plainBytes = exportMidi(plain);
  const withTracks = (change: (track: ProjectTrack) => Partial<ProjectTrack>): Project => ({
    ...plain,
    tracks: plain.tracks.map((track) => ({ ...track, ...change(track) })),
  });
  const general = (trackId: string, program?: string) =>
    withTracks((track) =>
      track.id === trackId
        ? { presetId: GM_ENGINE_ID, ...(program && { patch: { program, values: {} } }) }
        : {},
    );
  const programChanges = (bytes: Uint8Array) =>
    parseMidi(bytes).tracks.map((events) =>
      withTicks(events).flatMap(({ tick, event }) =>
        event.type === 'programChange' ? [[tick, event.channel, event.programNumber]] : [],
      ),
    );

  it('writes no Program Change for a project without the General MIDI instrument', () => {
    expect(programChanges(plainBytes)).toEqual([[], [], [], [], [], [], []]);
    // The sounds and patches of other instruments leave the file byte for byte as it was.
    const sounds: Record<string, Partial<ProjectTrack>> = {
      lead: { presetId: 'otava', patch: { program: 'gm-074-flute', values: { cutoff: 0.4 } } },
      bass: { presetId: 'acid' },
      chords: { presetId: 'ukko', patch: { program: 'thunder-wobble', values: {} } },
    };
    const others = withTracks((track) => sounds[track.id] ?? {});
    expect(exportMidi(others)).toEqual(plainBytes);
    expect(exportMidi(compose(brief))).toEqual(plainBytes);
  });

  it('writes the program of a General MIDI track on its channel before the first note', () => {
    const bytes = exportMidi(general('lead', 'gm-082-lead-2-sawtooth'));
    // conductor, kick, hats, clap, bass, chords, lead
    expect(programChanges(bytes)).toEqual([[], [], [], [], [], [], [[0, 2, 81]]]);
    const lead = parseMidi(bytes).tracks[6];
    expect(lead[0]).toMatchObject({ type: 'trackName', text: 'Lead / Arpeggio', deltaTime: 0 });
    expect(lead[1]).toEqual({ deltaTime: 0, type: 'programChange', channel: 2, programNumber: 81 });
    expect(lead.findIndex(({ type }) => type === 'noteOn')).toBeGreaterThan(1);

    // The file is the old one with three more bytes: a delta of zero, the status and the number.
    expect(bytes).toHaveLength(plainBytes.length + 3);
    const at = bytes.findIndex(
      (byte, index) => byte === 0xc2 && bytes[index - 1] === 0 && bytes[index + 1] === 81,
    );
    const without = [...bytes.slice(0, at - 1), ...bytes.slice(at + 2)];
    const expected = [...plainBytes];
    // The four bytes before the track name hold the length of the chunk.
    const chunk = Buffer.from(bytes).lastIndexOf('MTrk') + 4;
    expected[chunk + 3] += 3;
    without[chunk + 3] = expected[chunk + 3];
    expect(expected[chunk + 3]).toBeLessThan(256);
    expect(without).toEqual(expected);

    // Everything but the Program Change decodes as before.
    const original = parseMidi(plainBytes);
    const decoded = parseMidi(bytes);
    expect(decoded.header).toEqual(original.header);
    expect(
      decoded.tracks.map((events) => events.filter(({ type }) => type !== 'programChange')),
    ).toEqual(original.tracks);
  });

  it('writes the first program for a General MIDI track without a patch', () => {
    expect(programChanges(exportMidi(general('bass')))).toEqual([
      [],
      [],
      [],
      [],
      [[0, 0, 0]],
      [],
      [],
    ]);
    const unknown = general('bass', 'plough-pluck');
    expect(programChanges(exportMidi(unknown))[4]).toEqual([[0, 0, 0]]);
  });

  it('exports each of the 128 programs as its own number', () => {
    for (const { id, number } of GM_PROGRAMS) {
      expect(gmProgramId(number)).toBe(id);
      expect(programChanges(exportMidi(general('chords', id)))[5]).toEqual([[0, 1, number]]);
    }
  });

  it('follows the sound and the program through project edits', () => {
    const sounded = applyProjectEdit(plain, {
      type: 'set-track-sound',
      expectedRevision: plain.revisionId,
      trackId: 'lead',
      presetId: GM_ENGINE_ID,
    });
    expect(programChanges(exportMidi(sounded))[6]).toEqual([[0, 2, 0]]);
    const patched = applyProjectEdit(sounded, {
      type: 'set-track-patch',
      expectedRevision: sounded.revisionId,
      trackId: 'lead',
      patch: { program: 'gm-041-violin', values: { volume: -6, bright: 0.5 } },
    });
    expect(programChanges(exportMidi(patched))[6]).toEqual([[0, 2, 40]]);
    // Another sound drops the patch and the program with it.
    const back = applyProjectEdit(patched, {
      type: 'set-track-sound',
      expectedRevision: patched.revisionId,
      trackId: 'lead',
      presetId: 'pluck',
    });
    expect(back.tracks.find(({ id }) => id === 'lead')?.patch).toBeUndefined();
    expect(exportMidi(back)).toEqual(plainBytes);
  });

  it('keeps drum tracks on channel 10 without a program, with the General MIDI kit too', () => {
    const drums = withTracks((track) => (track.channel === 9 ? { presetId: GM_KIT_ID } : {}));
    const bytes = exportMidi(drums);
    expect(bytes).toEqual(plainBytes);
    const decoded = parseMidi(bytes)
      .tracks.slice(1, 4)
      .map((events) => decodeNotes(events));
    expect(decoded.flatMap(({ channels }) => channels)).toEqual([9, 9, 9]);
    // A drum track never names a program, whatever its sound says.
    const odd = withTracks((track) => (track.id === 'kick' ? { presetId: GM_ENGINE_ID } : {}));
    expect(exportMidi(odd)).toEqual(plainBytes);
  });

  it('gives every General MIDI track of a song its own Program Change', () => {
    const project = withTracks((track) =>
      track.channel === 9
        ? {}
        : {
            presetId: GM_ENGINE_ID,
            patch: {
              program:
                { bass: 'gm-034-electric-bass-finger', chords: 'gm-049-string-ensemble-1' }[
                  track.id
                ] ?? 'gm-081-lead-1-square',
              values: {},
            },
          },
    );
    expect(programChanges(exportMidi(project))).toEqual([
      [],
      [],
      [],
      [],
      [[0, 0, 33]],
      [[0, 1, 48]],
      [[0, 2, 80]],
    ]);
  });
});
