import type { Arpeggio } from '../../../shared/articulation.js';
import type { EngineValues, InstrumentEngine } from '../engine.js';
import { loadOtava, OtavaVoice } from './node.js';
import { ARP_DIVISIONS, OTAVA_PARAMS } from './params.js';
import { OTAVA_PROGRAMS } from './programs.js';

const ARP_DIRECTIONS = ['up', 'down', 'up-down', 'random'] as const;
/** Every random arpeggio of Otava draws the same order, so a song sounds the same each time. */
const ARP_SEED = 7;

/** The arpeggiator as the host plays it, or nothing while it is off */
export function otavaArpeggio(values: EngineValues): Arpeggio | undefined {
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

/** Mono and Legato play one note at a time and glide between notes that overlap. */
export const otavaMonophonic = (values: EngineValues) => Math.round(values.voiceMode) > 0;

/**
 * Otava, a virtual-analog polysynth around a seven-saw oscillator. The name is Finnish for the
 * Plough, whose seven stars stand for the seven saws.
 */
const otava: InstrumentEngine = {
  id: 'otava',
  label: 'Otava',
  order: 10,
  params: OTAVA_PARAMS,
  programs: OTAVA_PROGRAMS,
  webAssembly: true,
  load: loadOtava,
  create: (context, values, bpm) => OtavaVoice.create(context, values, bpm),
  arpeggio: otavaArpeggio,
  monophonic: otavaMonophonic,
};

export default otava;
