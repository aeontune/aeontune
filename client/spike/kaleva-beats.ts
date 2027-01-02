import { voices } from '../drum-sounds.js';

/** One-shots by pitch with their levels, as much of a kit as a beat needs */
type Sounds = ReadonlyMap<
  number,
  { buffer: { getChannelData(channel: number): Float32Array }; level: number }
>;

export interface Beat {
  name: string;
  /** Beats per minute */
  tempo: number;
  /** Sixteenth notes by the ID of the sound: x is a hit, o a soft one and . a rest */
  rows: Readonly<Record<string, string>>;
}

/** Beats of two bars that between them play every sound of the machine */
export const BEATS: readonly Beat[] = [
  {
    name: 'House',
    tempo: 124,
    rows: {
      BD: 'x...x...x...x...x...x...x...x...',
      CP: '....x.......x.......x.......x...',
      CH: 'xoxoxoxoxoxoxoxoxoxoxoxoxoxoxoxo',
      OH: '..x...x...x...x...x...x...x...x.',
      CY: 'x...............................',
    },
  },
  {
    name: 'Techno',
    tempo: 134,
    rows: {
      BD: 'x...x...x...x...x...x...x...x.x.',
      RS: '...x..x....x..x....x..x....x.x..',
      CP: '............x...............x...',
      RD: '..x...x...x...x...x...x...x...x.',
      CH: 'xx.xxx.xxx.xxx.xxx.xxx.xxx.xxx.x',
    },
  },
  {
    name: 'Snare rush',
    tempo: 128,
    rows: {
      BD: 'x...x...x...x...x...x...x...x...',
      SD: '....x.......x..o....x...o.o.xxxx',
      CH: 'x.x.x.x.x.x.x.x.x.x.x.x.x.x.....',
      OH: '..............x.................',
    },
  },
  {
    name: 'Toms',
    tempo: 126,
    rows: {
      BD: 'x...x...x...x...x...x...x...x...',
      LT: '..x..x....x..x....x..x....x.....',
      MT: '.......x.......x.......x....x...',
      HT: '...........x...............x..xx',
      CH: '..x...x...x...x...x...x...x...x.',
    },
  },
];

const pitchOf = (id: string) => voices.find((voice) => voice.id === id)!.pitches[0];
const HIT: Readonly<Record<string, number>> = { x: 1, o: 0.5 };
/** Seconds in which an open hat is closed by the next closed one */
const CHOKE = 0.005;

/**
 * A beat as one loop of samples: every hit is added at its step, and what rings past the end
 * comes back at the start, as it does when the beat goes round.
 */
export function beatLoop(beat: Beat, sounds: Sounds, sampleRate: number): Float32Array {
  const steps = Math.max(...Object.values(beat.rows).map((row) => row.length));
  const step = Math.round((sampleRate * 60) / beat.tempo / 4);
  const loop = new Float32Array(steps * step);
  const closed = [...(beat.rows.CH ?? '')].flatMap((mark, at) => (HIT[mark] ? [at] : []));
  for (const [id, row] of Object.entries(beat.rows)) {
    const sound = sounds.get(pitchOf(id));
    if (!sound) continue;
    const samples = sound.buffer.getChannelData(0);
    [...row].forEach((mark, at) => {
      const hit = HIT[mark];
      if (!hit) return;
      // An open hat sounds until the next closed one, wherever in the loop that is
      const next = id === 'OH' ? closed.map((other) => (other - at + steps) % steps || steps) : [];
      const end = next.length ? Math.min(...next) * step : samples.length;
      const fade = Math.round(CHOKE * sampleRate);
      for (let i = 0; i < Math.min(samples.length, end + fade); i++) {
        const gate = i < end ? 1 : 1 - (i - end) / fade;
        loop[(at * step + i) % loop.length] += samples[i] * sound.level * hit * gate;
      }
    });
  }
  return loop;
}
