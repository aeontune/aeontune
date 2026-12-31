import { isVoiced, phoneKind } from '../vipunen/phones.js';
import type { Unit } from '../vipunen/phones.js';
import type { Language } from '../vipunen/text.js';
import { isVowel } from '../vipunen/text.js';

/**
 * The words of a note as positions of a singing mouth. The sounds, their order and their length
 * come from Vipunen, which reads the words. What a mouth, a nose and a stream of air do in each of
 * them is here, because Vipunen has only what a vocoder needs to hear.
 */
export interface Posture {
  readonly f1: number;
  readonly f2: number;
  readonly f3: number;
  /** How much sound leaves the lips, and how much leaves the nose, from 0 to 1 */
  readonly lips: number;
  readonly nose: number;
  /** The frequency that the closed mouth takes out of the sound of the nose */
  readonly hollow: number;
  readonly voice: number;
  /** Air through an open throat, which the mouth colours as it does the voice */
  readonly breath: number;
  /** Air through a narrow place, at a level against a sung vowel, with a colour of its own */
  readonly hiss: number;
  readonly colour: Colour;
  /** Milliseconds that the mouth takes to arrive */
  readonly move: number;
}

/** Two bands of noise: centre and width in hertz, and the share of the second */
type Colour = readonly [number, number, number, number, number];

const SHARP: Colour = [6600, 2200, 9400, 3500, 0.7];
const HUSHED: Colour = [2900, 900, 5200, 2600, 0.5];
const FLAT: Colour = [1900, 2400, 7600, 6000, 0.9];
const SOFT: Colour = [3500, 900, 5600, 2600, 0.4];
const DENTAL: Colour = [4200, 2200, 7400, 3600, 0.6];
const LABIAL: Colour = [900, 1200, 3200, 4000, 0.35];

/** The noise of a sound, at a level against the vowels, and its colour */
const NOISE: Readonly<Record<string, readonly [number, Colour]>> = {
  S: [0.26, SHARP],
  Z: [0.11, SHARP],
  TS: [0.26, SHARP],
  SH: [0.3, HUSHED],
  ZH: [0.13, HUSHED],
  CH: [0.3, HUSHED],
  JH: [0.16, HUSHED],
  F: [0.085, FLAT],
  V: [0.025, FLAT],
  TH: [0.07, FLAT],
  DH: [0.015, FLAT],
  ICH: [0.14, SOFT],
  T: [0.18, DENTAL],
  D: [0.08, DENTAL],
  P: [0.14, LABIAL],
  B: [0.07, LABIAL],
  K: [0.19, LABIAL],
  G: [0.08, LABIAL],
};

/** What the closed mouth takes out of the sound of the nose: the longer the mouth, the lower */
const HOLLOWS: Readonly<Record<string, number>> = { M: 800, N: 1600, NY: 2300, NG: 3300 };
const LABIALS = 'M P B F V W'.split(' ');
const VELARS = 'K G NG'.split(' ');

/** How far a consonant follows the vowel beside it, from its own place to that of the vowel */
const follows = (phone: string) => (LABIALS.includes(phone) ? 0.6 : 0.35);

export const REST: Posture = {
  f1: 500,
  f2: 1500,
  f3: 2500,
  lips: 1,
  nose: 0,
  hollow: 1600,
  voice: 0,
  breath: 0,
  hiss: 0,
  colour: SHARP,
  move: 60,
};

/** A breath in, through a mouth that is getting ready */
export const inhale = ({ f1, f2, f3 }: Posture, level: number): Posture => ({
  ...REST,
  f1: (f1 + 550) / 2,
  f2: (f2 + 1500) / 2,
  f3: (f3 + 2500) / 2,
  breath: level,
  move: 120,
});

/** The postures of the frames of a unit, one for each */
export function postures({ frames }: Unit, language: Language): Posture[] {
  const vowels = frames.map(({ phone = '' }) => isVowel(phone));
  return frames.map((frame, index) => {
    const { phone = '', step = 0, f1, f2, f3 } = frame;
    const kind = phoneKind(phone);
    if (!kind) return REST;
    const own: Posture = { ...REST, f1, f2, f3 };
    if (language === 'fi') {
      // The Finnish L is clear, and the Finnish V is a glide without any hiss.
      if (phone === 'L') return { ...own, f2: 1450, f3: 2600, voice: 0.9, lips: 0.7, move: 55 };
      if (phone === 'V') return { ...own, f1: 280, f2: 900, voice: 0.85, lips: 0.7, move: 55 };
    }
    if (kind === 'vowel') return { ...own, voice: 1, move: step ? 120 : 95 };
    if (kind === 'nasal vowel') {
      // The nose opens and stays open. Vipunen has none and ends such a vowel in a murmur.
      const { f1 } = frames[step ? index - 1 : index];
      return { ...own, f1, voice: 1, lips: 0.85, nose: 0.6, hollow: 700 };
    }

    // The mouth is on its way to the next vowel, or still leaves the last one.
    let beside = vowels.indexOf(true, index);
    if (beside < 0) beside = vowels.lastIndexOf(true, index);
    const vowel = beside < 0 ? undefined : frames[beside];
    let place: Pick<Posture, 'f1' | 'f2' | 'f3'> = { f1, f2, f3 };
    if (vowel && kind !== 'glide') {
      if (VELARS.includes(phone)) {
        // The back of the tongue meets the palate where the vowel has it, and F2 and F3 meet.
        const near = Math.min(2350, Math.max(950, vowel.f2 * 1.12));
        place = { f1, f2: near, f3: Math.max(near + 350, vowel.f3 * 0.92) };
      } else {
        const share = follows(phone);
        const towards = (from: number, to: number) => from + (to - from) * share;
        place = { f1, f2: towards(f2, vowel.f2), f3: towards(f3, vowel.f3) };
      }
    }
    const mouth = { ...own, ...place, move: 50 };
    const [hiss, colour] = NOISE[phone] ?? [0, SHARP];
    const voiced = isVoiced(phone);

    switch (kind) {
      case 'glide':
        return { ...own, voice: 0.9, lips: phone === 'L' || phone === 'LC' ? 0.7 : 0.85, move: 65 };
      case 'tap':
        // The tongue touches the palate for a moment.
        return step
          ? { ...mouth, voice: 0.6, lips: 0.12, move: 25 }
          : { ...mouth, voice: 0.9, lips: 0.75, move: 40 };
      case 'nasal':
        return { ...mouth, voice: 0.95, lips: 0, nose: 1, hollow: HOLLOWS[phone] ?? 1600 };
      case 'uvular':
        return { ...own, voice: frame.voice, breath: frame.breath * 0.6, lips: 0.8, move: 45 };
      case 'breath':
        return { ...own, breath: 0.5, move: 60 };
      case 'velar':
        return { ...own, breath: 0.65, move: 50 };
      case 'fricative':
        return { ...mouth, voice: voiced ? 0.75 : 0, lips: voiced ? 0.65 : 1, hiss, colour };
      default: {
        if (step === 0) {
          // A closed mouth. Voice goes on behind it in B, D and G, as a low murmur.
          return { ...mouth, f1: 220, voice: voiced ? 0.45 : 0, lips: 0.12, move: 45 };
        }
        const breathes = language === 'en' || language === 'de';
        if (step === 2) return { ...mouth, breath: breathes ? 0.4 : 0.15, move: 45 };
        const burst: Colour = VELARS.includes(phone)
          ? [Math.max(1200, place.f2), 700, 5000, 3000, 0.25]
          : colour;
        return {
          ...mouth,
          voice: voiced ? 0.6 : 0,
          lips: voiced ? 0.5 : 1,
          breath: voiced || kind === 'affricate' ? 0 : 0.2,
          hiss,
          colour: burst,
          move: 35,
        };
      }
    }
  });
}
