import { AI_EDIT_VERSION } from '../shared/ai-edit.js';
import type { EditProposal, EditRequest, EditRole, EditTrack } from '../shared/ai-edit.js';
import { TRIADS } from '../shared/chords.js';
import type { ChordFields, RangeNoteFields } from '../shared/range-edits.js';

/** Returns untrusted data. The caller checks it against the request. */
export type EditProvider = (request: EditRequest, signal: AbortSignal) => Promise<unknown>;

const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };
/** Degrees of the scale, one for each bar */
export const PROGRESSIONS = {
  major: [
    [0, 4, 5, 3],
    [5, 3, 0, 4],
    [0, 3, 5, 4],
    [0, 2, 3, 4],
  ],
  minor: [
    [0, 5, 2, 6],
    [0, 3, 5, 6],
    [5, 6, 0, 0],
    [0, 2, 6, 3],
  ],
};
const ROLE_WORDS: Record<Exclude<EditRole, 'unknown'>, RegExp> = {
  drums: /\b(drum|beat|kick|hat|percussion)/,
  bass: /\bbass/,
  chords: /\b(chord|pad|harmon)/,
  lead: /\b(lead|melod|arp)/,
};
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

export function hash(text: string) {
  let value = 2166136261;
  for (const char of text) value = Math.imul(value ^ char.codePointAt(0)!, 16777619);
  return value >>> 0;
}

export function randomFrom(seed: number) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** One chord of the scale for each bar, in a progression that the bars do not have yet */
function writeChords(request: EditRequest, choice: number): ChordFields[] {
  const { bars, ppq, key } = request;
  const scale = SCALES[key.mode];
  const length = ppq * 4;
  const options = PROGRESSIONS[key.mode].map((degrees) =>
    Array.from({ length: bars }, (_, bar): ChordFields => {
      const degree = degrees[bar % degrees.length];
      const root = scale[degree];
      const above = (steps: number) => (scale[(degree + steps) % 7] - root + 12) % 12;
      const quality =
        [...TRIADS].find(([, [, third, fifth]]) => third === above(2) && fifth === above(4))?.[0] ??
        key.mode;
      return {
        startTick: bar * length,
        durationTicks: length,
        root: (key.root + root) % 12,
        quality,
      };
    }),
  );
  const roots = (chords: readonly ChordFields[]) => chords.map(({ root }) => root).join();
  const fresh = options.filter((chords) => roots(chords) !== roots(request.chords));
  return fresh[choice % fresh.length];
}

/**
 * Stands in for a language model during development. It makes no network calls, follows the chords
 * and understands a few words. The same request gives the same proposal.
 */
export const mockEditProvider: EditProvider = (request) => {
  const { prompt, variation } = request;
  const says = (words: RegExp) => words.test(prompt.toLowerCase());
  const style: Style = {
    density: says(/\b(sparse|less|fewer|simple|calm|minimal)/)
      ? 'sparse'
      : says(/\b(busy|busier|more|rolling|energetic|dense)/)
        ? 'busy'
        : 'plain',
    octave: (says(/\b(higher|bright)/) ? 12 : 0) - (says(/\b(lower|deeper|dark)/) ? 12 : 0),
    // The variation walks through the rhythms, so that asking again gives something else.
    choice: hash(prompt) + variation,
  };
  const chords = request.canChangeChords ? writeChords(request, style.choice) : undefined;
  const roles = request.tracks.map(({ part, role }) => {
    if (role !== 'unknown') return role;
    if (says(ROLE_WORDS.bass)) return 'bass';
    return part === 'poly' && !says(ROLE_WORDS.lead) ? 'chords' : 'lead';
  });
  // A prompt about the bass leaves the other tracks alone, unless new chords need new notes.
  const named = roles.map((role) => says(ROLE_WORDS[role]));
  const tracks = request.tracks.map((track, index) => {
    const role = roles[index];
    const wanted = named[index] || !named.includes(true) || (chords && role !== 'drums');
    if (!wanted) return null;
    const random = randomFrom(hash(`${prompt}\n${variation}\n${index}`));
    return { notes: writeNotes(request, track, role, chords ?? request.chords, style, random) };
  });
  const written = [...new Set(roles.filter((_, index) => tracks[index]))].map(
    (role) => ({ drums: 'drums', bass: 'bass line', chords: 'chord part', lead: 'melody' })[role],
  );
  const parts = [...(chords ? ['chord progression'] : []), ...written];
  const list = [parts.slice(0, -1).join(', '), parts.at(-1)].filter(Boolean).join(' and ');
  const mood = { sparse: 'Sparse', busy: 'Busy', plain: 'New' }[style.density];
  return Promise.resolve({
    version: AI_EDIT_VERSION,
    revisionId: request.revisionId,
    summary: `${mood} ${list} from the test generator, not from AI.`,
    tracks,
    ...(chords && { chords }),
  } satisfies EditProposal);
};

interface Style {
  density: Density;
  octave: number;
  choice: number;
}

function writeNotes(
  { bars, ppq, key }: EditRequest,
  { part }: EditTrack,
  role: Exclude<EditRole, 'unknown'>,
  chords: readonly ChordFields[],
  { density, octave, choice }: Style,
  random: () => number,
): RangeNoteFields[] {
  const step = ppq / 4;
  const scale = SCALES[key.mode].map((interval) => (key.root + interval) % 12);
  // Every bar gets the same accents and extra hats, so that equal bars can share a pattern.
  const accents = Array.from({ length: 16 }, () => Math.floor(random() * 10));
  const extraHats = [3, 7, 11, 15].filter(() => random() < 0.5);
  const notes: RangeNoteFields[] = [];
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
    const chord = chords.find(
      ({ startTick, durationTicks }) => tick >= startTick && tick < startTick + durationTicks,
    );
    if (!chord) return [scale[0], scale[2], scale[4]];
    const intervals = TRIADS.get(chord.quality) ?? TRIADS.get(key.mode)!;
    return intervals.map((interval) => (chord.root + interval) % 12);
  };

  const rhythm = BASS_RHYTHMS[density][choice % 3];
  const comping = CHORD_RHYTHMS[density][choice % 3];
  const motif = Array.from({ length: 16 }, (_, index) => ({
    on: index % 4 === 0 || random() < { sparse: 0.1, busy: 0.65, plain: 0.35 }[density],
    tone: Math.floor(random() * 3),
    passing: index % 4 !== 0 && random() < 0.25,
  }));

  for (let bar = 0; bar < bars; bar++) {
    const start = bar * 16;
    const last = bars > 1 && bar % 4 === 3;
    if (role === 'drums') {
      for (let beat = 0; beat < 4; beat++) {
        add(start + beat * 4, 1, 36, 108, beat === 0);
        add(start + beat * 4 + 2, 1, 42, 76);
        if (beat % 2) add(start + beat * 4, 1, 39, 92);
      }
      if (density !== 'sparse') for (const at of extraHats) add(start + at, 1, 42, 56);
      if (density === 'busy' || last) for (const at of [13, 15]) add(start + at, 1, 38, 70);
    } else if (role === 'bass') {
      for (const at of rhythm) {
        const [root, , fifth] = chordAt(start + at);
        const jump = last && at >= 14;
        // From E1 up, as in the local generator
        const base = 28 + (((((jump ? fifth : root) - 28) % 12) + 12) % 12);
        add(start + at, 1, base + Math.max(0, octave), 92, at === rhythm[0]);
      }
    } else if (role === 'chords' && part === 'poly') {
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
  return notes;
}
