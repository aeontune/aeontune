import { trackGmProgram } from './general-midi.js';
import type { Song } from './music.js';
import { compileProject } from './project.js';
import type { Project } from './project.js';

const ascii = (text: string) => Array.from(new TextEncoder().encode(text));
const u16 = (n: number) => [(n >>> 8) & 255, n & 255];
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

export function vlq(value: number): number[] {
  if (!Number.isInteger(value) || value < 0 || value > 0x0fffffff) {
    throw new Error('Invalid MIDI delta');
  }
  const bytes = [value & 127];
  while ((value >>>= 7) > 0) bytes.unshift((value & 127) | 128);
  return bytes;
}

interface Event {
  tick: number;
  order: number;
  bytes: number[];
}

function meta(type: number, data: number[]) {
  return [255, type, ...vlq(data.length), ...data];
}

function chunk(events: Event[], end: number) {
  let previous = 0;
  const data: number[] = [];
  events.sort((a, b) => a.tick - b.tick || a.order - b.order);
  for (const event of events) {
    data.push(...vlq(event.tick - previous), ...event.bytes);
    previous = event.tick;
  }
  data.push(...vlq(end - previous), 255, 47, 0);
  return [...ascii('MTrk'), ...u32(data.length), ...data];
}

export function exportMidi(input: Song | Project): Uint8Array {
  const song =
    'brief' in input
      ? { ...input, title: input.brief.title, bpm: input.brief.bpm }
      : compileProject(input);
  // Only a track that plays the General MIDI instrument names a program. Every other sound of
  // the studio has no General MIDI number, and its track is written without one.
  const programs = new Map(
    'brief' in input ? [] : input.tracks.map((track) => [track.id, trackGmProgram(track)]),
  );
  const tempo = Math.round(60000000 / song.bpm);
  const conductor: Event[] = [
    { tick: 0, order: 0, bytes: meta(3, ascii(song.title)) },
    {
      tick: 0,
      order: 1,
      bytes: meta(81, [(tempo >>> 16) & 255, (tempo >>> 8) & 255, tempo & 255]),
    },
    { tick: 0, order: 2, bytes: meta(88, [4, 2, 24, 8]) },
    ...song.sections.map((s) => ({ tick: s.tick, order: 3, bytes: meta(6, ascii(s.name)) })),
  ];
  // An audio track has no notes, so a MIDI file has no track for it.
  const tracks = song.tracks.filter((track) => !('audio' in track && track.audio));
  const output = [
    ...ascii('MThd'),
    ...u32(6),
    ...u16(1),
    ...u16(tracks.length + 1),
    ...u16(song.ppq),
  ];
  output.push(...chunk(conductor, song.duration));
  for (const track of tracks) {
    if (!Number.isInteger(track.channel) || track.channel < 0 || track.channel > 15) {
      throw new Error('Invalid MIDI channel');
    }
    const events: Event[] = [{ tick: 0, order: 0, bytes: meta(3, ascii(track.name)) }];
    const program = programs.get(track.id);
    // The Program Change comes after the name and before the first note of the track.
    if (program !== undefined) {
      events.push({ tick: 0, order: 1, bytes: [0xc0 | track.channel, program] });
    }
    for (const note of track.notes) {
      if (
        ![note.tick, note.duration, note.pitch, note.velocity].every(Number.isInteger) ||
        note.tick < 0 ||
        note.duration <= 0 ||
        note.tick + note.duration > song.duration ||
        note.pitch < 0 ||
        note.pitch > 127 ||
        note.velocity < 1 ||
        note.velocity > 127
      ) {
        throw new Error('Invalid MIDI note');
      }
      events.push(
        { tick: note.tick, order: 2, bytes: [0x90 | track.channel, note.pitch, note.velocity] },
        { tick: note.tick + note.duration, order: 1, bytes: [0x80 | track.channel, note.pitch, 0] },
      );
    }
    // Avoid spreading a potentially large track into a function call.
    for (const byte of chunk(events, song.duration)) output.push(byte);
  }
  return Uint8Array.from(output);
}
