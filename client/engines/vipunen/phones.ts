import { isVowel, PAUSE } from './text.js';

/**
 * The sounds of speech as the positions of a formant synthesiser. A sound is one or more frames:
 * where the three lowest formants of the mouth are, how loud the voice, the breath and the hiss
 * are, and how long the frame lasts. The formant values of the English vowels are the averages
 * of Peterson and Barney (1952) for men; the consonants follow the tables of Klatt (1980) in
 * outline. They are starting values, written by hand and not yet tuned by ear.
 */
export interface Frame {
  /** Milliseconds at normal speed */
  readonly ms: number;
  readonly f1: number;
  readonly f2: number;
  readonly f3: number;
  /** The level of the voiced source. An open vowel is 1, and a close one is raised above it. */
  readonly voice: number;
  /** Noise through the formants, as in H and after P, T and K */
  readonly breath: number;
  /** Noise through a band of its own, as in S and in the burst of a stop */
  readonly hiss: number;
  readonly hissHz: number;
  /** Milliseconds that the formants take to arrive */
  readonly glide: number;
  /** The sound that the frame belongs to, for an engine that has a mouth of its own */
  readonly phone?: string;
  /** Which frame of its sound it is: a stop closes in 0, bursts in 1 and breathes in 2. */
  readonly step?: number;
}

type Formants = readonly [number, number, number];
export type PhoneKind =
  | 'vowel'
  | 'nasal vowel'
  | 'uvular'
  | 'velar'
  | 'glide'
  | 'tap'
  | 'nasal'
  | 'fricative'
  | 'stop'
  | 'affricate'
  | 'breath';

interface Phone {
  readonly kind: PhoneKind;
  readonly at: Formants;
  /** Where a diphthong ends */
  readonly to?: Formants;
  readonly ms: number;
  readonly voiced: boolean;
  readonly hiss: number;
  readonly hissHz: number;
}

const phone = (
  kind: PhoneKind,
  at: Formants,
  ms: number,
  voiced = true,
  hiss = 0,
  hissHz = 4000,
  to?: Formants,
): Phone => ({ kind, at, ms, voiced, hiss, hissHz, ...(to && { to }) });
const vowel = (f1: number, f2: number, f3: number, ms: number, to?: Formants) =>
  phone('vowel', [f1, f2, f3], ms, true, 0, 4000, to);

const PHONES: Readonly<Record<string, Phone>> = {
  IY: vowel(270, 2290, 3010, 120),
  IH: vowel(390, 1990, 2550, 90),
  EH: vowel(530, 1840, 2480, 100),
  AE: vowel(660, 1720, 2410, 130),
  AA: vowel(730, 1090, 2440, 130),
  AO: vowel(570, 840, 2410, 130),
  UH: vowel(440, 1020, 2240, 90),
  UW: vowel(300, 870, 2240, 120),
  AH: vowel(640, 1190, 2390, 90),
  AX: vowel(500, 1500, 2500, 70),
  ER: vowel(490, 1350, 1690, 120),
  EY: vowel(480, 2000, 2600, 170, [330, 2200, 2900]),
  AY: vowel(730, 1200, 2500, 180, [400, 2000, 2600]),
  OY: vowel(550, 900, 2400, 180, [380, 2000, 2600]),
  AW: vowel(730, 1200, 2450, 180, [420, 950, 2300]),
  OW: vowel(540, 1000, 2400, 170, [380, 850, 2300]),
  // The eight vowels of Finnish
  a: vowel(700, 1150, 2500, 85),
  e: vowel(470, 2000, 2600, 85),
  i: vowel(290, 2300, 3000, 80),
  o: vowel(500, 900, 2500, 85),
  u: vowel(320, 700, 2400, 80),
  y: vowel(300, 1850, 2300, 80),
  ä: vowel(680, 1700, 2500, 85),
  ö: vowel(460, 1600, 2350, 85),
  // The vowels of French, after published averages for men, in outline
  fa: vowel(690, 1350, 2500, 90),
  fe: vowel(370, 2050, 2700, 90),
  fE: vowel(540, 1800, 2550, 95),
  'f@': vowel(420, 1430, 2350, 60),
  fi: vowel(280, 2250, 3100, 85),
  fo: vowel(380, 780, 2400, 95),
  fO: vowel(540, 1050, 2450, 90),
  fu: vowel(300, 740, 2250, 90),
  fy: vowel(290, 1850, 2200, 90),
  f2: vowel(380, 1420, 2250, 95),
  f9: vowel(530, 1420, 2400, 95),
  /** AN and EN, IN and UN, and ON. The place of ON is between those of O and the open O. */
  'fa~': phone('nasal vowel', [610, 920, 2650], 140),
  'fE~': phone('nasal vowel', [620, 1450, 2500], 140),
  'fO~': phone('nasal vowel', [440, 740, 2550], 140),
  // The vowels of German, after published averages for men, in outline. A long vowel and the
  // short one beside it differ in their place as well as in their length.
  'ga:': vowel(720, 1250, 2500, 125),
  ga: vowel(690, 1350, 2500, 75),
  ge: vowel(370, 2050, 2700, 120),
  gE: vowel(510, 1780, 2500, 75),
  'gE:': vowel(520, 1850, 2550, 125),
  'g@': vowel(430, 1480, 2450, 55),
  /** The ending -ER, which is said as a vowel close to A */
  g6: vowel(590, 1300, 2450, 70),
  gi: vowel(290, 2200, 3000, 115),
  gI: vowel(380, 1900, 2600, 70),
  go: vowel(380, 850, 2400, 125),
  gO: vowel(520, 1050, 2450, 75),
  gu: vowel(310, 800, 2300, 115),
  gU: vowel(400, 1000, 2300, 70),
  gy: vowel(300, 1650, 2200, 115),
  gY: vowel(390, 1500, 2250, 70),
  g2: vowel(370, 1450, 2250, 125),
  g9: vowel(480, 1450, 2350, 75),
  /** EI, AU and EU */
  gaI: vowel(700, 1300, 2500, 180, [400, 2000, 2600]),
  gaU: vowel(700, 1250, 2450, 180, [420, 900, 2300]),
  gOY: vowel(530, 1000, 2400, 180, [380, 1800, 2400]),

  W: phone('glide', [290, 610, 2150], 60),
  Y: phone('glide', [260, 2070, 3020], 60),
  R: phone('glide', [310, 1060, 1380], 70),
  L: phone('glide', [310, 1050, 2880], 65),
  /** The glide in the French "lui" */
  HW: phone('glide', [270, 1750, 2150], 55),
  /** The French L, which is clear at the end of a word too */
  LC: phone('glide', [320, 1500, 2600], 60),
  /** The French R, made at the back of the mouth */
  RU: phone('uvular', [480, 1150, 2350], 65),
  /** The German R after a vowel, which is said as a short vowel close to A */
  RA: phone('glide', [590, 1300, 2450], 55),
  /** The Finnish R, one tap of the tongue */
  RR: phone('tap', [450, 1400, 1800], 45),
  M: phone('nasal', [280, 1100, 2100], 70),
  N: phone('nasal', [280, 1700, 2600], 65),
  /** The French GN */
  NY: phone('nasal', [280, 2200, 2950], 80),
  NG: phone('nasal', [280, 2100, 2900], 70),

  F: phone('fricative', [340, 1100, 2080], 90, false, 0.45, 5200),
  V: phone('fricative', [220, 1100, 2080], 65, true, 0.2, 5200),
  TH: phone('fricative', [320, 1290, 2540], 85, false, 0.4, 6000),
  DH: phone('fricative', [270, 1290, 2540], 50, true, 0.15, 6000),
  S: phone('fricative', [320, 1390, 2530], 100, false, 0.9, 6200),
  Z: phone('fricative', [240, 1390, 2530], 75, true, 0.6, 6200),
  SH: phone('fricative', [300, 1840, 2750], 100, false, 1.5, 3000),
  ZH: phone('fricative', [260, 1840, 2750], 75, true, 1, 3000),
  HH: phone('breath', [500, 1500, 2500], 60, false),
  /** The German CH after a front vowel and after a consonant, as in "ich" and "durch" */
  ICH: phone('fricative', [300, 2100, 3000], 90, false, 0.8, 4200),
  /** The German CH after A, O and U, as in "ach": breath at the back of the mouth */
  ACH: phone('velar', [520, 1200, 2400], 90, false, 0.35, 1500),

  P: phone('stop', [400, 1100, 2150], 55, false, 0.5, 1200),
  B: phone('stop', [200, 1100, 2150], 45, true, 0.3, 1200),
  T: phone('stop', [400, 1600, 2600], 55, false, 0.9, 4500),
  D: phone('stop', [200, 1600, 2600], 45, true, 0.5, 4000),
  K: phone('stop', [300, 1990, 2850], 55, false, 0.8, 2200),
  G: phone('stop', [200, 1990, 2850], 45, true, 0.5, 2000),
  CH: phone('affricate', [350, 1800, 2700], 45, false, 1.5, 3000),
  JH: phone('affricate', [250, 1800, 2700], 40, true, 1, 3000),
  /** The German Z */
  TS: phone('affricate', [350, 1600, 2600], 45, false, 0.9, 6200),
};

/** Whether the instrument knows a sound by this name */
export const isPhone = (name: string) => name === PAUSE || Object.hasOwn(PHONES, name);

export const phoneKind = (name: string) =>
  Object.hasOwn(PHONES, name) ? PHONES[name].kind : undefined;
export const isVoiced = (name: string) => Object.hasOwn(PHONES, name) && PHONES[name].voiced;

const REST: Formants = [500, 1500, 2500];
/** How much longer a doubled sound lasts */
const LONG = 1.9;
/** The level of the voice in a voiced consonant */
const HUM = 0.5;
/**
 * A vowel with a low first formant, such as I and U, comes out of the bands quieter than an open
 * one. Its voice is raised by this much to keep the vowels of a word at one loudness.
 */
const closeGain = ([f1]: Formants) => Math.min(2, Math.max(1, 1 + (520 - f1) / 260));

const frame = (
  ms: number,
  [f1, f2, f3]: Formants,
  voice: number,
  glide: number,
  breath = 0,
  hiss = 0,
  hissHz = 4000,
): Frame => ({ ms, f1, f2, f3, voice, breath, hiss, hissHz, glide });

export interface Unit {
  readonly frames: readonly Frame[];
  /** The frame that lasts as long as the note does, or -1 where the unit has none */
  readonly hold: number;
  /** The vowel that a note without words carries on */
  readonly vowel?: string;
}

/**
 * The frames of the sounds that one note says. `next` is the sound that the word goes on with
 * on the next note: a stop before the same stop is held and not let go, as in the Finnish "kukka".
 */
export function unitFrames(names: readonly string[], next?: string): Unit {
  const phones = names.filter(isPhone);
  const frames: Frame[] = [];
  /** The first frame of each sound */
  const first: number[] = [];
  for (let index = 0; index < phones.length; index++) {
    const name = phones[index];
    first.push(frames.length);
    if (name === PAUSE) {
      frames.push(frame(150, REST, 0, 30));
      continue;
    }
    const { kind, at, to, ms, voiced, hiss, hissHz } = PHONES[name];
    const after = phones[index + 1] ?? next;
    let length = 1;
    if (after === name && index + 1 < phones.length && kind !== 'stop') {
      // A doubled sound is one long sound.
      length = LONG;
      index++;
      first.push(frames.length);
    }
    if (kind === 'vowel') {
      if (to) {
        frames.push(
          frame(ms * 0.45 * length, at, closeGain(at), 45),
          frame(ms * 0.55, to, closeGain(to), ms * 0.5),
        );
      } else frames.push(frame(ms * length, at, closeGain(at), 45));
    } else if (kind === 'nasal vowel') {
      // The mouth keeps the vowel while the nose opens: the note holds the vowel, and a murmur
      // ends it. The model has no nose, so the murmur is what tells it from an open vowel.
      frames.push(
        frame(ms * 0.6 * length, at, closeGain(at) * 0.9, 45),
        frame(ms * 0.4, [280, at[1], at[2]], 0.9, 50),
      );
    } else if (kind === 'uvular') {
      // Beside a voiceless consonant the R loses its voice and is only breath, as in "trois".
      const beside = [phones[index - 1], after].some(
        (name) => name && name !== PAUSE && !PHONES[name].voiced,
      );
      frames.push(frame(ms * length, at, beside ? 0.1 : 0.45, 30, beside ? 0.6 : 0.3));
    } else if (kind === 'velar') {
      frames.push(frame(ms * length, at, 0, 30, 0.75, hiss, hissHz));
    } else if (kind === 'glide') frames.push(frame(ms * length, at, 0.85, 40));
    else if (kind === 'tap') {
      frames.push(frame(25 * length, at, 0.8, 25), frame(20, [250, at[1], at[2]], 0.2, 8));
    } else if (kind === 'nasal') frames.push(frame(ms * length, at, 1, 20));
    else if (kind === 'fricative') {
      frames.push(frame(ms * length, at, voiced ? HUM : 0, 35, 0, hiss, hissHz));
    } else if (kind === 'breath') {
      // H has the shape of the vowel that follows it.
      const follower = phones.slice(index + 1).find(isVowel);
      frames.push(frame(ms, follower ? PHONES[follower].at : REST, 0, 15, 0.7));
    } else {
      // The mouth closes, and opens with a burst unless the same stop follows.
      frames.push(frame(ms, at, voiced ? 0.15 : 0, 25));
      if (after === name) continue;
      if (kind === 'affricate') {
        frames.push(frame(voiced ? 55 : 70, at, voiced ? HUM : 0, 20, 0, hiss, hissHz));
      } else {
        frames.push(frame(voiced ? 10 : 12, at, voiced ? 0.4 : 0, 10, 0, hiss, hissHz));
        if (!voiced) frames.push(frame(22, at, 0, 15, 0.5));
      }
    }
  }

  // Every frame knows its sound. A doubled sound is counted twice and has its frames once.
  first.forEach((start, index) => {
    const end = first[index + 1] ?? frames.length;
    for (let at = start; at < end; at++) {
      frames[at] = { ...frames[at], phone: phones[index], step: at - start };
    }
  });

  // The note holds its last vowel, and the first one of a diphthong that closes towards I, U or Y.
  let held = -1;
  for (let index = phones.length - 1; index >= 0 && held < 0; index--) {
    if (isVowel(phones[index])) held = index;
  }
  if (held > 0 && 'iuy'.includes(phones[held]) && isVowel(phones[held - 1])) {
    if (phones[held - 1] !== phones[held]) held--;
  }
  if (held >= 0) return { frames, hold: first[held], vowel: phones[held] };
  // Without a vowel the note holds a sound that can last, such as M or S.
  for (let index = frames.length - 1; index >= 0; index--) {
    const { voice, hiss, ms } = frames[index];
    if (ms >= 40 && (voice >= HUM || hiss > 0.1)) return { frames, hold: index };
  }
  return { frames, hold: -1 };
}

/** A vowel on its own, for a note without words */
export function vowelUnit(name: string): Unit {
  const { at } = PHONES[isVowel(name) && Object.hasOwn(PHONES, name) ? name : 'AA'];
  const held = { ...frame(120, at, closeGain(at), 60), phone: name, step: 0 };
  return { frames: [held], hold: 0, vowel: name };
}

/**
 * How long each frame of a unit lasts on a note, in milliseconds. The held frame takes the time
 * that the other frames leave, so the consonants after it end with the note. A note that is too
 * short for its sounds hurries them, down to a limit.
 */
export function frameTimes({ frames, hold }: Unit, noteMs: number, speed: number) {
  const natural = frames.map(({ ms }) => ms / speed);
  if (hold < 0) return natural;
  const others = natural.reduce((sum, ms, index) => (index === hold ? sum : sum + ms), 0);
  const least = natural[hold] * 0.5;
  const hurry = noteMs >= others + least ? 1 : Math.max(0.4, noteMs / (others + least));
  return natural.map((ms, index) =>
    index === hold ? Math.max(least * hurry, noteMs - others * hurry) : ms * hurry,
  );
}
