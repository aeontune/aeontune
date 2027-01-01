import type { Arpeggio } from '../../../shared/articulation.js';
import type { EngineValues, InstrumentEngine } from '../engine.js';
import { KullervoVoice, loadKullervo } from './node.js';
import { ARP_DIVISIONS, KULLERVO_PARAMS } from './params.js';
import { KULLERVO_PROGRAMS } from './programs.js';

const ARP_DIRECTIONS = ['up', 'down', 'up-down', 'random'] as const;
/** Every random arpeggio of Kullervo draws the same order, so a song sounds the same each time. */
const ARP_SEED = 11;

/** The arpeggiator as the host plays it, or nothing while it is off */
export function kullervoArpeggio(values: EngineValues): Arpeggio | undefined {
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
export const kullervoMonophonic = (values: EngineValues) => Math.round(values.voiceMode) > 0;

/**
 * Kullervo, an analog-style polysynth for massive pads, brass swells and ladder basses. The
 * name is the tragic hero of the Kalevala, whose story is as dark and as large as the sound.
 */
const kullervo: InstrumentEngine = {
  id: 'kullervo',
  label: 'Kullervo',
  order: 30,
  params: KULLERVO_PARAMS,
  programs: KULLERVO_PROGRAMS,
  webAssembly: true,
  load: loadKullervo,
  create: (context, values, bpm) => KullervoVoice.create(context, values, bpm),
  arpeggio: kullervoArpeggio,
  monophonic: kullervoMonophonic,
};

export default kullervo;
