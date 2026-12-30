import { describe, expect, it } from 'vitest';
import { englishOnset, englishSounds } from './english.js';
import { isPhone } from './phones.js';
import { lyricPieces, lyricSounds, PAUSE, wordSyllables } from './text.js';
import type { Language } from './text.js';

const said = (word: string, language: Language = 'en') =>
  wordSyllables(word, language)
    .map(({ phones }) => phones.join(' '))
    .join(' | ');
const written = (word: string, language: Language = 'en') =>
  wordSyllables(word, language)
    .map(({ letters }) => letters.toLowerCase())
    .join('-');

describe('English spelling to sounds', () => {
  it('reads common words by rule', () => {
    expect(said('we')).toBe('W IY');
    expect(said('are')).toBe('AA R');
    expect(said('the')).toBe('DH AX');
    expect(said('this')).toBe('DH IH S');
    expect(said('night')).toBe('N AY T');
    expect(said('speaking')).toBe('S P IY | K IH NG');
    expect(said('station')).toBe('S T EY | SH AX N');
    expect(said('voices')).toBe('V OY | S IH Z');
    expect(said('three')).toBe('TH R IY');
    expect(said('singing')).toBe('S IH NG | IH NG');
    expect(said('dreams')).toBe('D R IY M Z');
  });

  it('knows the words that rules get wrong', () => {
    expect(said('robots')).toBe('R OW | B AA T S');
    expect(said('machine')).toBe('M AX | SH IY N');
    expect(said('music')).toBe('M Y UW | Z IH K');
    expect(said('AeonTune')).toBe('IY | AA N | T UW N');
    expect(said('love')).toBe('L AH V');
  });

  it('uses only sounds that the mouth can make', () => {
    const text =
      'the quick brown fox jumps over a lazy dog while vexed judges choose which pleasure ' +
      'through singing thin measures of joy and youth yearning about boiling oil here';
    for (const word of text.split(' ')) {
      const sounds = englishSounds(word.toUpperCase());
      expect(sounds.length, word).toBeGreaterThan(0);
      for (const { phone, at } of sounds) {
        expect(isPhone(phone), `${word}: ${phone}`).toBe(true);
        expect(at, word).toBeLessThan(word.length);
      }
    }
  });

  it('starts a syllable with the consonants that can start a word', () => {
    expect(englishOnset(['M', 'P', 'Y'])).toBe(2);
    expect(englishOnset(['K', 'S', 'T', 'R'])).toBe(3);
    expect(englishOnset(['N', 'D'])).toBe(1);
    expect(englishOnset(['NG'])).toBe(0);
    expect(englishOnset(['T', 'L'])).toBe(1);
    expect(englishOnset([])).toBe(0);
  });

  it('writes the syllables where the sounds fall', () => {
    expect(written('computer')).toBe('com-pu-ter');
    expect(written('yesterday')).toBe('ye-ster-day');
    expect(written('november')).toBe('no-vem-ber');
    expect(written('talking')).toBe('tal-king');
    expect(written('butter')).toBe('but-ter');
    expect(written('happy')).toBe('hap-py');
    expect(written('table')).toBe('ta-ble');
  });
});

describe('Finnish spelling to sounds', () => {
  it('reads a letter as a sound', () => {
    expect(said('kone', 'fi')).toBe('K o | N e');
    expect(said('hyvää', 'fi')).toBe('HH y | V ä ä');
    expect(said('yötä', 'fi')).toBe('y ö | T ä');
    expect(said('ruoka', 'fi')).toBe('RR u o | K a');
    // NG is one long sound, and N before K is the same sound.
    expect(said('kengät', 'fi')).toBe('K e NG | NG ä T');
    expect(said('aurinko', 'fi')).toBe('a u | RR i NG | K o');
  });

  it('splits syllables before the last consonant and between vowels that do not belong together', () => {
    expect(written('kukka', 'fi')).toBe('kuk-ka');
    expect(written('lauantai', 'fi')).toBe('lau-an-tai');
    expect(written('koe', 'fi')).toBe('ko-e');
    expect(written('aie', 'fi')).toBe('ai-e');
    expect(written('strategia', 'fi')).toBe('stra-te-gi-a');
    expect(written('maa', 'fi')).toBe('maa');
    expect(written('sähkö', 'fi')).toBe('säh-kö');
  });
});

describe('a line of words for notes', () => {
  it('gives every syllable a piece and marks the pieces that a word goes on from', () => {
    expect(lyricPieces('We are the robots', 'en')).toEqual(['We', 'are', 'the', 'ro-', 'bots']);
    expect(lyricPieces('Minä olen kone, joka laulaa.', 'fi')).toEqual([
      'Mi-',
      'nä',
      'o-',
      'len',
      'ko-',
      'ne,',
      'jo-',
      'ka',
      'lau-',
      'laa.',
    ]);
  });

  it('keeps the hyphens, held notes and joined words that the writer chose', () => {
    expect(lyricPieces('ro-bots _ in+the com-pu- ter', 'en')).toEqual([
      'ro-',
      'bots',
      '_',
      'in+the',
      'com-',
      'pu-',
      'ter',
    ]);
    expect(lyricPieces("don't 42", 'en')).toEqual(["don't", 'four', 'two']);
    expect(lyricPieces('  ', 'en')).toEqual([]);
  });

  it('says a piece as part of its whole word', () => {
    // "chine" alone would start with CH.
    expect(lyricSounds({ word: 'ma-chine', part: 1 }, 'en')).toEqual({ phones: ['SH', 'IY', 'N'] });
    expect(lyricSounds({ word: 'ma-chine', part: 0 }, 'en')).toEqual({
      phones: ['M', 'AX'],
      next: 'SH',
    });
    expect(lyricSounds({ word: 'kuk-ka', part: 0 }, 'fi')).toEqual({
      phones: ['K', 'u', 'K'],
      next: 'K',
    });
    // A word that is split in another way than its syllables is said piece by piece.
    expect(lyricSounds({ word: 'mach-i-ne', part: 1 }, 'en').phones).toEqual(['AY']);
    expect(lyricSounds({ word: 'ro-bots', part: 5 }, 'en').phones).toEqual([]);
  });

  it('says several words on one note, with pauses at the marks', () => {
    expect(lyricSounds({ word: 'we are, the robots. 1', part: 0 }, 'en').phones).toEqual(
      [
        'W',
        'IY',
        'AA',
        'R',
        PAUSE,
        'DH',
        'AX',
        'R',
        'OW',
        'B',
        'AA',
        'T',
        'S',
        PAUSE,
        PAUSE,
      ].concat(['W', 'AH', 'N']),
    );
    expect(lyricSounds({ word: '?!', part: 0 }, 'en').phones).toEqual([]);
  });
});
