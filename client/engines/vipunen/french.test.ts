import { describe, expect, it } from 'vitest';
import { renderOffline } from './offline.js';
import { isPhone, unitFrames, vowelUnit } from './phones.js';
import { frenchOnset } from './french.js';
import { isVowel, lyricPieces, lyricSounds, wordSyllables } from './text.js';

const said = (word: string) =>
  wordSyllables(word, 'fr')
    .map(({ phones }) => phones.join(' '))
    .join(' | ');
const written = (word: string) =>
  wordSyllables(word, 'fr')
    .map(({ letters }) => letters.toLowerCase())
    .join('-');
/** What each note says where a word is split over notes */
const sung = (word: string) =>
  word.split('-').map((_, part) => lyricSounds({ word, part }, 'fr').phones.join(' '));

describe('French spelling to sounds', () => {
  it.each([
    // Nasal vowels, and the same letters where a vowel or a second N follows
    ['bon', 'B fO~'],
    ['bonne', 'B fO N'],
    ['vin', 'V fE~'],
    ['lune', 'LC fy N'],
    ['un', 'fE~'],
    ['temps', 'T fa~'],
    ['chien', 'SH Y fE~'],
    ['loin', 'LC W fE~'],
    ['pleine', 'P LC fE N'],
    // Endings that are not said, and those that are
    ['petit', 'P f@ | T fi'],
    ['petite', 'P f@ | T fi T'],
    ['grands', 'G RU fa~'],
    ['beaucoup', 'B fo | K fu'],
    ['chantent', 'SH fa~ T'],
    ['moment', 'M fO | M fa~'],
    ['chanter', 'SH fa~ | T fe'],
    ['avec', 'fa | V fE K'],
    ['hiver', 'fi | V fE RU'],
    // U and OU, EU, OI
    ['tu', 'T fy'],
    ['tout', 'T fu'],
    ['nuit', 'N HW fi'],
    ['oui', 'W fi'],
    ['bleu', 'B LC f2'],
    ['fleur', 'F LC f9 RU'],
    ['cœur', 'K f9 RU'],
    ['coeur', 'K f9 RU'],
    ['voix', 'V W fa'],
    ['voyage', 'V W fa | Y fa ZH'],
    // GN, CH, J, G and C, LL
    ['montagne', 'M fO~ | T fa NY'],
    ['chat', 'SH fa'],
    ['jour', 'ZH fu RU'],
    ['rouge', 'RU fu ZH'],
    ['guitare', 'G fi | T fa RU'],
    ['garçon', 'G fa RU | S fO~'],
    ['cinq', 'S fE~ K'],
    ['famille', 'F fa | M fi Y'],
    ['ville', 'V fi LC'],
    ['soleil', 'S fO | LC fE Y'],
    ['nation', 'N fa | S Y fO~'],
    // Accents
    ['été', 'fe | T fe'],
    ['forêt', 'F fO | RU fE'],
    ['noël', 'N fO | fE LC'],
    ['là', 'LC fa'],
    ['rose', 'RU fo Z'],
    // Words that the rules get wrong
    ['femme', 'F fa M'],
    ['femmes', 'F fa M'],
    ['monsieur', 'M f@ | S Y f2'],
    ['est', 'fE'],
    ['fils', 'F fi S'],
  ])('reads %s', (word, sounds) => {
    expect(said(word)).toBe(sounds);
  });

  it('reads a word after an apostrophe as it would alone', () => {
    expect(said("l'eau")).toBe('LC fo');
    expect(said('l’eau')).toBe('LC fo');
    expect(said("c'est")).toBe('S fE');
    expect(said("j'ai")).toBe('ZH fe');
    expect(said("qu'il")).toBe('K fi LC');
    expect(said("l'hiver")).toBe('LC fi | V fE RU');
    expect(said("jusqu'à")).toBe('ZH fy S | K fa');
    expect(said("aujourd'hui")).toBe('fo | ZH fu RU | D HW fi');
    // An accent can be a mark of its own, as text from some systems has it.
    expect(said('e\u0301te\u0301')).toBe(said('été'));
  });

  it('uses only sounds that the mouth can make', () => {
    const text =
      'portez ce vieux whisky au juge blond qui fume près du kiosque où huit agneaux dorment ' +
      'dès noël maïs exquis gueule œil œufs façon hâte île rhume schéma yoga zigzag';
    for (const word of text.split(' ')) {
      const phones = wordSyllables(word, 'fr').flatMap((syllable) => syllable.phones);
      expect(phones.some(isVowel), word).toBe(true);
      for (const phone of phones) expect(isPhone(phone), `${word}: ${phone}`).toBe(true);
    }
  });
});

describe('French syllables', () => {
  it('starts a syllable with one consonant, a stop with R or L, or a consonant with a glide', () => {
    expect(frenchOnset([])).toBe(0);
    expect(frenchOnset(['RU', 'D'])).toBe(1);
    expect(frenchOnset(['S', 'P', 'RU'])).toBe(2);
    expect(frenchOnset(['T', 'LC'])).toBe(1);
    expect(frenchOnset(['T', 'RU', 'W'])).toBe(3);
    expect(frenchOnset(['K', 'S', 'Y'])).toBe(2);
  });

  it('writes the syllables where the sounds fall', () => {
    for (const word of [
      'bon-jour',
      'mai-son',
      'pe-tit',
      'é-toile',
      'es-prit',
      'at-ten-tion',
      'bril-ler',
      'cri-er',
      'ca-hier',
      'mon-tagne',
      'vo-yage',
      'sa-me-di',
      'thé-âtre',
      "l'oi-seau",
    ]) {
      expect(written(word.replaceAll('-', ''))).toBe(word);
    }
  });

  it('splits a line of words and keeps its apostrophes and marks', () => {
    expect(lyricPieces("L’oiseau chante, l'eau brille : 2 étoiles !", 'fr')).toEqual([
      'L’oi-',
      'seau',
      'chante,',
      "l'eau",
      'brille',
      ':',
      'deux',
      'é-',
      'toiles',
      '!',
    ]);
    expect(lyricPieces('e\u0301te\u0301', 'fr')).toEqual(['é-', 'té']);
  });

  it('says the last syllable as a part of the whole word', () => {
    // "tit" alone is the same here, but "son" alone would start with S and "tion" with T.
    expect(sung('pe-tit')).toEqual(['P f@', 'T fi']);
    expect(sung('mai-son')).toEqual(['M fE', 'Z fO~']);
    expect(sung('na-tion')).toEqual(['N fa', 'S Y fO~']);
    expect(sung("l'oi-seau")).toEqual(['LC W fa', 'Z fo']);
    expect(lyricSounds({ word: 'mai-son', part: 0 }, 'fr').next).toBe('Z');
  });

  it('sings the silent E of an ending that the writer gave a note', () => {
    expect(said('lune')).toBe('LC fy N');
    expect(sung('lu-ne')).toEqual(['LC fy', 'N f@']);
    expect(sung('ro-ses')).toEqual(['RU fo', 'Z f@']);
    expect(sung('chan-tent')).toEqual(['SH fa~', 'T f@']);
    expect(sung('fem-me')).toEqual(['F fa', 'M f@']);
  });

  it('keeps words apart that French joins with a hyphen', () => {
    expect(sung('dis-moi')).toEqual(['D fi', 'M W fa']);
    expect(sung('est-ce')).toEqual(['fE', 'S f@']);
    expect(sung('peut-être')).toEqual(['P f2', 'T fE T RU']);
  });
});

describe('the French sounds of the mouth', () => {
  it('holds a nasal vowel open and ends it with a murmur', () => {
    const unit = unitFrames(['B', 'fO~']);
    expect(unit.vowel).toBe('fO~');
    expect(unit.frames[unit.hold]).toMatchObject({ f1: 440, f2: 740 });
    expect(unit.frames[unit.hold + 1]).toMatchObject({ f1: 280 });
    expect(vowelUnit('fO~').frames[0]).toMatchObject({ f1: 440 });
  });

  it('takes the voice from an R beside a voiceless consonant', () => {
    const [rouge] = unitFrames(['RU', 'fu', 'ZH']).frames;
    const trois = unitFrames(['T', 'RU', 'W', 'fa']).frames[3];
    expect(rouge).toMatchObject({ f1: 480, voice: 0.45 });
    expect(trois).toMatchObject({ f1: 480, voice: 0.1 });
    expect(trois.breath).toBeGreaterThan(rouge.breath);
  });

  it('sings U and OU with formants of their own, the same in blocks of any size', () => {
    const values = { language: 2, detune: 0, vibrato: 0, spread: 0 };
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
    const front = (side: Float32Array) => level(side, 1500, 2300) - level(side, 500, 1000);
    const tu = render('tu');
    expect(front(tu) - front(render('tout'))).toBeGreaterThan(10);
    expect(tu.subarray(1.6 * 48_000).every((x) => x === 0)).toBe(true);
    const odd = render('tu', 37);
    expect(tu.every((x, i) => Math.abs(x - odd[i]) < 1e-6)).toBe(true);
  });
});
