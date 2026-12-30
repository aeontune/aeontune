/**
 * English spelling to sounds, by rule. The rules have the form of the letter-to-sound rules of
 * the Naval Research Laboratory (Elovitz and others, 1976): a rule turns the letters in brackets
 * into sounds where the letters before and after them fit. The first rule that fits wins. The
 * set here is short and written for this instrument, and a list of common words covers what
 * rules of this kind get wrong. Stress is not marked: the machine says every vowel in full.
 *
 * Signs of a rule: `#` one or more vowels, `:` any number of consonants, `^` one consonant,
 * `.` a voiced consonant, `+` E, I or Y, `%` an ending (ER, E, ES, ED, ING, ELY), `&` a sibilant,
 * `@` a consonant that keeps a long U from starting with Y, and a space for the edge of a word.
 */

/** A sound and the letter of the word that made it */
export interface Sound {
  readonly phone: string;
  readonly at: number;
}

const RULES = `
 [A] =AX
 [ARE] =AA R
 [AR]O=AX R
[AR]#=EH R
^[AS]#=EY S
[A]WA=AX
[AW]=AO
 :[ANY]=EH N IY
[A]^+#=EY
#:[ALLY]=AX L IY
 [AL]#=AX L
[AGAIN]=AX G EH N
#:[AG]E=IH JH
[A]^+:#=AE
 :[A]^+ =EY
[A]^%=EY
 [ARR]=AX R
[ARR]=AE R
 :[AR] =AA R
[AR] =ER
[AR]=AA R
[AIR]=EH R
[AI]=EY
[AY]=EY
[AU]=AO
#:[AL] =AX L
#:[ALS] =AX L Z
[ALK]=AO K
[AL]^=AO L
 :[ABLE]=EY B AX L
[ABLE]=AX B AX L
[ANG]+=EY N JH
[A]=AE
 [BE]^#=B IH
[BEING]=B IY IH NG
 [BOTH] =B OW TH
 [BUS]#=B IH Z
[BUIL]=B IH L
B[B]=
[B]=B
 [CH]^=K
^E[CH]=K
[CH]=CH
 S[CI]#=S AY
[CI]A=SH
[CI]O=SH
[CI]EN=SH
[C]+=S
[CK]=K
[COM]%=K AH M
C[C]=
[C]=K
#:[DED] =D IH D
.E[D] =D
#:^E[D] =T
 [DE]^#=D IH
 [DO] =D UW
 [DOES]=D AH Z
 [DOING]=D UW IH NG
 [DOW]=D AW
[DU]A=JH UW
D[D]=
[D]=D
#:[E] =
':^[E] =
 :[E] =IY
#[ED] =D
#:[E]D =
[EV]ER=EH V
[E]^%=IY
[ERI]#=IY R IY
[ERI]=EH R IH
#:[ER]#=ER
[ER]#=EH R
[ER]=ER
 [EVEN]=IY V EH N
#:[E]W=
@[EW]=UW
[EW]=Y UW
[E]O=IY
#:&[ES] =IH Z
#:[E]S =
#:[ELY] =L IY
#:[EMENT]=M EH N T
[EFUL]=F UH L
[EE]=IY
[EARN]=ER N
 [EAR]^=ER
[EAD]=EH D
#:[EA] =IY AX
[EA]SU=EH
[EA]=IY
[EIGH]=EY
[EI]=IY
 [EYE]=AY
[EY]=IY
[EU]=Y UW
[E]=EH
[FUL]=F UH L
F[F]=
[F]=F
[GIV]=G IH V
 [G]I^=G
[GE]T=G EH
SU[GGES]=G JH EH S
[GG]=G
 B#[G]=G
[G]+=JH
[GREAT]=G R EY T
#[GH]=
[G]=G
 [HAV]=HH AE V
 [HERE]=HH IY R
 [HOUR]=AW ER
[HOW]=HH AW
[H]#=HH
[H]=
 [IN]=IH N
 [I] =AY
[IN]D=AY N
[IER]=IY ER
#:R[IED] =IY D
[IED] =AY D
[IEN]=IY EH N
[IE]T=AY EH
 :[I]%=AY
[I]%=IY
[IE]=IY
[I]^+:#=IH
[IR]#=AY R
[IZ]%=AY Z
[IS]%=AY Z
[I]D%=AY
+^[I]^+=IH
[I]T%=AY
#:^[I]^+=IH
[I]^+=AY
[IR]=ER
[IGH]=AY
[ILD]=AY L D
[IGN] =AY N
[IGN]^=AY N
[IGN]%=AY N
[IQUE]=IY K
#:^[I] =IY
[I]=IH
[J]=JH
 [K]N=
K[K]=
[K]=K
[LO]C#=L OW
L[L]=
#:^[L]%=AX L
[LEAD]=L IY D
[L]=L
[MOV]=M UW V
M[M]=
[M]=M
E[NG]+=N JH
[NG]ING=NG
[NG]R=NG G
[NG]#=NG G
[NGL]%=NG G AX L
[NG]=NG
[NK]=NG K
 [NOW] =N AW
N[N]=
[N]=N
[OF] =AX V
[OROUGH]=ER OW
#:[OR] =ER
#:[ORS] =ER Z
[OR]=AO R
 [ONE]=W AH N
[OW]=OW
 [OVER]=OW V ER
[OV]=AH V
[O]^%=OW
[O]^EN=OW
[O]^I#=OW
[OL]D=OW L
[OUGHT]=AO T
[OUGH]=AH F
 [OU]=AW
H[OU]S#=AW
[OUS]=AX S
[OUR]=AO R
[OULD]=UH D
^[OU]^L=AH
[OUP]=UW P
[OU]=AW
[OY]=OY
[OING]=OW IH NG
[OI]=OY
[OOR]=AO R
[OOK]=UH K
[OOD]=UH D
[OO]=UW
[O]E=OW
[O] =OW
[OA]=OW
 [ONLY]=OW N L IY
 [ONCE]=W AH N S
C[O]N=AA
[O]NG=AO
 :^[O]N=AH
I[ON]=AX N
#:[ON] =AX N
#^[ON]=AX N
[O]ST =OW
[OF]^=AO F
[OTHER]=AH DH ER
[OSS] =AO S
#:^[OM]=AH M
[O]=AA
[PH]=F
[PEOP]=P IY P
[POW]=P AW
[PUT] =P UH T
P[P]=
[P]=P
[QUAR]=K W AO R
[QU]=K W
[Q]=K
 [RE]^#=R IY
R[R]=
[R]=R
[SH]=SH
#[SION]=ZH AX N
[SOME]=S AH M
#[SUR]#=ZH ER
[SUR]#=SH ER
#[SU]#=ZH UW
#[SSU]#=SH UW
#[SED] =Z D
#[S]#=Z
[SAID]=S EH D
^[SION]=SH AX N
[S]S=
.[S] =Z
#:.E[S] =Z
#:^##[S] =Z
#:^#[S] =S
U[S] =S
 :#[S] =Z
 [SCH]=S K
[S]C+=
#[SM]=Z M
[S]=S
 [THE] =DH AX
[TO] =T UW
[THAT] =DH AE T
 [THIS] =DH IH S
 [THEY]=DH EY
 [THERE]=DH EH R
[THER]=DH ER
[THEIR]=DH EH R
 [THAN] =DH AE N
 [THEM] =DH EH M
[THESE] =DH IY Z
 [THEN]=DH EH N
[THROUGH]=TH R UW
[THOSE]=DH OW Z
[THOUGH] =DH OW
 [THUS]=DH AH S
[TH]=TH
#:[TED] =T IH D
S[TI]#N=CH
[TI]O=SH
[TI]A=SH
[TIEN]=SH AX N
[TUR]#=CH ER
[TU]A=CH UW
 [TWO]=T UW
T[T]=
[T]=T
 [UN]I=Y UW N
 [UN]=AH N
 [UPON]=AX P AO N
@[UR]#=UH R
[UR]#=Y UH R
[UR]=ER
[U]^ =AH
[U]^^=AH
[UY]=AY
 G[U]#=
G[U]%=
G[U]#=W
#N[U]=Y UW
@[U]=UW
[U]=Y UW
[VIEW]=V Y UW
[V]=V
 [WERE]=W ER
[WA]S=W AA
[WA]T=W AA
[WHERE]=W EH R
[WHAT]=W AA T
[WHOL]=HH OW L
[WHO]=HH UW
[WH]=W
[WAR]=W AO R
[WOR]^=W ER
[WR]=R
[W]=W
 [X]=Z
[X]=K S
[YOUNG]=Y AH NG
 [YOU]=Y UW
 [YES]=Y EH S
 [Y]=Y
#:^[Y] =IY
#:^[Y]I=IY
 :[Y] =AY
 :[Y]#=AY
 :[Y]^+:#=IH
 :[Y]^#=AY
[Y]=IH
Z[Z]=
[Z]=Z
`;

interface Rule {
  readonly left: string;
  readonly letters: string;
  readonly right: string;
  readonly phones: readonly string[];
}

const BY_LETTER = new Map<string, Rule[]>();
for (const line of RULES.split('\n')) {
  const rule = /^(.*)\[(.+)\](.*)=(.*)$/.exec(line);
  if (!rule) continue;
  const [, left, letters, right, phones] = rule;
  const list = BY_LETTER.get(letters[0]) ?? [];
  list.push({ left, letters, right, phones: phones.split(' ').filter(Boolean) });
  BY_LETTER.set(letters[0], list);
}

const isVowel = (letter: string | undefined) => !!letter && 'AEIOUY'.includes(letter);
const isLetter = (letter: string | undefined) => !!letter && letter >= 'A' && letter <= 'Z';
const isConsonant = (letter: string | undefined) => isLetter(letter) && !isVowel(letter);
const ENDINGS = ['ER', 'ES', 'ED', 'ING', 'ELY', 'E'];
const SIBILANTS = ['CH', 'SH', 'S', 'C', 'G', 'Z', 'X', 'J'];
const PLAIN_U = ['TH', 'CH', 'SH', 'T', 'S', 'R', 'D', 'L', 'Z', 'N', 'J'];

/** Whether the signs from `sign` on fit the text from `at`, reading away from the brackets */
function fits(text: string, at: number, signs: string, sign: number, step: 1 | -1): boolean {
  if (sign < 0 || sign >= signs.length) return true;
  const next = (to: number) => fits(text, to, signs, sign + step, step);
  const letter = text[at];
  const kind = signs[sign];
  /** One of the letter groups, which read forwards whichever way the rule is read */
  const group = (groups: readonly string[]) =>
    groups.some((letters) => {
      const from = step === 1 ? at : at - letters.length + 1;
      return text.startsWith(letters, from) && from >= 0 && next(at + step * letters.length);
    });
  switch (kind) {
    case ' ':
      return !isLetter(letter) && next(at + step);
    case '#': {
      if (!isVowel(letter)) return false;
      let end = at;
      while (isVowel(text[end + step])) end += step;
      for (let to = end; to !== at - step; to -= step) if (next(to + step)) return true;
      return false;
    }
    case ':': {
      let end = at;
      while (isConsonant(text[end])) end += step;
      for (let to = end; to !== at - step; to -= step) if (next(to)) return true;
      return false;
    }
    case '^':
      return isConsonant(letter) && next(at + step);
    case '.':
      return !!letter && 'BDVGJLMNRWZ'.includes(letter) && next(at + step);
    case '+':
      return !!letter && 'EIY'.includes(letter) && next(at + step);
    case '%':
      return group(ENDINGS);
    case '&':
      return group(SIBILANTS);
    case '@':
      return group(PLAIN_U);
    default:
      return letter === kind && next(at + step);
  }
}

/** The sounds of a word in capital letters, with the letter that each sound comes from */
export function englishSounds(word: string): Sound[] {
  const text = ` ${word} `;
  const sounds: Sound[] = [];
  let at = 1;
  while (at <= word.length) {
    const rule = BY_LETTER.get(text[at])?.find(
      ({ left, letters, right }) =>
        text.startsWith(letters, at) &&
        fits(text, at - 1, left, left.length - 1, -1) &&
        fits(text, at + letters.length, right, 0, 1),
    );
    const phones = rule?.phones ?? [];
    const span = (rule?.letters.length ?? 1) - 1;
    // The first sound of a rule comes from its first letter and the last from its last.
    phones.forEach((phone, index) => {
      const offset = phones.length > 1 ? Math.round((index * span) / (phones.length - 1)) : 0;
      sounds.push({ phone, at: at - 1 + offset });
    });
    at += span + 1;
  }
  return sounds;
}

/**
 * Words that the rules get wrong, with their syllables: the spelling and the sounds are split in
 * the same places.
 */
const WORDS: Readonly<Record<string, string>> = {
  'ae-on': 'IY|AA N',
  'ae-on-tune': 'IY|AA N|T UW N',
  'a-gain': 'AX|G EH N',
  'a-live': 'AX|L AY V',
  'a-lone': 'AX|L OW N',
  'a-way': 'AX|W EY',
  'ba-by': 'B EY|B IY',
  'bo-dy': 'B AA|D IY',
  come: 'K AH M',
  'com-pu-ter': 'K AX M|P Y UW|T ER',
  'con-trol': 'K AX N|T R OW L',
  dance: 'D AE N S',
  'di-gi-tal': 'D IH|JH IH|T AX L',
  done: 'D AH N',
  'e-lec-tric': 'IH|L EH K|T R IH K',
  'e-lec-tro-nic': 'IH|L EH K|T R AA|N IH K',
  'an-swer': 'AE N|S ER',
  'beau-ti-ful': 'B Y UW|T IH|F AX L',
  'e-ner-gy': 'EH|N ER|JH IY',
  'lis-ten': 'L IH|S AX N',
  'o-cean': 'OW|SH AX N',
  'to-mor-row': 'T AX|M AA|R OW',
  'eve-ry': 'EH V|R IY',
  'eve-ry-bo-dy': 'EH V|R IY|B AA|D IY',
  feel: 'F IY L',
  'for-e-ver': 'F AO R|EH|V ER',
  four: 'F AO R',
  'fu-ture': 'F Y UW|CH ER',
  give: 'G IH V',
  have: 'HH AE V',
  heart: 'HH AA R T',
  'hel-lo': 'HH AX|L OW',
  'hu-man': 'HH Y UW|M AX N',
  live: 'L IH V',
  love: 'L AH V',
  'ma-chine': 'M AX|SH IY N',
  'ma-chines': 'M AX|SH IY N Z',
  'mu-sic': 'M Y UW|Z IH K',
  'ne-ver': 'N EH|V ER',
  none: 'N AH N',
  'o-ver': 'OW|V ER',
  'peo-ple': 'P IY|P AX L',
  'ra-di-o': 'R EY|D IY|OW',
  'rhy-thm': 'R IH|DH AX M',
  'ro-bot': 'R OW|B AA T',
  'ro-bots': 'R OW|B AA T S',
  'se-ven': 'S EH|V AX N',
  some: 'S AH M',
  sound: 'S AW N D',
  'syn-the-si-zer': 'S IH N|TH AX|S AY|Z ER',
  'sys-tem': 'S IH S|T AX M',
  'tech-no': 'T EH K|N OW',
  'to-ge-ther': 'T UW|G EH|DH ER',
  'to-night': 'T UW|N AY T',
  voice: 'V OY S',
  'vo-co-der': 'V OW|K OW|D ER',
  'wa-ter': 'W AO|T ER',
  'wel-come': 'W EH L|K AX M',
  'wo-man': 'W UH|M AX N',
  world: 'W ER L D',
  your: 'Y AO R',
  'ze-ro': 'Z IY|R OW',
};

export interface Syllable {
  /** The letters of the syllable as they are written */
  readonly letters: string;
  readonly phones: readonly string[];
}

const LISTED = new Map<string, readonly Syllable[]>(
  Object.entries(WORDS).map(([spelling, sounds]) => {
    const letters = spelling.toUpperCase().split('-');
    const phones = sounds.split('|');
    return [
      letters.join(''),
      letters.map((part, index) => ({ letters: part, phones: phones[index].split(' ') })),
    ];
  }),
);

/** The syllables of a listed word in capital letters */
export const listedWord = (word: string) => LISTED.get(word);

export const ENGLISH_DIGITS = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
];

const VOWELS = new Set('IY IH EH AE AA AO UH UW AH AX ER EY AY OY AW OW'.split(' '));
export const isEnglishVowel = (phone: string) => VOWELS.has(phone);

const GLIDES = new Set(['R', 'L', 'W', 'Y']);
const BEFORE_GLIDE = new Set('P B T D K G F V TH SH S HH M N'.split(' '));
const AFTER_S = new Set('P T K M N F L W'.split(' '));

/** How many consonants before a vowel start its syllable: the longest run that can start a word */
export function englishOnset(cluster: readonly string[]) {
  const [third, second, first] = [cluster.at(-3), cluster.at(-2), cluster.at(-1)];
  if (!first) return 0;
  if (first === 'NG') return 0;
  const pair =
    !!second &&
    ((GLIDES.has(first) && BEFORE_GLIDE.has(second) && !(first === 'L' && 'TD'.includes(second))) ||
      (second === 'S' && AFTER_S.has(first)));
  if (!pair) return 1;
  return third === 'S' && 'PTK'.includes(second!) && GLIDES.has(first) ? 3 : 2;
}
