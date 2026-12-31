import { describe, expect, it } from 'vitest';
import { germanOnset } from './german.js';
import { renderOffline } from './offline.js';
import { isPhone, unitFrames, vowelUnit } from './phones.js';
import { isVowel, lyricPieces, lyricSounds, wordSyllables } from './text.js';

const said = (word: string) =>
  wordSyllables(word, 'de')
    .map(({ phones }) => phones.join(' '))
    .join(' | ');
const written = (word: string) =>
  wordSyllables(word, 'de')
    .map(({ letters }) => letters.toLowerCase())
    .join('-');
/** What each note says where a word is split over notes */
const sung = (word: string) =>
  word.split('-').map((_, part) => lyricSounds({ word, part }, 'de').phones.join(' '));

describe('German spelling to sounds', () => {
  it.each([
    // Long and short vowels
    ['Tag', 'T ga: K'],
    ['Nacht', 'N ga ACH T'],
    ['Mutter', 'M gU | T g6'],
    ['Vater', 'F ga: | T g6'],
    ['Straße', 'SH T RU ga: | S g@'],
    ['fahren', 'F ga: | RU g@ N'],
    ['Liebe', 'LC gi | B g@'],
    ['sagt', 'Z ga: K T'],
    ['Seele', 'Z ge | LC g@'],
    ['Sonne', 'Z gO | N g@'],
    // Umlauts and diphthongs
    ['schön', 'SH g2 N'],
    ['müde', 'M gy | D g@'],
    ['Glück', 'G LC gY K'],
    ['Träume', 'T RU gOY | M g@'],
    ['heute', 'HH gOY | T g@'],
    ['mein', 'M gaI N'],
    ['Haus', 'HH gaU S'],
    // The two sounds of CH, and SCH, ST and SP
    ['ich', 'gI ICH'],
    ['auch', 'gaU ACH'],
    ['euch', 'gOY ICH'],
    ['durch', 'D gU RA ICH'],
    ['sechs', 'Z gE K S'],
    ['Mensch', 'M gE N SH'],
    ['Stein', 'SH T gaI N'],
    ['sprechen', 'SH P RU gE | ICH g@ N'],
    ['verstehen', 'F gE RA | SH T ge | g@ N'],
    ['Fenster', 'F gE N S | T g6'],
    ['erste', 'ge RA S | T g@'],
    // Z, V, W, S, QU and NG
    ['Zeit', 'TS gaI T'],
    ['Katze', 'K ga | TS g@'],
    ['Vogel', 'F go | G g@ LC'],
    ['Vase', 'V ga: | Z g@'],
    ['Wasser', 'V ga | S g6'],
    ['Rose', 'RU go | Z g@'],
    ['bequem', 'B g@ | K V ge M'],
    ['singen', 'Z gI NG | g@ N'],
    ['denken', 'D gE NG | K g@ N'],
    ['Nation', 'N ga: | TS gi | go N'],
    // The E without stress, the ending -ER and R after a vowel
    ['gesagt', 'G g@ | Z ga: K T'],
    ['bekommen', 'B g@ | K gO | M g@ N'],
    ['angekommen', 'ga N | G g@ | K gO | M g@ N'],
    ['geben', 'G ge | B g@ N'],
    ['gehen', 'G ge | g@ N'],
    ['Geheimnis', 'G g@ | HH gaI M | N gI S'],
    ['anderen', 'ga N | D g@ | RU g@ N'],
    ['Kindern', 'K gI N | D g6 N'],
    ['der', 'D ge RA'],
    ['Herz', 'HH gE RA TS'],
    ['Herren', 'HH gE | RU g@ N'],
    // Consonants that lose their voice at the end of a word
    ['und', 'gU N T'],
    ['lieb', 'LC gi P'],
    ['liebst', 'LC gi P S T'],
    ['Tage', 'T ga: | G g@'],
    ['König', 'K g2 | N gI ICH'],
    ['Könige', 'K g2 | N gI | G g@'],
    ['täglich', 'T gE: | K LC gI ICH'],
    // The E between the parts of a long word
    ['Sonnenschein', 'Z gO | N g@ N | SH gaI N'],
    ['Wunderland', 'V gU N | D g6 | LC ga N T'],
    ['Sehnsucht', 'Z ge N | Z gU ACH T'],
    ['Freiheit', 'F RU gaI | HH gaI T'],
    ['Moment', 'M go | M gE N T'],
    ['gelernt', 'G g@ | LC gE RA N T'],
    // Words that the rules get wrong
    ['das', 'D ga S'],
    ['von', 'F gO N'],
    ['nach', 'N ga: ACH'],
    ['Mond', 'M go N T'],
    ['Mädchen', 'M gE: T | ICH g@ N'],
    ['Computer', 'K gO M | P Y gu | T g6'],
    ['Familie', 'F ga | M gi | LC gI | g@'],
    ['Familien', 'F ga | M gi | LC gI | g@ N'],
    ['ersten', 'ge RA S | T g@ N'],
  ])('reads %s', (word, sounds) => {
    expect(said(word)).toBe(sounds);
  });

  it('reads capitals, marks and an umlaut that is a mark of its own', () => {
    expect(said('STRAẞE')).toBe(said('Straße'));
    expect(said('Scho\u0308n!')).toBe(said('schön'));
    expect(said("geht's")).toBe('G ge T S');
  });

  it('uses only sounds that the mouth can make', () => {
    const text =
      'Victor jagt zwölf Boxkämpfer quer über den großen Sylter Deich Fix Schwyz quäkt Jürgen ' +
      'blöd vom Paß Rhythmus Chor China Pferd Apfel Thema Baby Yoga Café Qualität Xylophon';
    for (const word of text.split(' ')) {
      const phones = wordSyllables(word, 'de').flatMap((syllable) => syllable.phones);
      expect(phones.some(isVowel), word).toBe(true);
      for (const phone of phones) expect(isPhone(phone), `${word}: ${phone}`).toBe(true);
    }
  });
});

describe('German syllables', () => {
  it('starts a syllable with one consonant, or with a group that starts a word', () => {
    expect(germanOnset([])).toBe(0);
    expect(germanOnset(['NG'])).toBe(0);
    expect(germanOnset(['N', 'S', 'T'])).toBe(1);
    expect(germanOnset(['RA', 'T'])).toBe(1);
    expect(germanOnset(['T', 'LC'])).toBe(1);
    expect(germanOnset(['T', 'RU'])).toBe(2);
    expect(germanOnset(['RA', 'SH', 'T'])).toBe(2);
    expect(germanOnset(['SH', 'P', 'RU'])).toBe(3);
    expect(germanOnset(['K', 'V'])).toBe(2);
  });

  it('writes the syllables where the sounds fall', () => {
    for (const word of [
      'lie-be',
      'mut-ter',
      'was-ser',
      'stra-ße',
      'kat-ze',
      'zu-cker',
      'glück-lich',
      'sin-gen',
      'ge-hen',
      'rei-he',
      'ma-schi-ne',
      'deut-sche',
      'fens-ter',
      'ap-fel',
      'ge-spro-chen',
      'be-trach-ten',
      'viel-leicht',
      'au-to-bahn',
      'e-wig-keit',
      'the-a-ter',
    ]) {
      expect(written(word.replaceAll('-', ''))).toBe(word);
    }
  });

  it('splits a line of words and keeps its marks', () => {
    expect(lyricPieces('Wir fahren, fahren auf der Autobahn: 2 Straßen!', 'de')).toEqual([
      'Wir',
      'fah-',
      'ren,',
      'fah-',
      'ren',
      'auf',
      'der',
      'Au-',
      'to-',
      'bahn:',
      'zwei',
      'Stra-',
      'ßen!',
    ]);
    expect(lyricPieces('Scho\u0308ne', 'de')).toEqual(['Schö-', 'ne']);
  });

  it('says a syllable as a part of the whole word', () => {
    // "be" alone would be long, and "sen" alone would start with a voiced S and end the word.
    expect(sung('Lie-be')).toEqual(['LC gi', 'B g@']);
    expect(sung('Was-ser')).toEqual(['V ga', 'S g6']);
    expect(sung('Ta-ge')).toEqual(['T ga:', 'G g@']);
    expect(sung('ge-sagt')).toEqual(['G g@', 'Z ga: K T']);
    expect(lyricSounds({ word: 'Ta-ge', part: 0 }, 'de').next).toBe('G');
    // Split in another way than its syllables fall, every piece is a word of its own.
    expect(sung('Sonnen-schein')).toEqual(['Z gO N g@ N', 'SH gaI N']);
  });

  it('says a sentence on one note, with its digits', () => {
    expect(lyricSounds({ word: 'ich bin 1 Mensch', part: 0 }, 'de').phones).toEqual(
      'gI ICH B gI N gaI N S M gE N SH'.split(' '),
    );
  });
});

describe('the German sounds of the mouth', () => {
  it('makes the CH of "ach" from breath and the CH of "ich" from hiss', () => {
    const ach = unitFrames(['ga', 'ACH']).frames.at(-1)!;
    const ich = unitFrames(['gI', 'ICH']).frames.at(-1)!;
    expect(ach.voice).toBe(0);
    expect(ich.voice).toBe(0);
    expect(ach.breath).toBeGreaterThan(ich.breath);
    expect(ich.hiss).toBeGreaterThan(ach.hiss);
    expect(ich.hissHz).toBeGreaterThan(ach.hissHz);
  });

  it('closes the mouth before the hiss of Z', () => {
    const [closed, hiss] = unitFrames(['TS', 'gaI', 'T']).frames;
    expect(closed).toMatchObject({ voice: 0, hiss: 0 });
    expect(hiss.hiss).toBeGreaterThan(0.5);
    expect(hiss.hissHz).toBe(6200);
  });

  it('holds the vowel and not the R that follows it', () => {
    const unit = unitFrames(['HH', 'gE', 'RA', 'TS']);
    expect(unit.vowel).toBe('gE');
    expect(unit.frames[unit.hold]).toMatchObject({ f1: 510, f2: 1780 });
    expect(vowelUnit('ga:').frames[0]).toMatchObject({ f1: 720 });
  });

  it('holds the start of a diphthong', () => {
    const unit = unitFrames(['M', 'gaI', 'N']);
    expect(unit.frames[unit.hold]).toMatchObject({ f1: 700, f2: 1300 });
    expect(unit.frames[unit.hold + 1]).toMatchObject({ f1: 400, f2: 2000 });
  });

  it('sings Ü and U with formants of their own, the same in blocks of any size', () => {
    const values = { language: 3, detune: 0, vibrato: 0, spread: 0 };
    const render = (word: string, block = 128) =>
      renderOffline(
        values,
        [{ start: 0, end: 0.8, pitch: 45, velocity: 1, lyric: { word, part: 0 } }],
        1.8,
        { block },
      ).left;
    /** The level near a frequency, from 100 ms of the held vowel */
    const level = (side: Float32Array, low: number, high: number) => {
      let power = 0;
      for (let hz = low; hz < high; hz += 10) {
        let re = 0;
        let im = 0;
        for (let i = 0; i < 4800; i++) {
          re += side[19_200 + i] * Math.cos((2 * Math.PI * hz * i) / 48_000);
          im += side[19_200 + i] * Math.sin((2 * Math.PI * hz * i) / 48_000);
        }
        power += re * re + im * im;
      }
      return 10 * Math.log10(power);
    };
    const front = (side: Float32Array) => level(side, 1400, 2000) - level(side, 500, 1000);
    const early = render('früh');
    expect(front(early) - front(render('Schuh'))).toBeGreaterThan(10);
    expect(early.subarray(1.6 * 48_000).every((x) => x === 0)).toBe(true);
    const odd = render('früh', 37);
    expect(early.every((x, i) => Math.abs(x - odd[i]) < 1e-6)).toBe(true);
  });
});
