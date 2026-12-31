import type { SungLyric } from '../../../shared/lyrics.js';
import { HELD, JOINED } from '../../../shared/lyrics.js';
import {
  ENGLISH_DIGITS,
  englishOnset,
  englishSounds,
  isEnglishVowel,
  listedWord,
} from './english.js';
import type { Sound, Syllable } from './english.js';
import {
  endsInClitic,
  FRENCH_DIGITS,
  frenchLetters,
  frenchOnset,
  frenchSounds,
  isFrenchVowel,
} from './french.js';
import {
  GERMAN_DIGITS,
  germanCapitals,
  germanLetters,
  germanOnset,
  germanSounds,
  isGermanVowel,
} from './german.js';

/**
 * From words to the sounds of notes. A word becomes sounds by the rules of its language, the
 * sounds fall into syllables, and a syllable is what one note says.
 */

export const LANGUAGES = ['en', 'fi', 'fr', 'de'] as const;
export type Language = (typeof LANGUAGES)[number];

/** A silence between the words of a phrase, after a comma or at the end of a sentence */
export const PAUSE = '_';

const FINNISH_DIGITS = [
  'nolla',
  'yksi',
  'kaksi',
  'kolme',
  'neljä',
  'viisi',
  'kuusi',
  'seitsemän',
  'kahdeksan',
  'yhdeksän',
];

const FINNISH_VOWELS = 'aeiouyäö';
/** Finnish is written as it sounds: a letter is a sound, and a doubled letter is a long one. */
const FINNISH: Readonly<Record<string, readonly string[]>> = {
  A: ['a'],
  E: ['e'],
  I: ['i'],
  O: ['o'],
  U: ['u'],
  Y: ['y'],
  Ä: ['ä'],
  Ö: ['ö'],
  Å: ['o'],
  B: ['B'],
  C: ['K'],
  D: ['D'],
  F: ['F'],
  G: ['G'],
  H: ['HH'],
  J: ['Y'],
  K: ['K'],
  L: ['L'],
  M: ['M'],
  N: ['N'],
  P: ['P'],
  Q: ['K'],
  R: ['RR'],
  S: ['S'],
  Š: ['SH'],
  T: ['T'],
  V: ['V'],
  W: ['V'],
  X: ['K', 'S'],
  Z: ['T', 'S'],
  Ž: ['ZH'],
};

function finnishSounds(word: string): Sound[] {
  const sounds: Sound[] = [];
  [...word].forEach((letter, at) => {
    // NG is a long velar nasal, and N before K is the same sound.
    const velar = letter === 'N' && 'GK'.includes(word[at + 1] ?? ' ');
    const nasal = letter === 'G' && word[at - 1] === 'N';
    const phones = velar || nasal ? ['NG'] : (FINNISH[letter] ?? []);
    for (const phone of phones) sounds.push({ phone, at });
  });
  return sounds;
}

const FINNISH_DIPHTHONGS = new Set(
  'ai ei oi ui yi äi öi au eu iu ou ey äy öy iy ie uo yö'.split(' '),
);

export const isVowel = (phone: string) =>
  isEnglishVowel(phone) ||
  isFrenchVowel(phone) ||
  isGermanVowel(phone) ||
  (phone.length === 1 && FINNISH_VOWELS.includes(phone));

const ONSETS: Readonly<Record<Language, (cluster: readonly string[]) => number>> = {
  en: englishOnset,
  fi: () => 1,
  fr: frenchOnset,
  de: germanOnset,
};

/** Where the syllables of a word start, as indexes of its sounds. The first is always 0. */
function syllableStarts(phones: readonly string[], language: Language) {
  const starts = [0];
  /** The vowels of the syllable that is open */
  let nucleus: string[] = [];
  let cluster = 0;
  phones.forEach((phone, index) => {
    if (!isVowel(phone)) {
      cluster++;
      return;
    }
    if (cluster && nucleus.length) {
      starts.push(index - ONSETS[language](phones.slice(index - cluster, index)));
      nucleus = [];
    } else if (!cluster && nucleus.length) {
      const last = nucleus.at(-1)!;
      const together =
        language === 'fi' &&
        nucleus.length < 2 &&
        (last === phone || FINNISH_DIPHTHONGS.has(last + phone));
      if (!together) {
        starts.push(index);
        nucleus = [];
      }
    }
    nucleus.push(phone);
    cluster = 0;
  });
  return starts;
}

const LETTERS = /[\p{L}]/u;
const isLetterVowel = (letter: string) => 'AEIOUYÄÖÜ'.includes(letter);

/** A word in the capital letters that its syllables are written in */
const capitals = (word: string, language: Language) =>
  language === 'fr'
    ? frenchLetters(word)
    : language === 'de'
      ? germanLetters(word)
      : [...word.toUpperCase()].filter((letter) => LETTERS.test(letter)).join('');

/** The word as its syllables have to spell it for a line of words to be split there */
const spelled = (word: string, language: Language) =>
  language === 'fr'
    ? word.toUpperCase().replace(/[’ʼ]/g, "'")
    : language === 'de'
      ? germanCapitals(word)
      : word.toUpperCase();

const SOUNDS: Readonly<Record<Language, (letters: string, sung: boolean) => Sound[]>> = {
  en: englishSounds,
  fi: finnishSounds,
  fr: frenchSounds,
  de: germanSounds,
};

/**
 * The syllables of one word, with the letters each one covers. A French word can be `sung` with
 * the E at its end, which is silent in speech.
 */
export function wordSyllables(word: string, language: Language, sung = false): Syllable[] {
  const letters = capitals(word, language);
  if (!letters) return [];
  if (language === 'en') {
    const listed = listedWord(letters);
    if (listed) return [...listed];
  }
  const sounds = SOUNDS[language](letters, sung);
  if (!sounds.length) return [];
  const phones = sounds.map(({ phone }) => phone);
  const starts = syllableStarts(phones, language);
  // A syllable is written from the letter of its first sound. Two syllables that start in one
  // letter, as the sounds of X do, cannot be told apart in writing, so the word stays whole.
  const cuts = starts.map((start, index) => {
    if (!index) return 0;
    const { at } = sounds[start];
    // An H that is not said goes with the vowel after it, as in "ca-hier".
    const last = sounds[start - 1].phone;
    if (language === 'fr' && letters[at - 1] === 'H' && isFrenchVowel(last)) return at - 1;
    // So does the German H that makes a vowel long, and the G of NG: "ge-hen", "sin-gen".
    if (language === 'de' && isGermanVowel(sounds[start].phone)) {
      const before = letters[at - 1];
      if (before === 'H' ? isGermanVowel(last) : before === 'G' && last === 'NG') return at - 1;
    }
    // CK ends the syllable of the short vowel before it, as in "glück-lich".
    if (language === 'de' && letters.startsWith('CK', at) && !isLetterVowel(letters[at + 2])) {
      return at + 2;
    }
    // A doubled letter that is one sound is split in the middle, as in "but-ter".
    return language !== 'fi' && letters[at] === letters[at + 1] && !isLetterVowel(letters[at])
      ? at + 1
      : at;
  });
  const written = cuts.every((cut, index) => !index || cut > cuts[index - 1]);
  if (!written) return [{ letters, phones }];
  return starts.map((start, index) => ({
    letters: letters.slice(cuts[index], cuts[index + 1]),
    phones: phones.slice(start, starts[index + 1]),
  }));
}

const DIGITS: Readonly<Record<Language, readonly string[]>> = {
  en: ENGLISH_DIGITS,
  fi: FINNISH_DIGITS,
  fr: FRENCH_DIGITS,
  de: GERMAN_DIGITS,
};

/** Digits as the words that name them, one by one */
const spellDigits = (text: string, language: Language) =>
  text.replace(/\d/g, (digit) => ` ${DIGITS[language][Number(digit)]} `);

/**
 * A line of words as one piece for each note. A word falls into its syllables, and every piece
 * but the last of a word ends in a hyphen. Hyphens that the writer put in a word are kept as the
 * only places where it is split.
 */
export function lyricPieces(text: string, language: Language): string[] {
  const pieces: string[] = [];
  // An accent that is written as a mark of its own would count as a letter.
  if (language === 'fr' || language === 'de') text = text.normalize('NFC');
  for (const token of spellDigits(text, language).split(/\s+/).filter(Boolean)) {
    if (token === HELD) pieces.push(HELD);
    else if (token.includes(JOINED) || !LETTERS.test(token)) pieces.push(token);
    else if (/[-‐]/.test(token)) {
      const parts = token.split(/[-‐]+/);
      const open = /[-‐]$/.test(token);
      parts
        .filter(Boolean)
        .forEach((part, index, all) =>
          pieces.push(index < all.length - 1 || open ? `${part}-` : part),
        );
    } else {
      // Marks around the word stay on its first and last piece.
      const [, before = '', word = '', after = ''] =
        /^([^\p{L}]*)(.*?)([^\p{L}]*)$/u.exec(token) ?? [];
      const syllables = wordSyllables(word, language);
      const exact = syllables.map(({ letters }) => letters).join('') === spelled(word, language);
      if (syllables.length < 2 || !exact) pieces.push(token);
      else {
        let at = 0;
        syllables.forEach(({ letters }, index) => {
          const part = word.slice(at, (at += letters.length));
          const last = index === syllables.length - 1;
          pieces.push(`${index ? '' : before}${part}${last ? after : '-'}`);
        });
      }
    }
  }
  return pieces;
}

/** The sounds of words in a row, with pauses where the marks ask for them */
function phraseSounds(text: string, language: Language) {
  const phones: string[] = [];
  for (const token of spellDigits(text, language).split(/\s+/).filter(Boolean)) {
    for (const syllable of wordSyllables(token, language)) phones.push(...syllable.phones);
    if (/[,;:]$/.test(token)) phones.push(PAUSE);
    else if (/[.!?…]$/.test(token)) phones.push(PAUSE, PAUSE);
  }
  while (phones.at(-1) === PAUSE) phones.pop();
  return phones;
}

export interface Spoken {
  readonly phones: readonly string[];
  /** The sound that the next piece of the word starts with */
  readonly next?: string;
}

/** The sounds that a note says: its piece of the word, pronounced as part of the whole word */
export function lyricSounds({ word, part }: SungLyric, language: Language): Spoken {
  const pieces = word.split('-').filter(Boolean);
  if (pieces.length < 2) return { phones: phraseSounds(word, language) };
  // French can also be split before the silent E of its end, which is then sung: "lu-ne".
  const ways = language !== 'fr' ? [false] : endsInClitic(pieces) ? [] : [false, true];
  for (const sung of ways) {
    const syllables = wordSyllables(pieces.join(''), language, sung);
    if (syllables.length !== pieces.length) continue;
    const next = syllables[part + 1]?.phones[0];
    return { phones: syllables[part]?.phones ?? [], ...(next && { next }) };
  }
  // The writer split the word in another way than its syllables fall: every piece on its own.
  return { phones: phraseSounds(pieces[part] ?? '', language) };
}
