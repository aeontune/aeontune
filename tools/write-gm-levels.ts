import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { measureLevels } from '../client/engines/general-midi/offline.js';

// Run after a change to the voice or the tones of the General MIDI instrument:
// npx tsx tools/write-gm-levels.ts && npx prettier --write client/engines/general-midi/levels.ts
const file = fileURLToPath(new URL('../client/engines/general-midi/levels.ts', import.meta.url));
const levels = measureLevels();
writeFileSync(
  file,
  `/**
 * The gain of each General MIDI program, by its number from 0 to 127. It brings one note at the
 * typical pitch of the program, at full velocity, to a peak of -12 dBFS. The numbers are measured
 * on offline renders and written by tools/write-gm-levels.ts. Do not edit them by hand.
 */
export const GM_LEVELS: readonly number[] = [
  ${levels.join(', ')},
];
`,
);
console.log(`${levels.length} levels from ${Math.min(...levels)} to ${Math.max(...levels)}`);
