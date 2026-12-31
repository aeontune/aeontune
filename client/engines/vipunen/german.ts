import type { Sound } from './english.js';
import { parseRules, readByRules } from './rules.js';

/**
 * German spelling to sounds, by rules in the form that `rules.ts` reads. The set is written for
 * this instrument, and a list of common words covers what the rules get wrong.
 *
 * Signs with a meaning of their own: `v` a vowel, `c` a consonant, `k` a consonant that is one
 * sound by itself, `l` what follows a long vowel, `i` a prefix without stress, as in "gesagt",
 * `p` a prefix that can stand apart from its verb, as in "aufstehen", and `q` any prefix.
 *
 * A vowel is long before a single consonant that a vowel or the end of the word follows, before
 * ß, before another vowel and at the end of a word, and short before two consonants. The rules
 * above that one catch the unstressed E of endings and prefixes, and what else does not fit.
 * Stress is not marked.
 */
const RULES = `
<AA>=ga:
<AH>=ga:
<A[IY]>=gaI
<AU>=gaU
 q*SPR<A>CH=ga:
v.*<A>S =ga
<A>l=ga:
<A>=ga
<ÄU>=gOY
<ÄH>=gE:
SPR<Ä>CH=gE:
N<Ä>CHST=gE:
<Ä>l=gE:
<Ä>=gE
<BB>=B
<B>LICH=P
<B>=B
[AEOUÜÖ]<CHS>(?!T)=K S
 <CH>[AORL]=K
(EU|ÄU)<CH>=ICH
[AOU]<CH>=ACH
<CH>=ICH
<CK>=K
<C>[EIÄÖY]=TS
<C>=K
<D>T=
<DD>=D
<D>LICH=T
<D>=D
 p?[GB]<E>(E(I|ND|HR)|[AOUÄÖÜ])=g@
<EE>=ge
<E[IY]>=gaI
<EU>=gOY
 p?G<EH>(E(?!I)|N|T|ST| )=ge
 p?[GB]<E>H=g@
<EH>=ge
 p?G<E>(B(EN?|T|ST) |GEN)=ge
 p?G<E>(RN|ST(ERN|EN?) |L[DBT])=gE
 B<E>(SS|ST(E[NMRS]?)? |TT|CH|RG|CK|LL|NZ)=gE
 B<E>(TE[NT]?|SEN) =ge
 p?[GB]<E>c=g@
(TROTZ|SEIT|AUßER|NACH|ZU|VOR| IN)D<E>M =ge
 <E>RINNER=gE
 V<E>R(EIN|ÄND)=gE
<E>NTLICH=g@
(W| S|[BGRNF]S|BL|SP| BE)<E>ND=gE
<E>(NT|NZ|MBER)=gE
(LAT|MOD|KAS|TAV|INT|EXT)<E>RN=gE
[WZ]<E>LT =gE
v.*<ER>(N|S|T|ST|NS|NE[NMRS]?|LICH(E[NMRS]?)?)? =g6
[TD]<E>TE(N|T|ST)? =g@
v.*<E>(L[NST]?|LST|M|NS?|ND(S|E[NMRS]?)?|S|ST|T) =g@
v.*<E>[RNL](E[NMRS]?|UNG(EN)?|IN(NEN)?|ISCH(E[NMRS]?)?) =g@
v.*<E>(LOS|VOLL)(E[NMRS]?)? =g@
v.*(?<! p*ic*)<ER>c+(?!E(N|M|S|R|L|T|ST|ND|RN|LN)? )v=g6
v.*(?<! p*ic*)(?<! p+c+)<E>(N(?!N)c|M(?!M)c|L(?![LDT])c|S(?![STPC])c)=g@
<E> =g@
<E>l=ge
<E>=gE
<[ÉÈ]>=ge
<FF>=F
<F>=F
<GG>=G
<G>LICH=K
<G>=G
(EI|AU|EU)<H>(E(?!IT)|T |ST |N| )=
<H>=HH
<IEH>=gi
<IE>=gi
<IH>=gi
<IG>(KEIT(EN)?|S|ST|T|TE[NMRS]?)? =gI ICH
v.*<I>G(E[NMRS]?|LICH(E[NMRS]?)?) =gI
v.*<I>[SN] =gI
<I>v=gi
<I>l=gi
<I>=gI
<J>=Y
<KK>=K
<K>=K
<LL>=LC
<L>=LC
<MM>=M
<M>=M
 (A|U|EI)<N>G(E(?!L)|L|R)=N
<NG>=NG
<N>K=NG
<NN>=N
<N>=N
<OO>=go
<OH>=go
<O>l=go
<O>=gO
<ÖH>=g2
H<Ö>CHST=g2
<Ö>l=g2
<Ö>=g9
<PF>=P F
<PH>=F
<PP>=P
<P>=P
<QU>=K V
<Q>=K
 <RH>=RU
<RR?>v=RU
<RR?>=RA
<SCH>=SH
<SS>=S
<ß>=S
 (ER|BE|GE|UNTER)<S>T(E[NMRS]?|ENS)? =S
 GE<S>TERN=S
 EIN<S>T =S
 q*<S>[TP]=SH
<S>T(ÜR|OR |ORE|RAUM|RÄUM|AG|ÄG|ANZ|ÄNZ)=S
v.*(EN|ER|EL)<S>[TP][RL]?(?!E[NMRS]? )v=SH
 q*<S>v=Z
(v|[LMNR])<S>v=Z
<S>=S
<T>Z=
<T>H(AUS|ÄUS|EIT|AFT|OF |ÖF|ERR|EIM|ALT)=T
<TH>=T
<T>ION=TS
<TT>=T
<T>=T
<UH>=gu
 q*S<U>CH=gu
(B|T|K|FL)<U>CH(?!T)=gu
v.*<U>[MS] =gU
<U>l=gu
<U>=gU
<ÜH>=gy
[BT]<Ü>CH=gy
<Ü>l=gy
<Ü>=gY
 <V>(ER|OR|ON |OM |OLL|ÖLL|OLK|ÖLK|IEL|IER|ATER|ÄTER|OGEL|ÖGEL|IEH|ETTER)=F
<V> =F
<V>=V
<W>=V
<X>=K S
 <Y>v=Y
<Y> =gi
<Y>l=gy
<Y>=gY
<ZZ>=TS
<Z>=TS
`;

const VOWEL = '[AEIOUYÄÖÜ]';
/** A consonant that is written with one letter and is not the start of CH, SCH, CK or NG */
const SINGLE = '[BDFGKLMNPRSTVWZ]';
const APART =
  'AN|AUF|AUS|EIN|VOR|MIT|AB|ZU|NACH|UM|HIN|HER|WEG|LOS|UN|UNTER|ÜBER|DURCH|ZURÜCK|VORBEI|WIEDER|DA';
const RULED = parseRules(RULES, {
  v: VOWEL,
  c: '[BCDFGHJKLMNPQRSTVWXZß]',
  k: SINGLE,
  // The endings of a verb keep the long vowel of its stem, as in "sagt" and "lebst", and so do
  // -LICH, -HEIT and -BAR. A stop with L or R starts the next syllable: "Adler", "übrig".
  l: `(?:ß|${VOWEL}| |${SINGLE}(?:${VOWEL}| |LICH|HEIT|BAR)|[BG](?:S?T|D|TE[NMRST]?|TEST|S) |[BG]NIS|[BDGPTK][LR]${VOWEL})`,
  i: '(?:GE|BE|VER|ZER|ENT|ER)',
  p: `(?:${APART})`,
  q: `(?:${APART}|GE|BE|VER|ER|ZER|ENT|BEI)`,
});

/**
 * Words that the rules get wrong, with the letters and the sounds split in the same places. The
 * same word with an S at its end is found too, and one that ends in E with N, M, R or S after it.
 */
const WORDS: Readonly<Record<string, string>> = {
  ab: 'ga P',
  'a-bend-stern': 'ga:|B g@ N T|SH T gE RA N',
  am: 'ga M',
  an: 'ga N',
  art: 'ga: RA T',
  arzt: 'ga: RA TS T',
  bart: 'B ga: RA T',
  'be-quem': 'B g@|K V ge M',
  'ber-lin': 'B gE RA|LC gi N',
  'be-vor': 'B g@|F go RA',
  bin: 'B gI N',
  bis: 'B gI S',
  'bis-her': 'B gI S|HH ge RA',
  'biss-chen': 'B gI S|ICH g@ N',
  chef: 'SH gE F',
  'com-pu-ter': 'K gO M|P Y gu|T g6',
  'da-heim': 'D ga|HH gaI M',
  'da-her': 'D ga|HH ge RA',
  'da-hin': 'D ga|HH gI N',
  'da-ran': 'D ga|RU ga N',
  das: 'D ga S',
  'da-von': 'D ga|F gO N',
  des: 'D gE S',
  'er-de': 'ge RA|D g@',
  erst: 'ge RA S T',
  'ers-te': 'ge RA S|T g@',
  es: 'gE S',
  'ex-trem': 'gE K S|T RU ge M',
  'fa-mi-li-e': 'F ga|M gi|LC gI|g@',
  'fe-ri-en': 'F ge|RU gI|g@ N',
  'ge-bet': 'G g@|B ge T',
  'ge-spens-ter': 'G g@|SH P gE N S|T g6',
  hat: 'HH ga T',
  herd: 'HH ge RA T',
  'hier-her': 'HH gi RA|HH ge RA',
  hin: 'HH gI N',
  'hin-ter-her': 'HH gI N|T g6|HH ge RA',
  hoch: 'HH go ACH',
  'ho-tel': 'HH go|T gE LC',
  'hus-ten': 'HH gu S|T g@ N',
  im: 'gI M',
  in: 'gI N',
  'i-ta-li-en': 'gi|T ga:|LC gI|g@ N',
  je: 'Y ge',
  'ka-len-der': 'K ga|LC gE N|D g6',
  'ka-mel': 'K ga|M ge LC',
  'klos-ter': 'K LC go S|T g6',
  'ko-met': 'K go|M ge T',
  'kon-zert': 'K gO N|TS gE RA T',
  'le-ben-dig': 'LC ge|B gE N|D gI ICH',
  'le-gen-de': 'LC ge|G gE N|D g@',
  'li-li-e': 'LC gi|LC gI|g@',
  'li-ni-e': 'LC gi|N gI|g@',
  'mäd-chen': 'M gE: T|ICH g@ N',
  'mag-net': 'M ga G|N ge T',
  man: 'M ga N',
  mit: 'M gI T',
  'mo-dern': 'M go|D gE RA N',
  mond: 'M go N T',
  'mor-gen-stern': 'M gO RA|G g@ N|SH T gE RA N',
  'mu-se-um': 'M gu|Z ge|gU M',
  nach: 'N ga: ACH',
  'nach-her': 'N ga: ACH|HH ge RA',
  ob: 'gO P',
  'os-tern': 'go S|T g6 N',
  'ös-ter-reich': 'g2 S|T g6|RU gaI ICH',
  'pa-ket': 'P ga|K ge T',
  pferd: 'P F ge RA T',
  'pla-net': 'P LC ga|N ge T',
  'po-et': 'P go|ge T',
  'pro-blem': 'P RU go|B LC ge M',
  'pro-phet': 'P RU go|F ge T',
  quer: 'K V ge RA',
  schwert: 'SH V ge RA T',
  'se-ri-e': 'Z ge|RU gI|g@',
  'spa-ni-en': 'SH P ga:|N gI|g@ N',
  'sys-tem': 'Z gY S|T ge M',
  trost: 'T RU go S T',
  'ü-ber-all': 'gy|B g6|ga LC',
  'u-nend-lich': 'gU|N gE N T|LC gI ICH',
  um: 'gU M',
  'um-her': 'gU M|HH ge RA',
  vom: 'F gO M',
  von: 'F gO N',
  'vor-her': 'F go RA|HH ge RA',
  wächst: 'V gE K S T',
  was: 'V ga S',
  'wer-de': 'V ge RA|D g@',
  wert: 'V ge RA T',
  'wo-her': 'V go|HH ge RA',
  'wo-hin': 'V go|HH gI N',
  'wüs-te': 'V gy S|T g@',
  zart: 'TS ga: RA T',
  'zu-erst': 'TS gu|ge RA S T',
  zum: 'TS gU M',
};

/**
 * Capital letters, in which ß stays one letter. The capital of ß is SS in most systems, and a
 * word that grew longer would no longer be cut where its syllables are.
 */
export const germanCapitals = (word: string) =>
  [...word.normalize('NFC')]
    .map((letter) => (letter === 'ß' || letter === 'ẞ' ? 'ß' : letter.toUpperCase()))
    .join('');

/** A word in the capital letters that the rules read */
export const germanLetters = (word: string) => germanCapitals(word).replace(/[^\p{L}]/gu, '');

/** The sounds of the listed words. Every sound of a syllable stands at its first letter. */
const LISTED = new Map<string, readonly Sound[]>(
  Object.entries(WORDS).map(([spelling, sounds]) => {
    const letters = spelling.split('-').map(germanLetters);
    let at = 0;
    const listed = sounds.split('|').flatMap((phones, index) => {
      const start = at;
      at += letters[index].length;
      return phones.split(' ').map((phone) => ({ phone, at: start }));
    });
    return [letters.join(''), listed];
  }),
);

function listed(word: string): readonly Sound[] | undefined {
  const whole = LISTED.get(word);
  if (whole) return whole;
  const base = LISTED.get(word.slice(0, -1));
  const last = base?.at(-1);
  const end = word.at(-1) ?? '';
  if (!base || !last) return undefined;
  if (end === 'S') return [...base, { phone: 'S', at: last.at }];
  if (last.phone !== 'g@') return undefined;
  if (end === 'R') return [...base.slice(0, -1), { phone: 'g6', at: last.at }];
  return 'NM'.includes(end) ? [...base, { phone: end, at: last.at }] : undefined;
}

/** B, D, G, V and S lose their voice at the end of a word and before a voiceless sound. */
const VOICELESS: Readonly<Record<string, string>> = {
  B: 'P',
  D: 'T',
  G: 'K',
  V: 'F',
  Z: 'S',
  ZH: 'SH',
};
const UNVOICED = new Set('P T K F S SH ICH ACH TS CH HH'.split(' '));

/** The sounds of a word from `germanLetters`, with the letter that each comes from */
export function germanSounds(word: string): Sound[] {
  const known = listed(word);
  if (known) return [...known];
  const sounds = readByRules(RULED, word);
  for (let index = sounds.length - 1; index >= 0; index--) {
    const { phone, at } = sounds[index];
    const next = sounds[index + 1]?.phone;
    if (phone in VOICELESS && (!next || UNVOICED.has(next))) {
      sounds[index] = { phone: VOICELESS[phone], at };
    }
  }
  return sounds;
}

export const GERMAN_DIGITS = [
  'null',
  'eins',
  'zwei',
  'drei',
  'vier',
  'fünf',
  'sechs',
  'sieben',
  'acht',
  'neun',
];

const VOWELS = new Set(
  'ga: ga ge gE gE: g@ g6 gi gI go gO gu gU gy gY g2 g9 gaI gaU gOY'.split(' '),
);
export const isGermanVowel = (phone: string) => VOWELS.has(phone);

const LIQUIDS = new Set(['RU', 'LC']);
const BEFORE_LIQUID = new Set('P B T D K G F V SH'.split(' '));

/**
 * How many consonants before a vowel start its syllable. One does, as German is written:
 * "Fens-ter", "Kar-te". A stop or SCH takes the R or L after it, and SCH and QU start a syllable
 * with what follows them: "be-trach-ten", "ge-spro-chen", "ver-ste-hen", "be-quem".
 */
export function germanOnset(cluster: readonly string[]) {
  const [third, second, first] = [cluster.at(-3), cluster.at(-2), cluster.at(-1)];
  // NG ends a syllable, and so does the R that is said as a vowel.
  if (!first || first === 'NG' || first === 'RA') return 0;
  if (!second) return 1;
  if (LIQUIDS.has(first)) {
    if (!BEFORE_LIQUID.has(second) || (first === 'LC' && 'TD'.includes(second))) return 1;
    if (third === 'SH' && 'PT'.includes(second)) return 3;
    return second === 'F' && third === 'P' ? 3 : 2;
  }
  if (second === 'SH' && ['P', 'T', 'M', 'N', 'V'].includes(first)) return 2;
  // The glide of a borrowed U, as in "Com-pu-ter"
  if (first === 'Y' && ['P', 'K', 'F', 'M', 'HH'].includes(second)) return 2;
  return first === 'V' && (second === 'K' || second === 'TS') ? 2 : 1;
}
