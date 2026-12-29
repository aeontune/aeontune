import { parseMidi } from 'midi-file';
import type { MidiEvent } from 'midi-file';
import { describe, expect, it } from 'vitest';
import { exportMidi } from '../shared/midi.js';
import { compose, composeProject } from '../shared/music.js';
import type { Note, Song } from '../shared/music.js';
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
