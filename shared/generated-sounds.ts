import type { InstrumentPatch } from './instrument-patch.js';
import { derivedRandom } from './seeded-random.js';

/*
 * The sounds that the generators give to new songs. The instruments themselves live in the
 * client, so this module names them by ID only. `client/generated-sounds.test.ts` checks that
 * every engine, program, control and drum machine named here exists.
 */

/** The sound of a generated melodic track */
export interface GeneratedSound {
  /** The synth engine */
  readonly presetId: string;
  /** The program of the engine, with the controls that the generator turns */
  readonly patch: InstrumentPatch;
}

const program =
  (presetId: string) =>
  (id: string, values: InstrumentPatch['values'] = {}): GeneratedSound => ({
    presetId,
    patch: { program: id, values },
  });
const otava = program('otava');
const ukko = program('ukko');

/**
 * The bass programs of Otava sound an octave below their notes. The song generator writes its
 * bass from E1 up, where Ukko sounds as written and an octave lower would be lost on most
 * speakers, so Otava plays at the written octave here.
 */
const AS_WRITTEN = { octave: 0 };

/** Drum machines with a kick, a clap and a closed hi-hat, which are the drums of a song */
export const SONG_KITS = ['tr-808', 'tr-909', 'chip', 'sid', 'hex'] as const;

/** Steady basses for short notes off the beat. Wobbles and risers need lines of their own. */
export const BASS_SOUNDS: readonly GeneratedSound[] = [
  otava('rolling-bass', AS_WRITTEN),
  otava('deep-sub', AS_WRITTEN),
  otava('rubber-bass', AS_WRITTEN),
  ukko('sub-sine'),
  ukko('saw-bass'),
  ukko('rubber-bass'),
  ukko('fm-donk'),
];

/** Pads and stabs for a chord that is held through its bar */
export const CHORD_SOUNDS: readonly GeneratedSound[] = [
  otava('seven-sisters'),
  otava('polar-strings'),
  otava('tidal-sweep'),
  otava('warehouse-stab'),
  otava('organ-stab'),
  ukko('northern-pad'),
  ukko('pwm-strings'),
  ukko('vowel-choir'),
];

/**
 * Leads and plucks for a line of eighth notes. The Arp programs of Otava are left out: their
 * arpeggiator starts again on every note of a line that is an arpeggio already, which doubles or
 * breaks it.
 */
export const LEAD_SOUNDS: readonly GeneratedSound[] = [
  otava('north-lead'),
  otava('square-one'),
  otava('storm-lead'),
  ukko('storm-lead'),
  ukko('pulse-lead'),
  ukko('glass-pluck'),
  ukko('phase-pluck'),
  ukko('digital-pluck'),
];

/** The drum machines of acid. The Random Acid song was written for the TR-909. */
export const ACID_KITS = ['tr-909', 'tr-808', 'tr-606'] as const;

const SONG_SALT = 0x50756e64;
const ACID_SALT = 0x61636964;

/** The instruments of a generated song. The drum tracks share one drum machine. */
export function songSounds(seed: number) {
  const random = derivedRandom(seed, SONG_SALT);
  const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)];
  return {
    kit: pick(SONG_KITS),
    bass: pick(BASS_SOUNDS),
    chords: pick(CHORD_SOUNDS),
    lead: pick(LEAD_SOUNDS),
  };
}

/** The drum machine of a Random Acid song */
export function acidKit(seed: number): (typeof ACID_KITS)[number] {
  return ACID_KITS[Math.floor(derivedRandom(seed, ACID_SALT)() * ACID_KITS.length)];
}
