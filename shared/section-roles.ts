import type { ProjectSection } from './project.js';

export type SectionRole = ProjectSection['role'];

/** The names of the roles as the studio shows them */
export const SECTION_ROLE_NAMES: Readonly<Record<SectionRole, string>> = {
  intro: 'Intro',
  verse: 'Verse',
  'pre-chorus': 'Pre-chorus',
  chorus: 'Chorus',
  bridge: 'Bridge',
  a: 'A',
  b: 'B',
  c: 'C',
  breakdown: 'Breakdown',
  build: 'Build',
  drop: 'Drop',
  outro: 'Outro',
};

/** Words in the name of a section that tell its role, in English and Finnish. The first one wins. */
const HINTS: readonly (readonly [RegExp, SectionRole])[] = [
  [/pre-?\s?chorus|esikerto/, 'pre-chorus'],
  [/chorus|refrain|hook|kerto/, 'chorus'],
  [/verse|säkeistö/, 'verse'],
  [/bridge|middle (8|eight)|silta|väliosa/, 'bridge'],
  [/intro|alkusoitto/, 'intro'],
  [/outro|ending|loppusoitto/, 'outro'],
  [/break/, 'breakdown'],
  [/build/, 'build'],
  [/drop/, 'drop'],
  [/^a(\s|\d|$)/, 'a'],
  [/^b(\s|\d|$)/, 'b'],
  [/^c(\s|\d|$)/, 'c'],
];

/** The role that the name of a section tells, such as a verse for "Verse 2" */
export function roleOfName(name: string): SectionRole | undefined {
  const text = name.trim().toLowerCase();
  return HINTS.find(([hint]) => hint.test(text))?.[1];
}
