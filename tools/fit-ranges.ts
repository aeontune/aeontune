import type { Numbers, Range } from './drum-fit.js';

/*
 * What `npm run fit` may turn, for each sound of each model. A number that ends up at the end of
 * its range says that the structure is not yet right there, except for a pitch, which is held.
 */

export type Ranges = Readonly<Record<string, Range>>;

/**
 * One ringing circuit with a click. The search hears no pitch, so the pitch that the tone ends at
 * is read from the recording, between 0.15 and 0.3 s, and stays within a third of a percent.
 */
const drum = (pitch: number): Ranges => ({
  to: [pitch * 0.997, pitch * 1.003],
  rise: [0.01, 4],
  bend: [0.001, 0.05],
  drift: [0.001, 0.6],
  slow: [0.02, 0.4],
  t60: [0.05, 3],
  drive: [0.01, 4],
  lean: [0.001, 1.5],
  start: [0.01, 0.5],
  click: [0.0005, 1],
  width: [0.0002, 0.003],
  cut: [300, 16_000],
});
/** A tom has low noise beside its ringing circuit. The kick and the congas have none. */
const tom = (pitch: number): Ranges => ({
  ...drum(pitch),
  noise: [0.001, 8],
  dark: [120, 3000],
  air: [0.01, 0.8],
});

const metal: Ranges = {
  duty: [0.3, 0.5],
  band: [5000, 11_000],
  q: [0.5, 6],
  thin: [1000, 10_000],
  t60: [0.03, 4],
  hold: [0.01, 3],
  shut: [0.005, 1],
  attack: [0.0002, 0.01],
};

/** What the search may turn, for each sound */
export const TUONI_RANGES: Readonly<Record<string, Ranges>> = {
  BD: drum(49.6),
  SD: {
    // The two tones of the snare, read from the recording: the lower from 30 ms on, and the
    // upper in its first 60 ms, after which it is gone
    low: [172.1 * 0.997, 172.1 * 1.003],
    high: [339 * 0.995, 339 * 1.005],
    start: [0.01, 0.5],
    rise: [0.005, 1.5],
    lift: [0.005, 1.5],
    bend: [0.001, 0.03],
    t1: [0.03, 0.6],
    t2: [0.02, 0.4],
    upper: [0.01, 4],
    noise: [0.02, 30],
    snappy: [500, 4000],
    top: [2000, 20_000],
    air: [0.03, 1.5],
    click: [0.0005, 1],
  },
  CP: {
    band: [700, 2000],
    q: [0.5, 6],
    thin: [200, 1500],
    gap: [0.006, 0.016],
    sharp: [0.004, 0.05],
    last: [0.02, 0.4],
    tail: [0.003, 1],
    room: [0.1, 2],
    dim: [500, 16_000],
  },
  CH: metal,
  OH: metal,
  CY: {
    ...metal,
    q: [0.3, 6],
    t60: [0.03, 6],
    quick: [0.02, 2],
    ring: [0.02, 0.98],
    edge: [3000, 16_000],
    roof: [8000, 40_000],
    under: [2000, 5000],
    wide: [0.3, 12],
    brief: [0.02, 6],
    below: [0.003, 10],
  },
  RS: {
    high: [1660, 1760],
    low: [440, 475],
    start: [0.01, 0.5],
    t1: [0.004, 0.2],
    t2: [0.004, 0.2],
    lower: [0.01, 3],
    click: [0.0005, 1],
    thin: [100, 3000],
    gate: [0.005, 0.1],
    attack: [0.0001, 0.004],
    drive: [0.05, 8],
    lean: [0.001, 2],
  },
  LT: tom(88.3),
  MT: tom(134.9),
  HT: tom(186.7),
  CB: {
    duty: [0.3, 0.5],
    band: [650, 1200],
    q: [1, 14],
    thin: [100, 800],
    past: [0.002, 1],
    dull: [1000, 18_000],
    brief: [0.005, 0.15],
    t60: [0.1, 1.5],
    long: [0.02, 2],
  },
  HC: drum(412.3),
  MC: drum(280.9),
  LC: drum(200.4),
  MA: { thin: [2000, 12_000], top: [8000, 20_000], t60: [0.005, 0.2], attack: [0.001, 0.03] },
  CL: {
    // The tone of the claves, read from the recording
    high: [2415, 2429],
    low: [400, 2400],
    start: [0.01, 0.5],
    t1: [0.01, 0.3],
    t2: [0.004, 0.2],
    lower: [0.0005, 0.5],
    click: [0.0005, 1],
    thin: [100, 2000],
    gate: [0.02, 0.4],
    attack: [0.0001, 0.004],
    drive: [0.05, 8],
    lean: [0.001, 2],
  },
};

/** Numbers that are not searched for */
export const TUONI_FIXED: Readonly<Record<string, Numbers>> = { CP: { bursts: 3 } };

/** The level of an oscillator of the TR-909: the time of its fall, and where it closes */
const level = { decay: [0.03, 1], sink: [0.001, 0.6] } as const;

/**
 * A tom has three oscillators that fall together. The two that ring are read from the recording
 * at 0.35 s, and the pitch of both is some 16 % higher at 60 ms and 4 % higher at 200 ms.
 */
const oscillators = (pitch: number, low: number): Ranges => ({
  to: [pitch * 0.997, pitch * 1.003],
  low: [low * 0.995, low * 1.005],
  high: [pitch * 1.75, pitch * 2],
  rise: [0.005, 0.4],
  bend: [0.002, 0.02],
  drift: [0.24, 0.32],
  slow: [0.09, 0.12],
  decay: [0.03, 1],
  sink: [0.0005, 0.008],
  brief: [0.01, 0.2],
  lower: [0.2, 1.2],
  upper: [0.1, 2],
  edge: [0.3, 1],
  even: [0.001, 0.3],
  start: [0.005, 0.5],
  noise: [0.005, 3],
  dark: [100, 12_000],
  air: [0.005, 0.2],
});

/**
 * A hat or a cymbal. The search does not hear whether a sound is a hiss or a ring, so the share
 * of the noise is held to where the spectrum is as flat as that of the recording.
 */
const plate = (noise: Range, hush: Range = [0.1, 3]): Ranges => ({
  noise,
  hush,
  tilt: [0.05, 2],
  ring: [0.02, 3],
  thin: [60, 6000],
  roof: [5000, 20_000],
  q: [0.4, 3],
  under: [400, 2500],
  below: [0.01, 8],
  brief: [0.003, 1],
  hit: [0.01, 4],
  ...level,
  attack: [0.0001, 0.01],
});

/** The model of the TR-909 */
export const KALEVA_RANGES: Readonly<Record<string, Ranges>> = {
  BD: {
    // Read from the zero crossings of the recording: one fall, from about 290 Hz in 11 ms
    to: [48.9, 49.3],
    rise: [4, 6.5],
    bend: [0.0095, 0.0125],
    drift: [0.001, 0.05],
    slow: [0.05, 0.2],
    ...level,
    edge: [0.1, 1],
    even: [0.001, 0.3],
    start: [0.005, 0.5],
    click: [0.005, 3],
    width: [0.0002, 0.003],
    cut: [300, 16_000],
  },
  SD: {
    low: [173.6 * 0.997, 173.6 * 1.003],
    high: [260.3 * 0.997, 260.3 * 1.003],
    rise: [0.05, 4],
    lift: [0.05, 4],
    begin: [0.005, 0.99],
    bend: [0.002, 0.03],
    sink: [0.001, 0.6],
    t1: [0.01, 0.4],
    t2: [0.01, 0.4],
    upper: [0.1, 3],
    edge: [0.1, 1],
    even: [0.001, 0.5],
    start: [0.005, 0.99],
    noise: [0.05, 20],
    snappy: [200, 4000],
    top: [1000, 20_000],
    roof: [3000, 20_000],
    air: [0.02, 0.5],
    shut: [0.001, 0.6],
    click: [0.005, 3],
  },
  CP: { ...TUONI_RANGES.CP, gap: [0.0102, 0.0112], snap: [0.2, 20] },
  CH: plate([4.8, 9]),
  OH: plate([4.5, 8]),
  CY: plate([3.5, 7], [0.6, 3]),
  RD: { ...plate([2.5, 4], [0.6, 3]), ping: [0.02, 4] },
  RS: {
    low: [221, 224],
    mid: [480, 505],
    high: [1005, 1030],
    middle: [0.1, 4],
    upper: [0.1, 4],
    t1: [0.002, 0.05],
    t2: [0.002, 0.05],
    t3: [0.002, 0.05],
    start: [0.005, 0.99],
    drive: [0.3, 30],
    lean: [0.001, 2],
    thin: [30, 1500],
    top: [2000, 20_000],
    gate: [0.005, 0.2],
  },
  LT: oscillators(87.2, 59.6),
  MT: oscillators(109.6, 73.9),
  HT: oscillators(128.9, 87.2),
};

export const KALEVA_FIXED: Readonly<Record<string, Numbers>> = { CP: { bursts: 4 } };

/**
 * Hz below which a recording is not measured. The rim of the TR-909 leaves a thump below 40 Hz
 * that lasts three times as long as the stroke and that nobody hears.
 */
export const KALEVA_BOTTOM: Readonly<Record<string, number>> = { RS: 70 };

/**
 * The tones in Hz of a sound of the TR-909 with more than one oscillator, read from its
 * recording. The search then hears how long each of them rings.
 */
export const KALEVA_TONES: Readonly<Record<string, readonly number[]>> = {
  SD: [173.6, 260.3],
  LT: [88, 60],
  MT: [112, 75],
  HT: [132, 89],
  RD: [1452, 2541, 4067, 8154],
};
