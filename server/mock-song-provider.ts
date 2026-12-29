import { AI_SONG_VERSION } from '../shared/ai-song.js';
import type { SongProposal, SongRequest } from '../shared/ai-song.js';
import type { Genre, SongPlan } from '../shared/music.js';
import { hash, PROGRESSIONS, randomFrom } from './mock-edit-provider.js';

/** Returns untrusted data. The caller checks it. */
export type SongProvider = (request: SongRequest, signal: AbortSignal) => Promise<unknown>;

const TEMPO: Record<Genre, number> = {
  'Progressive House': 124,
  'Melodic House & Techno': 122,
  Trance: 138,
};
const TITLES = [
  ['Silver', 'Distant', 'Hidden', 'Northern', 'Electric', 'Quiet', 'Golden', 'Endless'],
  ['Horizon', 'Signal', 'Harbour', 'Lights', 'Motion', 'Garden', 'Echo', 'Tide'],
];
const PITCHES: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };

type Sections = SongPlan['sections'];
const SHORT: Sections = [
  { role: 'intro', bars: 8 },
  { role: 'a', bars: 8 },
  { role: 'breakdown', bars: 4 },
  { role: 'drop', bars: 8 },
  { role: 'outro', bars: 4 },
];
const NORMAL: Sections = [
  { role: 'intro', bars: 8 },
  { role: 'a', bars: 16 },
  { role: 'breakdown', bars: 8 },
  { role: 'build', bars: 8 },
  { role: 'drop', bars: 16 },
  { role: 'outro', bars: 8 },
];
const CALM: Sections = [
  { role: 'intro', bars: 8 },
  { role: 'a', bars: 16 },
  { role: 'breakdown', bars: 16 },
  { role: 'b', bars: 16 },
  { role: 'outro', bars: 8 },
];
const LONG: Sections = [
  { role: 'intro', bars: 16 },
  { role: 'a', bars: 16 },
  { role: 'breakdown', bars: 8 },
  { role: 'build', bars: 8 },
  { role: 'drop', bars: 16 },
  { role: 'b', bars: 16 },
  { role: 'breakdown', bars: 16 },
  { role: 'build', bars: 8 },
  { role: 'drop', bars: 32 },
  { role: 'outro', bars: 16 },
];

/**
 * Stands in for a language model during development. It makes no network calls and understands a few
 * words. The same request gives the same plan.
 */
export const mockSongProvider: SongProvider = ({ prompt, variation }) => {
  const text = prompt.toLowerCase();
  const random = randomFrom(hash(`${text}\n${variation}`));
  const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)];
  const genre: Genre = /\btrance/.test(text)
    ? 'Trance'
    : /\b(melodic|techno)/.test(text)
      ? 'Melodic House & Techno'
      : 'Progressive House';
  const tempo = Number(/\b(\d{3})\s*bpm\b/.exec(text)?.[1]);
  const key = /\b([a-g])(#|♯| sharp|b|♭| flat)?[ -](minor|major)\b/.exec(text);
  const shift = !key?.[2] ? 0 : /#|♯|sharp/.test(key[2]) ? 1 : -1;
  const mode =
    (key?.[3] as SongPlan['mode'] | undefined) ??
    (/\b(major|happy|uplifting|bright)/.test(text) ? 'major' : 'minor');
  const sections = /\b(short|loop|sketch)/.test(text)
    ? SHORT
    : /\b(long|extended|club)/.test(text)
      ? LONG
      : /\b(calm|chill|ambient|soft)/.test(text)
        ? CALM
        : NORMAL;
  const plan: SongPlan = {
    title: TITLES.map(pick).join(' '),
    genre,
    bpm: tempo >= 100 && tempo <= 160 ? tempo : TEMPO[genre],
    root: key ? (PITCHES[key[1]] + shift + 12) % 12 : Math.floor(random() * 12),
    mode,
    // The variation walks through the progressions, so that asking again gives something else.
    chordDegrees: PROGRESSIONS[mode][(hash(text) + variation) % PROGRESSIONS[mode].length],
    // Mostly chord notes on the beat
    motifDegrees: Array.from({ length: 8 }, (_, index) =>
      index % 2 ? Math.floor(random() * 7) : pick([0, 2, 4]),
    ),
    seed: Math.floor(random() * 4294967296),
    sections,
  };
  return Promise.resolve({
    version: AI_SONG_VERSION,
    summary: `${genre} from the test generator, not from AI.`,
    plan,
  } satisfies SongProposal);
};
