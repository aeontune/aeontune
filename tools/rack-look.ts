import { drumNames, KIT_NAMES, KITS } from '../client/drum-sounds.js';
import { engines } from '../client/engines/registry.js';
import { presets } from '../client/instruments.js';
import { badgeOf, GLYPHS } from '../client/rack/badge.js';
import { isDark, skinOf, SKINS } from '../client/rack/skins.js';
import type { Skin } from '../client/rack/skins.js';

/*
 * The names, badges and skins of the instruments as Rust, for the rack of the native app. They are
 * written once, in the web version.
 */

const text = (value: string) => JSON.stringify(value);
const snake = (key: string) => key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

/** A row of a badge as a byte, whose highest bit is the pixel on the left */
const row = (pixels: string) =>
  [...pixels].reduce((bits, pixel) => bits * 2 + (pixel === '#' ? 1 : 0), 0);

/** Every sound in the order of the menus */
const sounds = () => [
  ...KITS.map((id) => ({ id: id as string, name: KIT_NAMES[id], plays: 'Drums' })),
  ...engines.map(({ id, label }) => ({ id, name: label, plays: 'Notes' })),
  ...Object.entries(presets).map(([id, { label }]) => ({ id, name: label, plays: 'Notes' })),
  { id: 'audio', name: 'Audio', plays: 'Audio' },
];

const color = (value: string) => value.replace('#', '0x');

export function rackLook() {
  const names = Object.keys(SKINS) as (keyof typeof SKINS)[];
  const skin = (name: keyof typeof SKINS) => {
    const colors: Skin = SKINS[name];
    const fields = Object.entries(colors).map(
      ([key, value]: [string, string]) => `${snake(key)}: ${color(value)}`,
    );
    return `    Skin { name: ${text(name)}, dark: ${isDark(colors)}, ${fields.join(', ')} },`;
  };
  const look = ({ id, name, plays }: ReturnType<typeof sounds>[number]) => {
    const worn = skinOf(id);
    const badge = GLYPHS[badgeOf(id)].map(row).join(', ');
    return (
      `    Look { id: ${text(id)}, name: ${text(name)}, plays: Plays::${plays}, ` +
      `badge: [${badge}], skin: ${worn ? `Some(&SKINS[${names.indexOf(worn)}])` : 'None'} },`
    );
  };
  return [
    '//! Written by `npm run build:rack` from the TypeScript of the studio. Do not edit.',
    '',
    'use super::{Look, Plays, Skin};',
    '',
    `pub static SKINS: [Skin; ${names.length}] = [`,
    ...names.map(skin),
    '];',
    '',
    '/// Every sound in the order of the menus',
    'pub static LOOKS: &[Look] = &[',
    ...sounds().map(look),
    '];',
    '',
    '/// Names of pitches that a drum machine has no sound of its own for',
    'pub static DRUM_NAMES: &[(u8, &str)] = &[',
    ...[...drumNames].map(([pitch, name]) => `    (${pitch}, ${text(name)}),`),
    '];',
    '',
  ].join('\n');
}
