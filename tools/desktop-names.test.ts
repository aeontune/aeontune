import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { KIT_NAMES } from '../client/drum-sounds.js';
import { engines } from '../client/engines/registry.js';
import { presets } from '../client/instruments.js';

it('names the instruments of the Rust version as in the web version', () => {
  const source = readFileSync('desktop/studio/src/songs.rs', 'utf8');
  const [, table] = /const INSTRUMENTS[^=]*= \[([\s\S]*?)\n\];/.exec(source)!;
  const names = Object.fromEntries(
    [...table.matchAll(/\("([^"]+)", "([^"]+)"\)/g)].map(([, id, name]) => [id, name]),
  );
  expect(names).toEqual({
    ...KIT_NAMES,
    ...Object.fromEntries(engines.map(({ id, label }) => [id, label])),
    acid: presets.acid.label,
  });
  expect(source).toContain(`"${presets.pluck.label}"`);
});
