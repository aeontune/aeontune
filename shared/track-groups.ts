import { newEffect, sidechainSources } from './channel-effects.js';
import type { ChannelEffect } from './channel-effects.js';
import { DEFAULT_TRACK_FILTER, TRACK_COLOR_COUNT } from './project.js';
import type { Project, ProjectGroup, ProjectTrack, TrackFilter } from './project.js';

/**
 * Groups of tracks that play through one channel. See ADR 0029. A track is in one group at most,
 * the tracks of a group stand next to each other in the project, and no compressor can hear itself
 * through a group.
 */

type Member = Pick<ProjectTrack, 'id' | 'groupId' | 'effects'>;
type Source = Pick<ProjectGroup, 'id'>;

/** The tracks of a group in the order of the project */
export const groupTracks = <T extends { readonly groupId?: string }>(
  tracks: readonly T[],
  groupId: string,
) => tracks.filter((track) => track.groupId === groupId);

/** Whether the tracks of every group stand next to each other */
export function groupsStandTogether(tracks: readonly Pick<ProjectTrack, 'groupId'>[]) {
  const ended = new Set<string>();
  return tracks.every(({ groupId }, index) => {
    const before = tracks[index - 1]?.groupId;
    if (before !== undefined && before !== groupId) ended.add(before);
    return groupId === undefined || !ended.has(groupId);
  });
}

/**
 * Whether a compressor hears itself through groups. A sidechain hears a group behind its
 * equalizer, so it hears everything on the tracks of the group, their inserts included: a group
 * depends on each group that a compressor on one of its tracks listens to. The inserts of the
 * group itself come after that place, and so do those of a track that is heard alone, so they
 * can listen to anything.
 */
export function sidechainCircle(tracks: readonly Member[], groups: readonly Source[]) {
  const known = new Set(groups.map(({ id }) => id));
  const heard = new Map([...known].map((id) => [id, new Set<string>()]));
  for (const { groupId, effects } of tracks) {
    if (groupId === undefined) continue;
    for (const source of sidechainSources(effects))
      if (known.has(source)) heard.get(groupId)?.add(source);
  }
  const clear = new Set<string>();
  const circles = (id: string, above: ReadonlySet<string>): boolean => {
    if (above.has(id)) return true;
    if (clear.has(id)) return false;
    const way = new Set(above).add(id);
    if ([...heard.get(id)!].some((source) => circles(source, way))) return true;
    clear.add(id);
    return false;
  };
  return [...known].some((id) => circles(id, new Set()));
}

/** Whether a compressor of a track or a group can listen to another track or group */
export function canListen(
  { tracks, groups = [] }: Pick<Project, 'tracks' | 'groups'>,
  listenerId: string,
  sourceId: string,
) {
  if (listenerId === sourceId) return false;
  const listener = { ...newEffect('compressor', 'listener'), sidechainTrackId: sourceId };
  return !sidechainCircle(
    tracks.map((track) =>
      track.id === listenerId
        ? { ...track, effects: [...(track.effects ?? []), listener as ChannelEffect] }
        : track,
    ),
    groups,
  );
}

/** Whether a track can join a group without a compressor that then hears itself */
export const canJoin = (
  { tracks, groups = [] }: Pick<Project, 'tracks' | 'groups'>,
  trackId: string,
  groupId: string,
) =>
  !sidechainCircle(
    tracks.map((track) => (track.id === trackId ? { ...track, groupId } : track)),
    groups,
  );

/** A track without a color of its own takes one from its place. It keeps that when it moves. */
export const withOwnColors = (tracks: readonly ProjectTrack[]): ProjectTrack[] =>
  tracks.map((track, index) =>
    track.color === undefined ? { ...track, color: index % TRACK_COLOR_COUNT } : track,
  );

/**
 * The tracks after some of them join a group, or leave theirs without one. Those that join stand
 * behind the tracks that the group has, or where the first of them stood if it has none. Those
 * that leave stand behind the group that they were in.
 */
export function regrouped(
  tracks: readonly ProjectTrack[],
  trackIds: readonly string[],
  groupId: string | undefined,
): ProjectTrack[] {
  const colored = withOwnColors(tracks);
  const joins = (track: ProjectTrack) => trackIds.includes(track.id);
  const moved = colored.filter(joins);
  const others = colored.filter((track) => !joins(track));
  const lastOf = (id: string | undefined) =>
    id === undefined ? -1 : others.map((track) => track.groupId).lastIndexOf(id);
  // Where the first of them stood, or behind the group around that place
  const first = colored.findIndex(joins);
  let place = lastOf(groupId) + 1;
  if (!place) {
    place = first;
    const around = others[place - 1]?.groupId;
    if (around !== undefined && others[place]?.groupId === around) place = lastOf(around) + 1;
    // A track that leaves its group stands behind it, and the first one too.
    if (groupId === undefined) place = Math.max(place, lastOf(moved[0]?.groupId) + 1);
  }
  others.splice(place, 0, ...moved.map((track) => ({ ...track, groupId })));
  return others;
}

/**
 * The tracks after one of them moves to a place. In its group a track moves alone. Beyond the
 * group it takes the whole group along, and a group that it moves into is passed as a whole.
 */
export function movedTrack(
  tracks: readonly ProjectTrack[],
  from: number,
  to: number,
): ProjectTrack[] {
  const colored = withOwnColors(tracks);
  const { groupId } = colored[from];
  const target = colored[to].groupId;
  if (groupId !== undefined && target === groupId) {
    const [track] = colored.splice(from, 1);
    colored.splice(to, 0, track);
    return colored;
  }
  const moves = (track: ProjectTrack, index: number) =>
    groupId === undefined ? index === from : track.groupId === groupId;
  const passed = (track: ProjectTrack, index: number) =>
    target === undefined ? index === to : track.groupId === target;
  const block = colored.filter(moves);
  const ends = colored.flatMap((track, index) => (passed(track, index) ? [index] : []));
  const place = to < from ? ends[0] : ends[ends.length - 1] + 1;
  return [
    ...colored.slice(0, place).filter((track, index) => !moves(track, index)),
    ...block,
    ...colored.slice(place).filter((track, index) => !moves(track, index + place)),
  ];
}

/**
 * The filter that a group plays through. As on a track, a lane of the filter is heard also where
 * nobody has switched a filter on.
 */
export const groupFilter = ({
  filter,
  automation,
}: Pick<ProjectGroup, 'filter' | 'automation'>): TrackFilter | undefined =>
  filter ??
  (automation?.cutoff?.length || automation?.resonance?.length
    ? { ...DEFAULT_TRACK_FILTER, enabled: true }
    : undefined);

/** A group as playback and a render take it */
export const groupChannel = (group: ProjectGroup): ProjectGroup => ({
  ...group,
  filter: groupFilter(group),
});

/** What mute and solo are asked of a track and of a group */
export interface Switches {
  readonly muted: boolean;
  readonly solo: boolean;
}
type GroupedSwitches = Switches & { readonly groupId?: string };

/**
 * Which tracks and groups are silent. A mute always counts. While something plays solo, a group
 * plays solo with all its tracks, and a track that plays solo is heard through its group, alone or
 * with the other tracks there that do. The solo of something outside a group silences the group and
 * leaves its tracks playing into it, so that a compressor that listens to the group still ducks.
 */
export function silences(
  tracks: readonly GroupedSwitches[],
  groups: readonly (Switches & { readonly id: string })[] = [],
) {
  const solo = [...tracks, ...groups].some((channel) => channel.solo);
  const known = new Map(groups.map((group) => [group.id, group]));
  const groupOf = ({ groupId }: GroupedSwitches) =>
    groupId === undefined ? undefined : known.get(groupId);
  /** Groups of which only some tracks play solo */
  const partly = new Set(
    tracks.flatMap((track) => {
      const group = groupOf(track);
      return track.solo && group && !group.solo ? [group.id] : [];
    }),
  );
  const silentGroups = new Map(
    groups.map(({ id, muted, solo: own }) => [id, muted || (solo && !own && !partly.has(id))]),
  );
  const silentTracks = tracks.map((track) => {
    const group = groupOf(track);
    const others = group ? partly.has(group.id) : solo;
    return track.muted || (others && !track.solo);
  });
  return {
    /** Whether each track is silent at its own fader */
    tracks: silentTracks,
    /** Whether each group is silent at its fader, by its ID */
    groups: silentGroups as ReadonlyMap<string, boolean>,
    /** Whether nothing of each track is heard, by itself or through its group */
    unheard: tracks.map((track, index) => {
      const group = groupOf(track);
      return silentTracks[index] || (!!group && silentGroups.get(group.id)!);
    }),
  };
}
