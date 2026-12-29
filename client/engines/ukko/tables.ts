/**
 * The wavetables of Ukko. Every table is computed from formulas when it is first asked for, as a
 * row of single-cycle frames that the Position control morphs through. Each frame is stored once
 * per octave with fewer harmonics, so that a high note reads a version without harmonics above the
 * range of hearing that would fold back as aliasing.
 */

export const TABLE_NAMES = [
  'Basic',
  'Harmonic',
  'Vowel',
  'PWM',
  'Sync',
  'FM growl',
  'Metallic',
  'Digital',
  'Phase',
  'Fold',
] as const;

/** Mip levels of a frame. Level 0 has 512 harmonics and each next one half of that. */
export const LEVELS = 10;
export const BASE_HARMONICS = 512;
/**
 * Samples of one cycle on each level: 32 for each harmonic from the fourth level on, where the
 * images that linear interpolation leaves lie 60 dB under their harmonic. The lowest levels have
 * fewer, but their highest harmonics are weak and near the top of hearing.
 */
export const SIZES: readonly number[] = [2048, 2048, 2048, 2048, 1024, 512, 512, 512, 512, 512];
/** Samples are stored in 16 bits. This is full scale. */
export const TABLE_SCALE = 32_767;
/**
 * The highest harmonic of a level may reach this part of the sample rate. Above one half it folds
 * back, but not below 0.34 of the sample rate, which is 16 kHz at 48 kHz.
 */
export const HARMONIC_LIMIT = 0.66;

export interface Wavetable {
  readonly name: string;
  readonly frames: number;
  /**
   * Level after level. A level holds the frames and a copy of the last one, and a frame its cycle
   * and a copy of the first sample, so that interpolation never needs to wrap. Full scale is
   * TABLE_SCALE.
   */
  readonly data: Int16Array;
  /** Where each level starts in the data */
  readonly offsets: readonly number[];
}

/** The level whose harmonics stay under the limit for a phase step in cycles per sample */
export function levelFor(step: number) {
  const level = Math.ceil(Math.log2((step * BASE_HARMONICS) / HARMONIC_LIMIT));
  return level < 0 ? 0 : level >= LEVELS ? LEVELS - 1 : level;
}

/** Cosine and sine amplitudes of the harmonics 1 to 512. Index 0 stays empty: no DC. */
interface Spectrum {
  readonly cos: Float64Array;
  readonly sin: Float64Array;
}
/** Fills the spectrum of the frame at `t`, from 0 for the first frame to 1 for the last */
type Frame = (t: number, spectrum: Spectrum) => void;

const twiddles = new Map<number, { cos: Float64Array; sin: Float64Array; swap: Int32Array }>();

/** In-place radix-2 transform with the kernel e^(-j 2 pi k n / N) */
export function fft(re: Float64Array, im: Float64Array) {
  const size = re.length;
  let plan = twiddles.get(size);
  if (!plan) {
    const bits = Math.log2(size);
    plan = {
      cos: Float64Array.from({ length: size / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / size)),
      sin: Float64Array.from({ length: size / 2 }, (_, i) => -Math.sin((2 * Math.PI * i) / size)),
      swap: Int32Array.from({ length: size }, (_, i) => {
        let reversed = 0;
        for (let bit = 0; bit < bits; bit++) reversed |= ((i >> bit) & 1) << (bits - 1 - bit);
        return reversed;
      }),
    };
    twiddles.set(size, plan);
  }
  for (let i = 0; i < size; i++) {
    const j = plan.swap[i];
    if (j > i) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let half = 1; half < size; half *= 2) {
    const stride = size / (2 * half);
    for (let start = 0; start < size; start += 2 * half) {
      for (let k = 0; k < half; k++) {
        const wr = plan.cos[k * stride];
        const wi = plan.sin[k * stride];
        const a = start + k;
        const b = a + half;
        const tr = re[b] * wr - im[b] * wi;
        const ti = re[b] * wi + im[b] * wr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
    }
  }
}

const ANALYSIS = 2048;
const scratchRe = new Float64Array(ANALYSIS);
const scratchIm = new Float64Array(ANALYSIS);

/** The spectrum of one cycle of a waveform given over the phase from 0 to 1 */
function analyse(wave: (phase: number) => number, { cos, sin }: Spectrum) {
  for (let n = 0; n < ANALYSIS; n++) {
    scratchRe[n] = wave(n / ANALYSIS);
    scratchIm[n] = 0;
  }
  fft(scratchRe, scratchIm);
  for (let h = 1; h <= BASE_HARMONICS; h++) {
    cos[h] = (2 * scratchRe[h]) / ANALYSIS;
    sin[h] = (-2 * scratchIm[h]) / ANALYSIS;
  }
}

/** One cycle of `size` samples from the first `harmonics` harmonics */
function synthesise({ cos, sin }: Spectrum, harmonics: number, size: number) {
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  for (let h = 1; h <= harmonics; h++) {
    re[h] = re[size - h] = cos[h] / 2;
    im[h] = sin[h] / 2;
    im[size - h] = -sin[h] / 2;
  }
  fft(re, im);
  return re;
}

const TAU = 2 * Math.PI;
const fraction = (x: number) => x - Math.floor(x);

/** Sine, triangle, saw and square, all rising through zero at the start of the cycle */
const basic: Frame = (t, { sin }) => {
  const shape = Math.round(t * 3);
  for (let h = 1; h <= BASE_HARMONICS; h++) {
    const odd = h % 2 === 1;
    if (shape === 0) sin[h] = h === 1 ? 1 : 0;
    else if (shape === 1) sin[h] = odd ? (h % 4 === 1 ? 1 : -1) / (h * h) : 0;
    else if (shape === 2) sin[h] = (odd ? 1 : -1) / h;
    else sin[h] = odd ? 1 / h : 0;
  }
};

/** A saw through a resonant low-pass whose corner climbs from the 1st to the 60th harmonic */
const harmonic: Frame = (t, { cos, sin }) => {
  const corner = 1.5 * 40 ** t;
  const damping = 1 / 5;
  for (let h = 1; h <= BASE_HARMONICS; h++) {
    const r = h / corner;
    const re = 1 - r * r;
    const im = r * damping;
    const gain = 1 / (h * (re * re + im * im));
    // The saw is a sine series. Multiply -j / h by the response 1 / (re + j im).
    cos[h] = -im * gain;
    sin[h] = re * gain;
  }
};

// First three formants of the vowels A, E, I, O and U of an adult male voice, in Hz
const VOWELS = [
  [730, 1090, 2440],
  [530, 1840, 2480],
  [270, 2290, 3010],
  [570, 840, 2410],
  [300, 870, 2240],
];
const FORMANT_LEVELS = [1, 0.55, 0.3];
const FORMANT_WIDTHS = [90, 110, 160];
/** The note at which the formants are at their real place: C2 */
const VOWEL_PITCH = 65.41;

/** A saw through three formants that move from A through E, I and O to U */
const vowel: Frame = (t, { cos, sin }) => {
  const place = t * (VOWELS.length - 1);
  const from = Math.min(VOWELS.length - 2, Math.floor(place));
  const mix = place - from;
  const formants = VOWELS[from].map((hz, i) => hz * (VOWELS[from + 1][i] / hz) ** mix);
  for (let h = 1; h <= BASE_HARMONICS; h++) {
    const hz = h * VOWEL_PITCH;
    // A floor keeps the fundamental of a bass note.
    let re = 0.12;
    let im = 0;
    formants.forEach((formant, i) => {
      const x = (2 * (hz - formant)) / FORMANT_WIDTHS[i];
      re += FORMANT_LEVELS[i] / (1 + x * x);
      im -= (FORMANT_LEVELS[i] * x) / (1 + x * x);
    });
    cos[h] = im / h;
    sin[h] = re / h;
  }
};

/** A pulse that narrows from a square to a width of 4 % */
const pwm: Frame = (t, { cos, sin }) => {
  const width = 0.5 - 0.46 * t;
  for (let h = 1; h <= BASE_HARMONICS; h++) {
    cos[h] = Math.sin(Math.PI * h * width) / h;
    sin[h] = 0;
  }
};

/** A saw that restarts with the cycle while it runs up to 7.5 times as fast */
const sync: Frame = (t, spectrum) => {
  const ratio = 1 + 6.5 * t;
  analyse((phase) => 2 * fraction(phase * ratio) - 1, spectrum);
};

/** A sine whose phase is modulated by its second and fifth harmonic, deeper with each frame */
const fm: Frame = (t, spectrum) => {
  const index = 0.2 + 7 * t;
  analyse(
    (phase) =>
      Math.sin(
        TAU * phase + index * Math.sin(2 * TAU * phase) + 0.4 * index * Math.sin(5 * TAU * phase),
      ),
    spectrum,
  );
};

/**
 * Partials of a stiff bar, which lie further apart the higher they are, each moved to the nearest
 * harmonic. The stiffness grows with each frame.
 */
const metallic: Frame = (t, { cos, sin }) => {
  cos.fill(0);
  sin.fill(0);
  const stiffness = 0.0005 * 80 ** t;
  let seed = 0x2545f491;
  for (let k = 1; k <= 14; k++) {
    const h = Math.max(1, Math.round(3 * k * Math.sqrt(1 + stiffness * k * k)) - 2);
    // A fixed phase for each partial keeps the peaks of the wave low.
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const phase = (TAU * seed) / 2 ** 32;
    if (h > BASE_HARMONICS) continue;
    cos[h] += Math.cos(phase) / k ** 0.6;
    sin[h] += Math.sin(phase) / k ** 0.6;
  }
};

/** A sine that is held over fewer and fewer steps of time and level, from 32 steps to 3 */
const digital: Frame = (t, spectrum) => {
  const steps = Math.round(32 * (3 / 32) ** t);
  const levels = Math.max(1, steps / 4);
  analyse((phase) => {
    const held = Math.sin((TAU * (Math.floor(phase * steps) + 0.5)) / steps);
    return Math.round(held * levels) / levels;
  }, spectrum);
};

/** A sine read with a bent phase: the first half of it passes in less and less of the cycle */
const phase: Frame = (t, spectrum) => {
  const knee = 0.5 * 0.12 ** t;
  analyse(
    (x) => -Math.cos(TAU * (x < knee ? x / (2 * knee) : 0.5 + (x - knee) / (2 * (1 - knee)))),
    spectrum,
  );
};

/** A sine folded back on itself up to ten times */
const fold: Frame = (t, spectrum) => {
  const gain = 1 + 9 * t;
  analyse((x) => Math.sin(gain * (Math.PI / 2) * Math.sin(TAU * x)), spectrum);
};

const RECIPES: readonly { frames: number; frame: Frame }[] = [
  { frames: 4, frame: basic },
  { frames: 16, frame: harmonic },
  { frames: 16, frame: vowel },
  { frames: 16, frame: pwm },
  { frames: 16, frame: sync },
  { frames: 16, frame: fm },
  { frames: 16, frame: metallic },
  { frames: 16, frame: digital },
  { frames: 16, frame: phase },
  { frames: 16, frame: fold },
];

/** Every frame has this level, unless its peak would pass 1. */
const FRAME_RMS = 0.5;

function build(name: string, { frames, frame }: (typeof RECIPES)[number]): Wavetable {
  const offsets: number[] = [];
  let length = 0;
  for (const size of SIZES) {
    offsets.push(length);
    length += (frames + 1) * (size + 1);
  }
  const data = new Int16Array(length);
  const spectrum = {
    cos: new Float64Array(BASE_HARMONICS + 1),
    sin: new Float64Array(BASE_HARMONICS + 1),
  };
  for (let f = 0; f < frames; f++) {
    frame(frames > 1 ? f / (frames - 1) : 0, spectrum);
    const cycles = SIZES.map((size, level) => synthesise(spectrum, BASE_HARMONICS >> level, size));
    // A level with fewer harmonics can peak higher than the full wave, and all must fit.
    let peak = 0;
    for (const cycle of cycles) for (const sample of cycle) peak = Math.max(peak, Math.abs(sample));
    let power = 0;
    for (const sample of cycles[0]) power += sample * sample;
    const scale = TABLE_SCALE * Math.min(1 / peak, FRAME_RMS / Math.sqrt(power / SIZES[0]));
    cycles.forEach((cycle, level) => {
      const size = SIZES[level];
      const start = offsets[level] + f * (size + 1);
      for (let n = 0; n < size; n++) data[start + n] = Math.round(cycle[n] * scale);
      data[start + size] = data[start];
      // The copy of the last frame lets the position rest on it.
      if (f === frames - 1) data.copyWithin(start + size + 1, start, start + size + 1);
    });
  }
  return { name, frames, data, offsets };
}

let built: readonly Wavetable[] | undefined;

/** All tables. They are computed on the first call and shared after that. */
export function wavetables() {
  built ??= RECIPES.map((recipe, index) => build(TABLE_NAMES[index], recipe));
  return built;
}

/** One cycle of a sine with a copy of the first sample, for the sub oscillator */
export const SINE_SIZE = 1024;
export const SINE = Float32Array.from({ length: SINE_SIZE + 1 }, (_, n) =>
  Math.sin((TAU * n) / SINE_SIZE),
);
