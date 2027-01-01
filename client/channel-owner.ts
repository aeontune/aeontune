import { filterLanes, ownLanes } from '../shared/project.js';
import type {
  AutomationPoint,
  LaneName,
  ProjectGroup,
  ProjectTrack,
  TrackAutomation,
} from '../shared/project.js';

/** What a channel belongs to. The controls of the mixer and the lanes work for both. */
export type ChannelOwner = ProjectTrack | ProjectGroup;

/** A group plays no notes, so it has neither a MIDI channel nor a sound. */
export const isTrack = <T extends object>(owner: T): owner is Extract<T, { channel: number }> =>
  'channel' in owner;

/** A group has no lock. Its locked tracks keep all of their own. */
export const isLocked = (owner: ChannelOwner) => isTrack(owner) && owner.locked;

/** The lanes that turn the knobs of the sound of a track in place of its channel filter */
export const soundLanes = (owner: ChannelOwner) => (isTrack(owner) ? ownLanes(owner) : undefined);

/** The lanes that move the channel filter of a track or a group */
export const ownerFilterLanes = (owner: ChannelOwner) =>
  filterLanes(isTrack(owner) ? owner : undefined);

/** What a lane turns on the channel filter, if it moves that one */
export function filterParameter(owner: ChannelOwner, lane: LaneName) {
  const { cutoff, resonance } = ownerFilterLanes(owner);
  return lane === cutoff ? 'cutoff' : lane === resonance ? 'resonance' : undefined;
}

/** The points of a lane. A group has some of the lanes of a track. */
export const lanePoints = (
  { automation }: ChannelOwner,
  lane: LaneName,
): readonly AutomationPoint[] | undefined => (automation as TrackAutomation | undefined)?.[lane];
