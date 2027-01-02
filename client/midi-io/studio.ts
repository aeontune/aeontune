import type { TransportSync } from '../preview.js';
import type { PausableClock } from './clock.js';
import { MidiHub } from './hub.js';
import type { MidiAccessLike, MidiEnvironment } from './hub.js';
import { ClockFollower, ClockIn } from './sync-in.js';
import { ClockOut } from './sync-out.js';
import type { SyncHost } from './sync-out.js';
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
    // No system exclusive messages: notes, controllers and the clock need no more than plain access.
    requestAccess: () => device.requestMIDIAccess({ sysex: false }) as Promise<MidiAccessLike>,
    permission: async () =>
      (await device.permissions?.query({ name: 'midi' as PermissionName }))?.state,
  };
}

let hub: MidiHub | undefined;
const clock = new ClockIn();

/** The one connection of the studio to MIDI devices. Making it asks the browser for nothing. */
export function midiHub() {
  if (hub) return hub;
  const made = new MidiHub(browser());
  hub = made;
  made.onClock = (data, at) => clock.receive(data, at ?? performance.now());
  // Another input is another device, with a tempo and a place of its own.
  let source = made.snapshot().sync.source;
  made.subscribe(() => {
    const next = made.snapshot().sync.source;
    if (next?.id !== source?.id || next?.name !== source?.name) clock.reset();
    source = next;
  });
  // The transport ends its own notes when the page goes away. These are the keys held on an input.
  if (typeof window !== 'undefined') window.addEventListener('pagehide', () => made.releaseAll());
  return made;
}

/** The clock of the device that the studio follows, where it follows one */
export const midiClock = () => clock;

const pump = new VoicePump();

/** What the voice of a MIDI track gets from the browser */
export const voiceHost: VoiceHost = {
  output: (slot) => midiHub().output(slot),
  delay: (out, channel) => midiHub().outputDelay(out, channel),
  now: () => performance.now(),
  hidden: () => typeof document !== 'undefined' && document.hidden,
  watch: (voice) => pump.watch(voice),
  unwatch: (voice) => pump.unwatch(voice),
};

const syncHost: SyncHost = {
  outputs: () => midiHub().syncOutputs(),
  delay: (out) => midiHub().outputDelay(out),
  now: voiceHost.now,
  hidden: voiceHost.hidden,
  watch: voiceHost.watch,
  unwatch: voiceHost.unwatch,
  sent: { until: 0 },
};

/**
 * What keeps a transport and MIDI gear in time: the clock of the transport goes to the chosen
 * outputs, and where an input gives the clock, the transport follows it. `begin` is the place of
 * the device that started this playback, in clocks from the beginning of its song.
 */
export function transportSync(context: PausableClock, begin?: number): TransportSync {
  const out = new ClockOut(context, syncHost);
  const follower = new ClockFollower(
    context,
    clock,
    {
      now: voiceHost.now,
      following: () => !!midiHub().snapshot().sync.source,
      delay: () => midiHub().sourceDelay,
    },
    begin,
  );
  return {
    located(timeline, why) {
      follower.located(timeline, why);
      out.located(timeline, why);
    },
    pump: (transport) => follower.pump(transport),
    stopped: () => out.stopped(),
    lead: () => midiHub().earliest / 1000,
  };
}
