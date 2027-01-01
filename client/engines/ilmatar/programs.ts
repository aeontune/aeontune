import type { EngineProgram } from '../engine.js';

/*
 * The programs set who sings and how, not what is sung: the words are on the notes. Without words
 * a program hums or holds its vowel. Every program sings its notes as they are written, so a low
 * voice wants low notes and a high voice high ones. A smaller mouth has its formants further up,
 * about 2 to 4 semitones for the voice of a woman against that of a man.
 */

const SOUND = { mm: 0, ooh: 1, aah: 2, oh: 3 };
const VOICES = { two: 1, three: 2 };

const program = (
  id: string,
  name: string,
  category: string,
  values: Record<string, number>,
): EngineProgram => ({ id, name, category, values });

export const ILMATAR_PROGRAMS: readonly EngineProgram[] = [
  program('studio-voice', 'Studio voice', 'Lead', {}),
  program('high-studio-voice', 'High studio voice', 'Lead', {
    size: 3,
    tension: 0.5,
    breath: 0.25,
  }),
  program('deep-studio-voice', 'Deep studio voice', 'Lead', { size: -2.5, tension: 0.6 }),
  program('free-voice', 'Free voice', 'Lead', { tune: 0, vibrato: 0.5 }),
  program('high-free-voice', 'High free voice', 'Lead', {
    tune: 0,
    vibrato: 0.5,
    size: 3,
    tension: 0.5,
    breath: 0.3,
  }),

  program('hard-tune', 'Hard tune', 'Hard tune', { tune: 1, vibrato: 0, compress: 0.5 }),
  program('high-hard-tune', 'High hard tune', 'Hard tune', {
    tune: 1,
    vibrato: 0,
    size: 3,
    breath: 0.25,
    compress: 0.5,
  }),
  program('deep-hard-tune', 'Deep hard tune', 'Hard tune', {
    tune: 1,
    vibrato: 0,
    size: -2.5,
    tension: 0.65,
    compress: 0.5,
  }),
  // Every long note visits a neighbour, so that the steps of the tuning are heard.
  program('turning-tune', 'Turning tune', 'Hard tune', {
    tune: 1,
    vibrato: 0,
    turns: 1,
    color: 1,
    size: 1.5,
    compress: 0.5,
  }),

  program('soft-voice', 'Soft voice', 'Soft', {
    tune: 0.2,
    size: 1,
    tension: 0.25,
    breath: 0.4,
    inhale: 0.15,
    bright: 0.4,
    sibilance: 0.35,
    attack: 0.5,
    release: 0.5,
    compress: 0.5,
  }),
  program('high-soft-voice', 'High soft voice', 'Soft', {
    tune: 0.2,
    size: 3.5,
    tension: 0.25,
    breath: 0.4,
    inhale: 0.15,
    bright: 0.4,
    sibilance: 0.35,
    attack: 0.5,
    release: 0.5,
    compress: 0.5,
  }),
  program('deep-soft-voice', 'Deep soft voice', 'Soft', {
    tune: 0.2,
    size: -2,
    tension: 0.3,
    breath: 0.4,
    inhale: 0.15,
    bright: 0.4,
    sibilance: 0.35,
    attack: 0.5,
    release: 0.5,
    compress: 0.5,
  }),

  program('humming', 'Humming', 'Hum', { sound: SOUND.mm, tune: 0.2, attack: 0.5, release: 0.5 }),
  program('high-humming', 'High humming', 'Hum', {
    sound: SOUND.mm,
    tune: 0.2,
    size: 3,
    tension: 0.45,
    attack: 0.5,
    release: 0.5,
  }),
  program('deep-humming', 'Deep humming', 'Hum', {
    sound: SOUND.mm,
    tune: 0.2,
    size: -2.5,
    attack: 0.5,
    release: 0.5,
  }),
  program('tuned-humming', 'Tuned humming', 'Hum', { sound: SOUND.mm, tune: 1, vibrato: 0 }),

  program('ooh', 'Ooh', 'Vowel', {
    sound: SOUND.ooh,
    tune: 0.3,
    size: 1.5,
    attack: 0.5,
    release: 0.5,
  }),
  program('aah', 'Aah', 'Vowel', {
    sound: SOUND.aah,
    tune: 0.3,
    size: 1.5,
    attack: 0.5,
    release: 0.5,
  }),
  program('tuned-oh', 'Tuned oh', 'Vowel', { sound: SOUND.oh, tune: 1, vibrato: 0, compress: 0.5 }),

  // A choir spreads the pitch, so its programs leave the notes of a chord where they are.
  program('backing-choir', 'Backing choir', 'Choir', {
    sound: SOUND.ooh,
    voices: VOICES.three,
    spread: 0.8,
    tune: 0.2,
    turns: 0,
    size: 1.5,
    tension: 0.4,
    breath: 0.3,
    inhale: 0,
    attack: 0.6,
    release: 0.6,
  }),
  program('high-choir', 'High choir', 'Choir', {
    sound: SOUND.aah,
    voices: VOICES.three,
    spread: 0.9,
    tune: 0.2,
    turns: 0,
    size: 3.5,
    tension: 0.4,
    breath: 0.3,
    inhale: 0,
    attack: 0.6,
    release: 0.65,
  }),
  program('deep-choir', 'Deep choir', 'Choir', {
    sound: SOUND.oh,
    voices: VOICES.three,
    spread: 0.8,
    tune: 0.2,
    turns: 0,
    size: -2.5,
    tension: 0.45,
    inhale: 0,
    attack: 0.6,
    release: 0.6,
  }),
  program('humming-choir', 'Humming choir', 'Choir', {
    sound: SOUND.mm,
    voices: VOICES.three,
    spread: 0.8,
    tune: 0.2,
    turns: 0,
    inhale: 0,
    attack: 0.65,
    release: 0.65,
  }),
  program('tuned-doubles', 'Tuned doubles', 'Choir', {
    voices: VOICES.two,
    spread: 1,
    tune: 0.9,
    turns: 0,
    vibrato: 0,
    size: 1,
    inhale: 0,
    compress: 0.5,
  }),
];
