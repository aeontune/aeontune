import type { Sound } from './english.js';

/**
 * Spelling to sounds by rule, for the languages whose rules are written as regular expressions.
 * A rule turns the letters between `<` and `>` into sounds where the letters before and after
 * them fit, and the first rule that fits wins:
 *
 *     left<letters>right=sounds
 *
 * What stands before and after the letters is a regular expression, in which a space is the edge
 * of the word. A language gives signs a meaning of their own, such as `v` for a vowel.
 */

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
export type Rules = ReadonlyMap<string, readonly Rule[]>;

const escaped = (sign: string) => sign.replace(/[\\^$.*+?()[\]{}|~!-]/g, '\\$&');

/** Reads the rules of a language. `signs` are single characters and what each stands for. */
export function parseRules(text: string, signs: Readonly<Record<string, string>>): Rules {
  const sign = new RegExp(`[${Object.keys(signs).map(escaped).join('')}]`, 'g');
  const pattern = (context: string) => context.replace(sign, (found) => signs[found]);
  const byLetter = new Map<string, Rule[]>();
  for (const line of text.split('\n')) {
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
      byLetter.set(letter, [...(byLetter.get(letter) ?? []), rule]);
    }
  }
  return byLetter;
}

/**
 * The sounds of a word in capital letters, with the letter that each comes from. The first sound
 * of a rule comes from its first letter and the last from its last, unless `offset` names another
 * letter for a sound: it gets the sound, its place among the sounds of the rule and the number
 * of letters that the rule read.
 */
export function readByRules(
  rules: Rules,
  word: string,
  offset?: (phone: string, index: number, letters: number) => number | undefined,
): Sound[] {
  const text = ` ${word} `;
  const sounds: Sound[] = [];
  let at = 1;
  while (at <= word.length) {
    const before = text.slice(0, at);
    let length = 1;
    for (const { left, here, phones } of rules.get(text[at]) ?? []) {
      here.lastIndex = at;
      const letters = here.exec(text)?.[1];
      if (!letters || (left && !left.test(before))) continue;
      length = letters.length;
      phones.forEach((phone, index) => {
        const share = phones.length > 1 ? index / (phones.length - 1) : 0;
        const own = offset?.(phone, index, length) ?? Math.round(share * (length - 1));
        sounds.push({ phone, at: at - 1 + own });
      });
      break;
    }
    at += length;
  }
  return sounds;
}
