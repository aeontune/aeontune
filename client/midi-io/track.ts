import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { isMidiTrack, midiChannel } from '../../shared/midi-instrument.js';
import type { ProjectTrack } from '../../shared/project.js';
import midi from '../engines/midi/engine.js';
import type { EngineValues } from '../engines/engine.js';
import type { Channel } from '../preview.js';
import { midiHub } from './studio.js';

const values = new WeakMap<ProjectTrack, EngineValues>();

/**
 * The channel of a MIDI track as playback hears it: the MIDI engine with the channel of the track
 * and the slot that finds its ports, and no drum machine. Other tracks get nothing. Unlike the
 * other engines, MIDI also plays drum tracks, which keep their drum notes on the chosen channel.
 */
export function midiSound(track: ProjectTrack): Pick<Channel, 'engine' | 'kit'> | undefined {
  if (!isMidiTrack(track)) return undefined;
  let known = values.get(track);
  if (!known) {
    known = { channel: midiChannel(track), slot: midiHub().slot(track.id) };
    values.set(track, known);
  }
  return { engine: { engine: midi, values: known }, kit: undefined };
}

/**
 * Tell the MIDI hub which tracks of the open project are MIDI, so that their inputs play through
 * and their ports are found. A project with a MIDI track connects without a question where the
 * user has allowed MIDI for the site before. The browser asks only after a click in a module.
 */
export function useMidiTracks(projectId: string, tracks: readonly ProjectTrack[]) {
  const hub = midiHub();
  const routes = useMemo(
    () =>
      tracks
        .filter(isMidiTrack)
        .map((track) => ({ trackId: track.id, channel: midiChannel(track) })),
    [tracks],
  );
  useEffect(() => {
    hub.open(projectId, routes);
    if (routes.length) void hub.resume();
  }, [hub, projectId, routes]);
  useEffect(() => () => hub.close(), [hub]);
}

/** The state of the MIDI hub. The component draws again when it changes. */
export function useMidi() {
  const hub = midiHub();
  return useSyncExternalStore(hub.subscribe, hub.snapshot);
}
