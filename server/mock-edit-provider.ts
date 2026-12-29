import { AI_EDIT_VERSION } from '../shared/ai-edit.js';
import type { EditProposal, EditRequest } from '../shared/ai-edit.js';

type MockNote = EditProposal['notes'][number];

/** Returns untrusted data. The caller checks it against the request. */
export type EditProvider = (request: EditRequest, signal: AbortSignal) => Promise<unknown>;

const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };
type Density = 'sparse' | 'plain' | 'busy';
/** Steps where the bass plays */
const BASS_RHYTHMS: Record<Density, number[][]> = {
  sparse: [
    [2, 10],
    [0, 6],
    [2, 6, 10, 14],
  ],
  plain: [
    [2, 6, 10, 14],
    [0, 3, 6, 8, 11, 14],
    [2, 6, 7, 10, 14],
  ],
  busy: [
    [2, 3, 6, 7, 10, 11, 14, 15],
    [0, 2, 3, 6, 8, 10, 11, 14],
    [0, 3, 5, 6, 8, 11, 13, 14],
  ],
};
/** Start and length of the chords, in steps */
const CHORD_RHYTHMS: Record<Density, [number, number][][]> = {
  sparse: [[[0, 15]], [[0, 8]], [[4, 10]]],
  plain: [
    [
      [0, 6],
      [6, 9],
    ],
    [
      [0, 10],
      [10, 5],
    ],
    [
      [2, 4],
      [8, 6],
    ],
  ],
  busy: [
    [
      [3, 2],
      [6, 2],
      [11, 2],
      [14, 2],
    ],
    [
      [0, 2],
      [3, 2],
      [6, 2],
      [10, 2],
      [13, 2],
    ],
    [
      [2, 2],
      [6, 2],
      [10, 2],
      [14, 2],
    ],
  ],
};

function hash(text: string) {
  let value = 2166136261;
  for (const char of text) value = Math.imul(value ^ char.codePointAt(0)!, 16777619);
  return value >>> 0;
}

function randomFrom(seed: number) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/**
 * Stands in for a language model during development. It makes no network calls, follows the chords
 * of the request and understands a few words. The same request gives the same notes.
 */
export const mockEditProvider: EditProvider = (request) => {
  const { part, bars, ppq, prompt } = request;
  const random = randomFrom(hash(`${prompt}\n${request.variation}`));
  const says = (words: RegExp) => words.test(prompt.toLowerCase());
  const sparse = says(/\b(sparse|less|fewer|simple|calm|minimal)/);
  const busy = says(/\b(busy|busier|more|rolling|energetic|dense)/);
  const octave = (says(/\b(higher|bright)/) ? 12 : 0) - (says(/\b(lower|deeper|dark)/) ? 12 : 0);
  const step = ppq / 4;
  const scale = SCALES[request.key.mode].map((interval) => (request.key.root + interval) % 12);
  // Every bar gets the same accents and extra hats, so that equal bars can share a pattern.
  const accents = Array.from({ length: 16 }, () => Math.floor(random() * 10));
  const extraHats = [3, 7, 11, 15].filter(() => random() < 0.5);
  const notes: MockNote[] = [];
  const add = (at: number, steps: number, pitch: number, velocity: number, accent = false) =>
    notes.push({
      startTick: at * step,
      durationTicks: Math.round(steps * step * 0.95),
      pitch: Math.min(127, Math.max(0, pitch)),
      velocity: velocity + accents[at % 16],
      ...(accent && { accent }),
    });

  /** Pitch classes of the chord at a step, from its root */
  const chordAt = (at: number): number[] => {
    const tick = at * step;
    const chord = request.chords.find(
      ({ startTick, durationTicks }) => tick >= startTick && tick < startTick + durationTicks,
    );
    if (!chord) return [scale[0], scale[2], scale[4]];
    const third = /^(min|dim)/.test(chord.quality) ? 3 : 4;
    const fifth = chord.quality.startsWith('dim') ? 6 : 7;
    return [chord.root, (chord.root + third) % 12, (chord.root + fifth) % 12];
  };

  const pitches = [...request.replaced, ...request.kept].map(([, , pitch]) => pitch);
  const middle = pitches.reduce((sum, pitch) => sum + pitch, 0) / pitches.length;
  const isBass = part !== 'drums' && (pitches.length ? middle < 50 : says(/\bbass/));
  const isChords =
    part === 'poly' && !isBass && !says(/\b(lead|melody|arp)/) && hasChords(request.replaced);
  const density = sparse ? 'sparse' : busy ? 'busy' : 'plain';
  // The variation walks through the rhythms, so that asking again gives something else.
  const choice = (hash(prompt) + request.variation) % 3;
  const rhythm = BASS_RHYTHMS[density][choice];
  const comping = CHORD_RHYTHMS[density][choice];
  const motif = Array.from({ length: 16 }, (_, index) => ({
    on: index % 4 === 0 || random() < (sparse ? 0.1 : busy ? 0.65 : 0.35),
    tone: Math.floor(random() * 3),
    passing: index % 4 !== 0 && random() < 0.25,
  }));

  for (let bar = 0; bar < bars; bar++) {
    const start = bar * 16;
    const last = bars > 1 && bar % 4 === 3;
    if (part === 'drums') {
      for (let beat = 0; beat < 4; beat++) {
        add(start + beat * 4, 1, 36, 108, beat === 0);
        add(start + beat * 4 + 2, 1, 42, 76);
        if (beat % 2) add(start + beat * 4, 1, 39, 92);
      }
      if (!sparse) for (const at of extraHats) add(start + at, 1, 42, 56);
      if (busy || last) for (const at of [13, 15]) add(start + at, 1, 38, 70);
    } else if (isBass) {
      for (const at of rhythm) {
        const [root, , fifth] = chordAt(start + at);
        const jump = last && at >= 14;
        // From E1 up, as in the local generator
        const base = 28 + (((((jump ? fifth : root) - 28) % 12) + 12) % 12);
        add(start + at, 1, base + Math.max(0, octave), 92, at === rhythm[0]);
      }
    } else if (isChords) {
      for (const [at, length] of comping) {
        for (const tone of chordAt(start + at)) {
          // Every chord uses the same octave, so that the voices move by small steps.
          add(start + at, length, 55 + ((((tone - 55) % 12) + 12) % 12) + octave, 68);
        }
      }
    } else {
      for (const [at, { on, tone, passing }] of motif.entries()) {
        if (!on || (last && at > 11)) continue;
        const target = chordAt(start + at)[tone];
        const degree = scale.indexOf(target);
        const pitch = passing && degree >= 0 ? scale[(degree + 1) % 7] : target;
        add(start + at, 1, 67 + ((((pitch - 67) % 12) + 12) % 12) + octave, 78, at === 0);
      }
    }
  }
  const kind = part === 'drums' ? 'drums' : isBass ? 'bass line' : isChords ? 'chords' : 'melody';
  const mood = sparse ? 'A sparse' : busy ? 'A busy' : 'A new';
  return Promise.resolve({
    version: AI_EDIT_VERSION,
    revisionId: request.revisionId,
    summary: `${mood} version of the ${kind} from the test generator, not from AI.`,
    notes,
  } satisfies EditProposal);
};

function hasChords(notes: EditRequest['replaced']) {
  const starts = notes.map(([start]) => start);
  return !starts.length || new Set(starts).size < starts.length;
}
