import type { Arpeggio } from '../../../shared/articulation.js';
import type { EngineValues, InstrumentEngine } from '../engine.js';
import { loadLouhi, LouhiVoice } from './node.js';
import { ARP_DIVISIONS, LOUHI_AUTOMATED, LOUHI_PARAMS } from './params.js';
import { LOUHI_PROGRAMS } from './programs.js';

const ARP_DIRECTIONS = ['up', 'down', 'up-down', 'random'] as const;
/** Every random arpeggio draws the same order, so a song sounds the same each time. */
const ARP_SEED = 7;

/** The arpeggiator as the host plays it, or nothing while it is off */
export function louhiArpeggio(values: EngineValues): Arpeggio | undefined {
  const direction = ARP_DIRECTIONS[Math.round(values.arpMode) - 1];
  if (!direction) return undefined;
  return {
    direction,
    division: ARP_DIVISIONS[Math.round(values.arpRate)] ?? 16,
    octaves: Math.min(4, Math.max(1, Math.round(values.arpOctaves))),
    gate: Math.min(100, Math.max(5, Math.round(values.arpGate))),
    ...(direction === 'random' && { seed: ARP_SEED }),
  };
}

/** Mono plays one note at a time and slides between notes that overlap. */
export const louhiMonophonic = (values: EngineValues) => Math.round(values.mode) === 1;

/**
 * Louhi, an organ for basses, chords and techno: drawbars, a percussion of its own and a speaker
 * that turns. In the Kalevala, Louhi is the mistress of the North, who can hide the sun and the
 * moon.
 */
const louhi: InstrumentEngine = {
  id: 'louhi',
  label: 'Louhi',
  order: 27,
  params: LOUHI_PARAMS,
  programs: LOUHI_PROGRAMS,
  load: loadLouhi,
  create: (context, values) => LouhiVoice.create(context, values),
  arpeggio: louhiArpeggio,
  monophonic: louhiMonophonic,
  automated: LOUHI_AUTOMATED,
  webAssembly: true,
};

export default louhi;
