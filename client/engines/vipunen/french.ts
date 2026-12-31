import type { Sound } from './english.js';

/**
 * French spelling to sounds, by rule. A rule turns the letters between `<` and `>` into sounds
 * where the letters before and after them fit, and the first rule that fits wins. The set is
 * written for this instrument, and a list of common words covers what the rules get wrong.
 *
 * What stands before and after the letters is a regular expression, in which a space is the edge
 * of the word and three signs have a meaning of their own: `v` a vowel, `c` a consonant, and `~`
 * consonants at the end of a word that are not said. `!` after an N or M says that it only makes
 * the vowel before it nasal, because no vowel, H, N or M follows.
 *
 * `*` is the E at the end of a word that is silent in speech and may be sung, as in "lu-ne".
 */
const RULES = `
<AIENT> =fE
<AILL>=fa Y
<AIL>S? =fa Y
<AI[NM]>!=fE~
F<AI>S(ONS|AI|ANT|EU)=f@
<A[IÎ]>=fE
<AY>v=fE Y
<AY>=fE
<AU>R=fO
<AU>=fo
<A[NM]>!=fa~
<[AÀÂÄ]>=fa
M<B>~ =
<BB?>=B
<CCH>=K
<CC>[EIYÉÈÊ]=K S
<CC>=K
<CH>([RLN]|Œ|OEU)=K
<CH>=SH
<CK>=K
<CQU>=K
<C>[EIYÉÈÊËÎÏ]=S
(N|SPE)<CT>S? =
<CT>S? =K T
N<C>S? =
<C>=K
<Ç>=S
<D>~ =
<DD?>=D
<EAU>=fo
<EUILL>=f9 Y
<EUIL>=f9 Y
<EILL>=fE Y
<EIL>S? =fE Y
<EI[NM]>!=fE~
<EI>=fE
 <EU>=f2
<EÛ>=f2
<EU>(~|E(S|NT)?) =f2
<EU>(X|SE|[DT]v|[DT]R)=f2
<EU>=f9
 (c+|[QG]U)<E> =f@
 (c+|[QG]U)<ES> =fe
v.*<E>MMENT =fa
v.*M<ENT> =fa~
v.*<ENTS> =fa~
v.*<ENT> =*
[ÉIY]<EN>S? =fE~
 <EM>M=fa~
<E[NM]>!=fa~
v.*<ES?> =*
<ER>S? =fe
<EZ> =fe
<ET>S? =fE
(AI|OI|OU)<E>[RM]v=
<E>(CH|PH|TH|GN)=f@
<E>[BCDFGKPTV][LR]=f@
<E>(cc|X|cS? )=fE
<E>=f@
<É>=fe
<[ÈÊË]>=fE
(OEU|ŒU)<FS> =
<FF?>=F
<GN>=NY
<GG>=G
<GE>[AOÂ]=ZH
<GUEILL?>=G f9 Y
<GU>[EIYÉÈÊ]=G
<G>[EIYÉÈÊÎ]=ZH
[NR]<G>~ =
<G>TS? =
<G>=G
<H>=
 (v|M)?<ILL>=fi LC
(TRANQU| V)<ILL>=fi LC
<ILL>=fi Y
<[IÎÏ][NM]>!=fE~
[VT]<IENT> =Y fE~
<IEN>S? =Y fE~
<I>E(S|NT)? =fi
[BCDFGKPTV][LR]<I>v=fi Y
<I>v=Y
<[IÎÏ]>=fi
<J>=ZH
<KK?>=K
<LL?>=LC
<MM?>=M
<NN?>=N
<(OEU|ŒU|Œ)ILL?>=f9 Y
<(OEU|ŒU)>(~|FS) =f2
<(OEU|ŒU)>=f9
<Œ>=fe
<OI[NM]>!=W fE~
<O[IÎ]>=W fa
<OY>v=W fa Y
<OY>=W fa
<OUILL>=fu Y
<OUIL>S? =fu Y
<OU>E(S|NT)? =fu
<OU>E[RM]v=fu
[BCDFGKPTV][LR]<OU>=fu
<OU>v=W
<O[UÙÛO]>=fu
<O[NM]>!=fO~
<O>~ =fo
<O>(Sv|TION)=fo
<O>=fO
<Ô>=fo
<PH>=F
M<P>T=
<P>~ =
<PP?>=P
<QU?>=K
<R[RH]?>=RU
<SCH>=SH
<SC>[EIYÉÈÊ]=S
<SH>=SH
<SS>=S
<ST>S? =S T
<S>~ =
(v|TRAN)<S>v=Z
<S>=S
 <T> =T
<T[TH]>=T
[^SX]<T>I(ON|AL|EL|EU|ENC)=S
A<T>IES? =S
<T>~ =
<T>=T
<UEILL>=f9 Y
<UEIL>S? =f9 Y
<UM> =fO M
<U[NM]>!=fE~
<UY>v=HW fi Y
<U>[IÎ]=HW
<[UÛÙÜ]>=fy
<V>=V
<W>=W
<X>IÈME=Z
 H?E<X>v=G Z
<XC>[EIÉÈ]=K S
<X>~ =
<X>=K S
<Y[NM]>!=fE~
<Y>v=Y
<Y>=fi
<Z>~ =
<ZZ?>=Z
`;

const VOWEL_LETTERS = 'AEIOUYÀÂÄÆÉÈÊËÎÏÔÖŒÙÛÜŸ';
const SIGNS: Readonly<Record<string, string>> = {
  v: `[${VOWEL_LETTERS}]`,
  c: '[BCDFGHJKLMNPQRSTVWXZÇ]',
  '~': '[DTPSXZ]*',
  '!': `(?![${VOWEL_LETTERS}HNM])`,
};
const pattern = (signs: string) => signs.replace(/[vc~!]/g, (sign) => SIGNS[sign]);

interface Rule {
  readonly left?: RegExp;
  /** The letters of the rule at the place that is read, with what has to follow them */
  readonly here: RegExp;
  readonly phones: readonly string[];
}

/**
 * The rules by the letter that they start with, which keeps the search short: words are read on
 * the audio thread.
 */
const BY_LETTER = new Map<string, Rule[]>();
for (const line of RULES.split('\n')) {
  const parsed = /^(.*)<(.+)>(.*)=(.*)$/.exec(line);
  if (!parsed) continue;
  const [, left, letters, right, phones] = parsed;
  const rule: Rule = {
    ...(left && { left: new RegExp(`(?:${pattern(left)})$`) }),
    here: new RegExp(`(${letters})(?=${pattern(right)})`, 'y'),
    phones: phones.split(' ').filter(Boolean),
  };
  // A rule starts with a letter, with one of the letters in `[]` or with one of the words in `()`.
  const [, some, words] = /^(?:\[(.+?)\]|\((.+?)\))/.exec(letters) ?? [];
  const first = some ?? words?.split('|').map((word) => word[0]) ?? letters[0];
  for (const letter of new Set(first)) {
    BY_LETTER.set(letter, [...(BY_LETTER.get(letter) ?? []), rule]);
  }
}

/**
 * Words that the rules get wrong, with the letters and the sounds split in the same places. The
 * same word with an S at its end is found too.
 */
const WORDS: Readonly<Record<string, string>> = {
  'ab-sent': 'fa P|S fa~',
  'ac-cent': 'fa K|S fa~',
  a: 'fa',
  'a-gent': 'fa|ZH fa~',
  ai: 'fe',
  'ai-guil-le': 'fE|G HW fi|Y *',
  'ai-ment': 'fE|M *',
  'al-cool': 'fa LC|K fO LC',
  'a-mer': 'fa|M fE RU',
  août: 'fu T',
  'ar-gent': 'fa RU|ZH fa~',
  'au-jour-d’hui': 'fo|ZH fu RU|D HW fi',
  'au-to-bus': 'fo|T fo|B fy S',
  'au-tom-ne': 'fo|T fO|N *',
  brut: 'B RU fy T',
  bus: 'B fy S',
  but: 'B fy T',
  'can-cer': 'K fa~|S fE RU',
  cent: 'S fa~',
  cet: 'S fE T',
  cher: 'SH fE RU',
  clef: 'K LC fe',
  'cli-ent': 'K LC fi|Y fa~',
  'con-tent': 'K fO~|T fa~',
  'cou-vent': 'K fu|V fa~',
  'des-sous': 'D f@|S fu',
  'des-sus': 'D f@|S fy',
  dix: 'D fi S',
  donc: 'D fO~ K',
  'dor-ment': 'D fO RU|M *',
  'é-cho': 'fe|K fo',
  'en-fer': 'fa~|F fE RU',
  'en-nui': 'fa~|N HW fi',
  'en-vers': 'fa~|V fE RU',
  es: 'fE',
  est: 'fE',
  'es-to-mac': 'fE S|T fO|M fa',
  et: 'fe',
  eu: 'fy',
  'ex-a-men': 'fE G|Z fa|M fE~',
  'ex-cel-lent': 'fE K|S fE|LC fa~',
  'fem-me': 'F fa|M *',
  fer: 'F fE RU',
  fier: 'F Y fE RU',
  fils: 'F fi S',
  'for-ment': 'F fO RU|M *',
  'fu-sil': 'F fy|Z fi',
  gaz: 'G fa Z',
  'gen-til': 'ZH fa~|T fi',
  'hé-las': 'fe|LC fa S',
  'heu-reux': 'f2|RU f2',
  'heu-reu-se': 'f2|RU f2|Z *',
  hier: 'Y fE RU',
  'hi-ver': 'fi|V fE RU',
  'in-no-cent': 'fi|N fO|S fa~',
  'in-ter-net': 'fE~|T fE RU|N fE T',
  'ja-dis': 'ZH fa|D fi S',
  'la-ser': 'LC fa|Z fE RU',
  lent: 'LC fa~',
  'long-temps': 'LC fO~|T fa~',
  lys: 'LC fi S',
  'ma-ïs': 'M fa|fi S',
  mars: 'M fa RU S',
  mer: 'M fE RU',
  'mes-sieurs': 'M fe|S Y f2',
  'mon-sieur': 'M f@|S Y f2',
  net: 'N fE T',
  'oi-gnon': 'fO|NY fO~',
  'or-ches-tre': 'fO RU|K fE S|T RU *',
  'o-ri-ent': 'fO|RU fi|Y fa~',
  os: 'fO S',
  ours: 'fu RU S',
  'ou-til': 'fu|T fi',
  'pa-rent': 'P fa|RU fa~',
  'par-fum': 'P fa RU|F fE~',
  'pa-ti-ent': 'P fa|S Y|fa~',
  'pa-ys': 'P fe|fi',
  'pa-y-sa-ge': 'P fe|fi|Z fa|ZH *',
  pied: 'P Y fe',
  plus: 'P LC fy',
  porc: 'P fO RU',
  'pré-sent': 'P RU fe|Z fa~',
  'ré-cent': 'RU fe|S fa~',
  'se-cond': 'S f@|G fO~',
  'se-con-de': 'S f@|G fO~|D *',
  sens: 'S fa~ S',
  sept: 'S fE T',
  'ser-pent': 'S fE RU|P fa~',
  six: 'S fi S',
  'so-len-nel': 'S fO|LC fa|N fE LC',
  'sour-cil': 'S fu RU|S fi',
  'sou-vent': 'S fu|V fa~',
  stop: 'S T fO P',
  sud: 'S fy D',
  'su-per': 'S fy|P fE RU',
  'ta-bac': 'T fa|B fa',
  'ta-lent': 'T fa|LC fa~',
  tous: 'T fu',
  'tra-vers': 'T RU fa|V fE RU',
  'tor-rent': 'T fO|RU fa~',
  'u-ni-vers': 'fy|N fi|V fE RU',
  'ur-gent': 'fy RU|ZH fa~',
  vent: 'V fa~',
  ver: 'V fE RU',
  vers: 'V fE RU',
  'vi-rus': 'V fi|RU fy S',
  'wa-gon': 'V fa|G fO~',
};

const APOSTROPHES = /['’ʼ]/g;

/** The sounds of the listed words. Every sound of a syllable stands at its first letter. */
const LISTED = new Map<string, readonly Sound[]>(
  Object.entries(WORDS).map(([spelling, sounds]) => {
    const letters = spelling.toUpperCase().replace(APOSTROPHES, "'").split('-');
    let at = 0;
    const listed = sounds.split('|').flatMap((phones, index) => {
      const start = at;
      at += letters[index].length;
      return phones.split(' ').map((phone) => ({ phone, at: start }));
    });
    return [letters.join(''), listed];
  }),
);

/** The words that lose their vowel before another vowel, as they sound then */
const ELIDED: Readonly<Record<string, string>> = {
  C: 'S',
  D: 'D',
  J: 'ZH',
  L: 'LC',
  M: 'M',
  N: 'N',
  S: 'S',
  T: 'T',
  QU: 'K',
  JUSQU: 'ZH fy S K',
  LORSQU: 'LC fO RU S K',
  PUISQU: 'P HW fi S K',
  QUELQU: 'K fE LC K',
  QUOIQU: 'K W fa K',
};

/** A word in capital letters. It keeps the apostrophes that stand for a letter left out. */
export function frenchLetters(word: string) {
  const letters = word
    .normalize('NFC')
    .toUpperCase()
    .replace(APOSTROPHES, "'")
    .replace(/[^\p{L}']/gu, '')
    .replace(/^'+/, '');
  const bare = letters.replace(/'+$/, '');
  return letters !== bare && bare in ELIDED ? `${bare}'` : bare;
}

function ruled(word: string): Sound[] {
  const text = ` ${word} `;
  const sounds: Sound[] = [];
  let at = 1;
  while (at <= word.length) {
    const before = text.slice(0, at);
    let length = 1;
    for (const { left, here, phones } of BY_LETTER.get(text[at]) ?? []) {
      here.lastIndex = at;
      const letters = here.exec(text)?.[1];
      if (!letters || (left && !left.test(before))) continue;
      length = letters.length;
      phones.forEach((phone, index) => {
        // The first sound of a rule comes from its first letter and the last from its last. The
        // Y that I makes before a vowel belongs to the vowel, as in "cri-er".
        const share = phones.length > 1 ? index / (phones.length - 1) : 0;
        const offset =
          length === 1 && index && phone === 'Y' ? 1 : Math.round(share * (length - 1));
        sounds.push({ phone, at: at - 1 + offset });
      });
      break;
    }
    at += length;
  }
  return sounds;
}

/**
 * The sounds of a word from `frenchLetters`, with the letter that each comes from. The silent E
 * at the end of a word is a sound of its own when it is `sung`.
 */
export function frenchSounds(word: string, sung = false): Sound[] {
  const sounds: Sound[] = [];
  let from = 0;
  const listed = (part: string) =>
    LISTED.get(part) ?? (part.endsWith('S') ? LISTED.get(part.slice(0, -1)) : undefined);
  const parts = LISTED.has(word) ? [word] : (word.match(/[^']*'|[^']+/g) ?? []);
  for (const part of parts) {
    const elided = part.endsWith("'") ? part.slice(0, -1) : '';
    const said =
      elided in ELIDED
        ? ELIDED[elided].split(' ').map((phone, index, all) => ({
            phone,
            // The last consonant goes with the vowel after it, as in "jus-qu'à".
            at: index && index === all.length - 1 ? elided.length - 2 : 0,
          }))
        : (listed(part) ?? ruled(elided || part));
    for (const { phone, at } of said) {
      if (phone !== '*') sounds.push({ phone, at: from + at });
      else if (sung) sounds.push({ phone: 'f@', at: from + at });
    }
    from += part.length;
  }
  return sounds;
}

/**
 * Pieces that are words of their own after a hyphen, as in "dis-moi" and "est-ce". Read as one
 * word, the letters before them would no longer be silent.
 */
const CLITICS = new Set('ce ci je tu moi toi lui nous vous même mêmes'.split(' '));
export const endsInClitic = (pieces: readonly string[]) =>
  CLITICS.has((pieces.at(-1) ?? '').toLowerCase().replace(/[^\p{L}]/gu, ''));

export const FRENCH_DIGITS = [
  'zéro',
  'un',
  'deux',
  'trois',
  'quatre',
  'cinq',
  'six',
  'sept',
  'huit',
  'neuf',
];

const VOWELS = new Set('fa fe fE f@ fi fo fO fu fy f2 f9 fa~ fE~ fO~'.split(' '));
export const isFrenchVowel = (phone: string) => VOWELS.has(phone);

const STOPS = new Set('P B T D K G F V'.split(' '));

/** How many consonants before a vowel start its syllable */
export function frenchOnset(cluster: readonly string[]) {
  let onset = Math.min(1, cluster.length);
  // A glide takes the consonant before it, and R and L take a stop: "trois", "pa-trie".
  if (['Y', 'W', 'HW'].includes(cluster.at(-1) ?? '') && cluster.length > 1) onset = 2;
  const liquid = cluster.at(-onset);
  const stop = cluster.at(-onset - 1) ?? '';
  const pair = liquid === 'RU' || (liquid === 'LC' && !'TD'.includes(stop));
  return pair && STOPS.has(stop) ? onset + 1 : onset;
}
