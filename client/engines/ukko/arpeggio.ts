import type { Arpeggio } from '../../../shared/articulation.js';
import type { EngineValues } from '../engine.js';
import { ARP_DIVISIONS } from './params.js';

const ARP_DIRECTIONS = ['up', 'down', 'up-down', 'random'] as const;
/** Every random arpeggio of Ukko draws the same order, so a song sounds the same each time. */
const ARP_SEED = 5;

/** The arpeggiator as the host plays it, or nothing while it is off */
export function ukkoArpeggio(values: EngineValues): Arpeggio | undefined {
  const direction = ARP_DIRECTIONS[Math.round(values.arpMode ?? 0) - 1];
  if (!direction) return undefined;
  return {
    direction,
    division: ARP_DIVISIONS[Math.round(values.arpRate)] ?? 16,
    octaves: Math.min(4, Math.max(1, Math.round(values.arpOctaves))),
    gate: Math.min(100, Math.max(5, Math.round(values.arpGate))),
    ...(direction === 'random' && { seed: ARP_SEED }),
  };
}
