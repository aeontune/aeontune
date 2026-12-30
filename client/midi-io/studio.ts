import { MidiHub } from './hub.js';
import type { MidiAccessLike, MidiEnvironment } from './hub.js';
import { VoicePump } from './voice.js';
import type { VoiceHost } from './voice.js';

/** Web MIDI of this browser, or an environment without it, as in Safari and in Node */
function browser(): MidiEnvironment {
  const device = typeof navigator === 'undefined' ? undefined : navigator;
  let storage: Storage | undefined;
  try {
    storage = typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    // A browser can refuse storage. The ports then last for the visit.
  }
  if (typeof device?.requestMIDIAccess !== 'function') return { storage };
  return {
    storage,
    // No system exclusive messages: notes and controllers need no more than plain access.
    requestAccess: () => device.requestMIDIAccess({ sysex: false }) as Promise<MidiAccessLike>,
    permission: async () =>
      (await device.permissions?.query({ name: 'midi' as PermissionName }))?.state,
  };
}

let hub: MidiHub | undefined;

/** The one connection of the studio to MIDI devices. Making it asks the browser for nothing. */
export function midiHub() {
  if (hub) return hub;
  const made = new MidiHub(browser());
  hub = made;
  // The transport ends its own notes when the page goes away. These are the keys held on an input.
  if (typeof window !== 'undefined') window.addEventListener('pagehide', () => made.releaseAll());
  return made;
}

const pump = new VoicePump();

/** What the voice of a MIDI track gets from the browser */
export const voiceHost: VoiceHost = {
  output: (slot) => midiHub().output(slot),
  now: () => performance.now(),
  hidden: () => typeof document !== 'undefined' && document.hidden,
  watch: (voice) => pump.watch(voice),
  unwatch: (voice) => pump.unwatch(voice),
};
