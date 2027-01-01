import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { renderDrum } from '../client/drum-synth/index.js';
import type { DrumShape } from '../shared/drum-shapes.js';
import { compileProject, validateProject } from '../shared/project.js';
import { cutWav, decodeWav, wavBytes } from '../tools/audio-file.js';
import { engineCatalog } from '../tools/engine-catalog.js';
import { hits, line, Song } from '../tools/example-song-kit.js';
import { findPhrases, readRecording, writeSong } from '../tools/song-files.js';
import { compareSounds } from '../tools/sound-compare.js';
import { closestShape, likeness, noteShape } from '../tools/sound-match.js';
import { CHORD_RATE, transcribeChords } from '../tools/transcribe-chords.js';
import { transcribeDrums } from '../tools/transcribe-drums.js';
import { LINE_RATE, transcribeLine } from '../tools/transcribe-line.js';
import { allNotes, distance, findPatterns } from '../tools/transcription.js';

const RATE = 48_000;
const BPM = 120;
const STEP = 60 / BPM / 4;
const BAR1 = 0.2;
const folder = mkdtempSync(join(tmpdir(), 'song-tools-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

interface Tone {
  step: number;
  steps: number;
  pitch: number;
}

/** Notes with a soft attack and three overtones */
function tones(notes: readonly Tone[], rate: number, seconds: number) {
  const out = new Float32Array(Math.round(seconds * rate));
  for (const { step, steps, pitch } of notes) {
    const hz = 440 * 2 ** ((pitch - 69) / 12);
    const from = Math.round((BAR1 + step * STEP) * rate);
    const length = Math.round(steps * STEP * rate);
    for (let i = 0; i < length && from + i < out.length; i++) {
      const time = i / rate;
      const level =
        0.15 *
        Math.min(1, time / 0.004, (length - i) / rate / 0.01) *
        (0.5 + 0.5 * Math.exp(-6 * time));
      for (let part = 1; part <= 4; part++)
        out[from + i] += (level * Math.sin(2 * Math.PI * hz * part * time)) / part;
    }
  }
  return out;
}

function beat(rows: Readonly<Record<string, string>>, bars: number, swing = 0) {
  const out = new Float32Array(Math.round((BAR1 + bars * 16 * STEP + 0.5) * RATE));
  for (const [id, row] of Object.entries(rows)) {
    const shot = renderDrum('GM', id as Parameters<typeof renderDrum>[1], RATE);
    for (let step = 0; step < bars * 16; step++) {
      if (row[step % 16] !== 'x') continue;
      const at = Math.round((BAR1 + (step + (step % 2 ? swing / 120 : 0)) * STEP) * RATE);
      for (let i = 0; i < shot.length && at + i < out.length; i++) out[at + i] += 0.4 * shot[i];
    }
  }
  return out;
}

describe('sound files', () => {
  it('cuts a file without a change of its samples', () => {
    const channel = Float32Array.from({ length: 1000 }, (_, i) => Math.sin(i / 9) / 2);
    const bytes = wavBytes({ rate: 1000, channels: [channel, channel] }, 'float32');
    const cut = decodeWav(cutWav(bytes, 0.25, 0.75));
    expect(cut.rate).toBe(1000);
    expect(cut.channels).toHaveLength(2);
    expect(cut.channels[0]).toEqual(channel.slice(250, 750));
  });

  it('finds the phrases between silences', () => {
    const channel = new Float32Array(4000);
    for (const [from, to] of [
      [500, 1000],
      [2500, 3500],
    ])
      for (let i = from; i < to; i++) channel[i] = Math.sin(i) / 2;
    const phrases = findPhrases([channel], 1000);
    expect(phrases).toHaveLength(2);
    expect(phrases[0].from).toBeCloseTo(0.45, 1);
    expect(phrases[1].to).toBeCloseTo(3.65, 1);
  });
});

describe('comparison', () => {
  const channel = beat(
    { BD: 'x...x...x...x...', SD: '....x.......x...', CH: 'x.x.x.x.x.x.x.x.' },
    4,
  );
  const part = [{ name: 'All', from: 1, to: 4 }];
  const against = (render: Float32Array) =>
    compareSounds(
      { rate: RATE, channels: [render, render], bar1: BAR1 },
      { rate: RATE, channels: [channel, channel], bar1: BAR1 },
      BPM,
      part,
    );

  it('finds no difference in the same sound', () => {
    const { gain, whole } = against(channel);
    expect(gain).toBeCloseTo(0, 5);
    expect(Math.max(...whole.bands.map(Math.abs))).toBeLessThan(1e-6);
    expect(whole.onsets.low.score).toBe(1);
    expect(whole.lag).toBeCloseTo(0, 0);
  });

  it('measures a gain and a delay', () => {
    const late = new Float32Array(channel.length);
    late.set(
      channel.subarray(0, channel.length - 960).map((value) => value / 2),
      960,
    );
    const { gain, whole } = against(late);
    expect(gain).toBeCloseTo(-6.02, 1);
    expect(whole.lag).toBeGreaterThan(19);
    expect(whole.lag).toBeLessThan(21);
  });

  it('counts the hits that are missing', () => {
    const { whole } = against(beat({ BD: 'x.......x.......', CH: 'x.x.x.x.x.x.x.x.' }, 4));
    expect(whole.onsets.low.missing).toBeGreaterThanOrEqual(8);
    expect(whole.onsets.low.both).toBeGreaterThanOrEqual(7);
  });
});

describe('transcription', () => {
  it('writes the drums of a bar that repeats, with its swing', () => {
    const rows = {
      BD: 'x...x...x..x....',
      SD: '....x.......x...',
      CH: 'xxxxxxxxxxxxxx.x',
    };
    const heard = transcribeDrums(beat(rows, 8, 20), RATE, {
      bpm: BPM,
      bar1: BAR1,
      bars: 8,
      steps: 16,
    });
    expect(heard.patterns).toHaveLength(1);
    expect(heard.swingTicks).toBeGreaterThan(14);
    expect(heard.swingTicks).toBeLessThan(26);
    const steps = (drum: string) =>
      heard.patterns[0].notes
        .filter((note) => note.drum === drum)
        .map(({ tick }) => Math.floor(tick / 120));
    expect(steps('kick')).toEqual([0, 4, 8, 11]);
    expect(steps('snare')).toEqual([4, 12]);
    expect(steps('closed')).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15]);
  });

  it('writes the notes of a bass', () => {
    const bar: Tone[] = [
      { step: 0, steps: 2, pitch: 33 },
      { step: 2, steps: 2, pitch: 33 },
      { step: 4, steps: 4, pitch: 40 },
      { step: 10, steps: 2, pitch: 45 },
      { step: 12, steps: 4, pitch: 31 },
    ];
    const notes = [0, 16, 32, 48].flatMap((from) =>
      bar.map((note) => ({ ...note, step: note.step + from })),
    );
    const heard = transcribeLine(tones(notes, LINE_RATE, 9), {
      bpm: BPM,
      bar1: BAR1,
      bars: 4,
      steps: 16,
    });
    expect(heard.patterns).toHaveLength(1);
    expect(allNotes(heard).map(({ tick, pitch }) => [Math.round(tick / 120), pitch])).toEqual(
      notes.map(({ step, pitch }) => [step, pitch]),
    );
  });

  it('writes the chords of each half bar', () => {
    const chords = [
      [45, 57, 60, 64],
      [41, 57, 60, 65],
      [48, 55, 60, 64],
      [43, 55, 59, 62, 65],
    ];
    const notes = chords.flatMap((pitches, index) =>
      pitches.map((pitch) => ({ step: index * 8, steps: 8, pitch })),
    );
    const { chords: heard } = transcribeChords(tones(notes, CHORD_RATE, 5), {
      bpm: BPM,
      bar1: BAR1,
      bars: 2,
      steps: 16,
    });
    expect(heard.map(({ name, bars }) => [name, bars])).toEqual([
      ['Am', 0.5],
      ['F', 0.5],
      ['C', 0.5],
      ['G7', 0.5],
    ]);
  });

  it('joins bars that are almost the same and keeps the others apart', () => {
    const unit = (bar: number, ...ticks: number[]) => ({
      bar,
      bars: 1,
      notes: ticks.map((tick) => ({ tick, ticks: 60, pitch: 36, velocity: 100, drum: 'kick' })),
    });
    const usual = [0, 240, 480, 720, 960, 1200, 1440, 1680];
    const units = [unit(1, ...usual), unit(2, ...usual), unit(3, ...usual, 1800), unit(4, 0, 600)];
    expect(distance(units[0], units[1])).toBe(0);
    expect(distance(units[0], units[3])).toBeGreaterThan(0.7);
    const { patterns, order } = findPatterns(units, 0.2);
    expect(patterns).toHaveLength(2);
    expect(patterns[0].notes).toHaveLength(8);
    expect(order).toHaveLength(4);
  });
});

describe('matching', () => {
  it('finds the drum that was played, at another level', () => {
    const shot = (kit: 'GM' | 'Chip' | 'TR-606', id: 'SD' | 'BD') => renderDrum(kit, id, RATE);
    const wanted = noteShape(
      shot('GM', 'SD').map((value) => value / 5),
      RATE,
      [0],
      { length: 0.2 },
    );
    const apart = (samples: Float32Array) =>
      likeness(noteShape(samples, RATE, [0], { length: 0.2 }), wanted).distance;
    expect(apart(shot('GM', 'SD'))).toBeLessThan(0.1);
    expect(apart(shot('Chip', 'SD'))).toBeGreaterThan(1);
    expect(apart(shot('GM', 'BD'))).toBeGreaterThan(apart(shot('Chip', 'SD')));
  });

  it('turns the controls of a hi-hat to those of the one that was played', () => {
    const heard = (shape?: DrumShape) =>
      noteShape(renderDrum('Static', 'OH', RATE, shape), RATE, [0], { length: 0.4 });
    const wanted = heard({ length: 1.5, tone: -6 });
    const apart = (shape: DrumShape) => likeness(heard(shape), wanted).distance;
    const found = closestShape(['tune', 'length', 'tone'], apart);
    expect(found.length! / 1.5).toBeGreaterThan(0.85);
    expect(found.length! / 1.5).toBeLessThan(1.15);
    expect(found.tone!).toBeLessThan(-3);
    expect(apart(found)).toBeLessThan(apart({}) / 3);
  });

  it('turns the controls of a kick to those of the kick that was played', () => {
    const heard = (shape?: DrumShape) =>
      noteShape(renderDrum('Hex', 'BD', RATE, shape), RATE, [0], { length: 0.4 });
    const wanted = heard({ tune: -4, length: 2 });
    const apart = (shape: DrumShape) => likeness(heard(shape), wanted).distance;
    const found = closestShape(['tune', 'length'], apart);
    expect(Math.abs(found.tune! + 4)).toBeLessThanOrEqual(1);
    expect(found.length! / 2).toBeGreaterThan(0.8);
    expect(found.length! / 2).toBeLessThan(1.25);
    expect(apart(found)).toBeLessThan(apart({}) / 4);
    // Nothing is turned where the drum already fits.
    expect(
      closestShape(['tune', 'length'], (shape) => likeness(heard(shape), heard()).distance),
    ).toEqual({});
  });
});

describe('building', () => {
  const song = () =>
    new Song({ id: 'try', title: 'Try', bpm: BPM, key: 'Am', bars: 8, masterGain: 0.7 });

  it('knows every engine by its folder', async () => {
    const catalog = await engineCatalog();
    const ids = catalog.map(({ id }) => id);
    for (const id of ['ukko', 'otava', 'kullervo', 'ilmarinen', 'c64', 'general-midi', 'vipunen'])
      expect(ids).toContain(id);
    for (const { id, params, programs } of catalog) {
      expect(params.length, id).toBeGreaterThan(0);
      expect(programs.length, id).toBeGreaterThan(0);
    }
  });

  it('writes a song with a recording, a transcription, words and sidechain', async () => {
    const bass = transcribeLine(
      tones(
        [0, 16].map((step) => ({ step, steps: 4, pitch: 33 })),
        LINE_RATE,
        5,
      ),
      { bpm: BPM, bar1: BAR1, bars: 2, steps: 16 },
    );
    const draft = song();
    draft.track('drums', 'Drums', { kit: 'tr-909' }, { gain: 0.6 });
    draft.place(draft.pattern('drums', 'a', 1, hits(1, { 36: 'x...x...x...x...' })), 1, 8);
    draft.track(
      'bass',
      'Bass',
      { engine: 'ukko', program: 'sub-bass', values: {} },
      { gain: 0.5, effects: [{ type: 'compressor', sidechainTrackId: 'drums' }] },
    );
    draft.play('bass', bass);
    draft.play('bass', bass, { prefix: 'low-', shift: 4, transpose: -12 });
    const source = join(folder, 'voice.wav');
    writeFileSync(
      source,
      wavBytes({ rate: RATE, channels: [tones([{ step: 0, steps: 8, pitch: 69 }], RATE, 4)] }),
    );
    const recording = await readRecording('voice-take', source, { from: 0.1, to: 3 });
    draft.audioTrack('voice', 'Voice', {
      gain: 0.8,
      effects: [{ type: 'vocal', root: 9, scale: 'minor', double: 20 }],
    });
    draft.clip('voice', recording, { bar: 2, offset: 0.1, seconds: 1, gainDb: -3, fadeIn: 0.01 });
    draft.srt('1\n00:00:02,200 --> 00:00:04,000\nLa la\n', BAR1);
    draft.section('Verse 1', undefined, 1, 8);
    draft.automate('voice', 'volume', [1, 0.8], [8, 0.2]);
    const project = draft.project();
    expect(validateProject(project)).toBeTruthy();
    expect(project.sections[0].role).toBe('verse');
    // What is left out is as in the preset for a natural lead.
    expect(project.tracks.find(({ id }) => id === 'voice')!.effects).toMatchObject([
      { type: 'vocal', mix: 100, root: 9, scale: 'minor', tune: 60, speedMs: 120, double: 20 },
    ]);
    expect(project.audioClips).toHaveLength(1);
    expect(project.lyrics).toHaveLength(1);
    const path = join(folder, 'try.aeon');
    const written = await writeSong(project, path);
    expect(written.bytes).toBeGreaterThan(1000);
    await expect(writeSong(project, path)).rejects.toThrow('exists');
  });

  it('writes a sampler track with several loops from one recording', async () => {
    const wav = join(folder, 'break.wav');
    const drums = beat({ BD: 'x...x...x...x...', SD: '....x.......x...' }, 3);
    writeFileSync(wav, wavBytes({ rate: RATE, channels: [drums] }));
    const recording = await readRecording('break-sound', wav);
    const draft = song();
    draft.track('break', 'Break', { engine: 'sampo', program: 'loop' }, { gain: 0.8 });
    const bar = 240 / BPM;
    const groove = draft.loop('break', recording, { start: BAR1, bars: 1, slices: 16 });
    const fill = draft.loop('break', recording, {
      start: BAR1 + bar,
      bars: 1,
      slices: 8,
      name: 'Fill',
    });
    draft.place(groove, 1, 3);
    draft.place(fill, 4, 1);
    const turned = draft.slices(fill, 'turned', 1, [
      { step: 0, ticks: 240, pitch: 38, velocity: 100 },
      { step: 8, ticks: 240, pitch: 36, velocity: 100 },
    ]);
    draft.place(turned, 5, 1);
    const project = draft.project();
    const [track] = project.tracks;
    expect(track.sampler!.slices).toHaveLength(16);
    expect(track.moreLoops).toMatchObject([{ id: 'break-slices2', name: 'Fill' }]);
    expect(project.audio).toHaveLength(1);
    const { notes } = compileProject(project).tracks[0];
    expect(notes.filter(({ loop }) => loop === 'break-slices2')).toHaveLength(10);
    const path = join(folder, 'break-v001.aeon');
    const written = await writeSong(project, path);
    expect(written.warnings).toEqual([]);
    // A loop that nothing plays, and notes on keys that the played loop has no slice for
    const patterns = project.patterns.map((pattern) =>
      pattern.loopId ? { ...pattern, loopId: undefined } : pattern,
    );
    const lost = await writeSong({ ...project, patterns }, join(folder, 'break-v002.aeon'));
    expect(lost.warnings).toEqual(['break: no note plays Fill']);
    const swapped = project.patterns.map((pattern) => ({ ...pattern, loopId: 'break-slices2' }));
    const high = await writeSong(
      { ...project, patterns: swapped },
      join(folder, 'break-v003.aeon'),
    );
    expect(high.warnings).toEqual([
      'break: no note plays the first loop',
      'break: Fill has no slice for 44, 45, 46, 47, 48, 49, 50, 51',
    ]);
  });

  it('does not write a song with sounds that the studio does not know', async () => {
    const draft = song();
    draft.track(
      'a',
      'Lead',
      { engine: 'ukko', program: 'nothing', values: { nonsense: 1 } },
      { gain: 0.5 },
    );
    draft.place(draft.pattern('a', 'a', 1, line(1, 'A3:16')), 1, 1);
    const path = join(folder, 'unknown.aeon');
    await expect(writeSong(draft.project(), path)).rejects.toThrow(
      'a: ukko has no program nothing. a: ukko has no control nonsense',
    );
    expect(existsSync(path)).toBe(false);
  });
});
