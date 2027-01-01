import { automationValue, steppedValue } from '../shared/automation.js';
import { automationParameters, GROUP_LANES } from '../shared/project.js';
import type { AutomationPoint, LaneName, ProjectGroup, ProjectTrack } from '../shared/project.js';
import { filterParameter, isTrack, lanePoints, soundLanes } from './channel-owner.js';
import type { ChannelOwner } from './channel-owner.js';
import { controlLane, formatValue } from './engines/engine.js';
import type { EngineParam, InstrumentEngine } from './engines/engine.js';
import { engineOf } from './engines/registry.js';
import { knobPosition, knobValue } from './rack/patch.js';

/**
 * The lanes of a track by their names, and the way between what the project holds and what the
 * studio shows. A lane that turns a control of an engine has the values of the control, and the
 * curve and the knobs of the studio have positions from 0 to 1.
 */

/** A group has no instrument, so it has the lanes of its channel alone. */
type Sound = Pick<ProjectTrack, 'presetId' | 'channel'> | ProjectGroup;

const instrumentOf = (sound: Sound) =>
  isTrack(sound) && sound.channel !== 9 ? engineOf(sound.presetId) : undefined;

/** The lanes of the controls that an engine offers beside its own filter */
export const controlLanes = (engine: InstrumentEngine | undefined) =>
  engine?.automated?.map((id) => controlLane(engine, id)) ?? [];

/** The lane that turns a control in the panel of an engine */
export function laneOfControl(engine: InstrumentEngine, id: string): LaneName | undefined {
  if (engine.automated?.includes(id)) return controlLane(engine, id);
  return engine.lanes?.find((name) => name === id);
}

/** Every lane that the sound of a track plays, or the channel of a group */
export const trackLanes = (track: Sound): readonly LaneName[] => [
  ...(isTrack(track) ? automationParameters(track) : GROUP_LANES),
  ...controlLanes(instrumentOf(track)),
];

/** The control of its engine that a lane turns. The other lanes have positions as their values. */
export function laneControl(track: Sound, lane: LaneName): EngineParam | undefined {
  const engine = instrumentOf(track);
  const id = engine?.automated?.find((id) => controlLane(engine, id) === lane);
  return engine?.params.find((param) => param.id === id);
}

/** Steps between the first and the last position of a switch */
export const laneSteps = (control: EngineParam | undefined) =>
  control?.options ? control.max - control.min : undefined;

const shown = new WeakMap<readonly AutomationPoint[], readonly AutomationPoint[]>();

/** The points as positions. The same points give the same list, so a drag can tell an edit. */
export function lanePositions(
  control: EngineParam | undefined,
  points: readonly AutomationPoint[],
): readonly AutomationPoint[] {
  if (!control) return points;
  const known = shown.get(points);
  if (known) return known;
  const positions = points.map((point) => ({
    ...point,
    value: knobPosition(control, point.value),
  }));
  shown.set(points, positions);
  return positions;
}

/** Points as the project holds them */
export const laneValues = (
  control: EngineParam | undefined,
  points: readonly AutomationPoint[],
): readonly AutomationPoint[] =>
  control ? points.map((point) => ({ ...point, value: knobValue(control, point.value) })) : points;

/** Where a lane stands at a tick: on the way between two points, or for a switch on the last */
export const laneAt = (
  control: EngineParam | undefined,
  points: readonly AutomationPoint[],
  tick: number,
  base: number,
) => (control?.options ? steppedValue : automationValue)(points, tick, base);

/** A position of a control in words */
export const formatPosition = (control: EngineParam, position: number) =>
  formatValue(control, knobValue(control, position));

/** What the lanes of a sound stand under. The TB-303 is no engine and has lanes too. */
const soundLabel = (track: Sound) => instrumentOf(track)?.label ?? 'TB-303';

/**
 * The name of the control of a lane outside its panel, such as Wobble depth. Filter alone is the
 * filter of the channel, so the filter of an instrument has the name of the instrument there.
 */
export function controlName(track: ChannelOwner, lane: LaneName) {
  if (soundLanes(track)) {
    const filter = filterParameter(track, lane);
    if (filter) return `Filter ${filter}`;
    if (lane === 'cutoff' || lane === 'resonance') return `${soundLabel(track)} ${lane}`;
  }
  const control = laneControl(track, lane);
  const engine = instrumentOf(track);
  if (!control || !engine) return undefined;
  const { group, label } = control;
  const name = label.toLowerCase();
  if (group.toLowerCase().split('/').includes(name)) return label;
  return `${group === 'Filter' && !engine.lanes ? engine.label : group} ${name}`;
}

/** The lanes of a track for a menu. Those of an engine with lanes of its own stand apart. */
export function laneChoices(track: ChannelOwner, nameOf: (lane: LaneName) => string) {
  const engine = instrumentOf(track);
  const own: readonly LaneName[] = [...(soundLanes(track) ?? []), ...controlLanes(engine)];
  const grouped = own.length > 0;
  const lanes = trackLanes(track);
  const ordered = grouped ? [...lanes.filter((lane) => !own.includes(lane)), ...own] : lanes;
  return ordered.map((value) => ({
    value,
    label: nameOf(value),
    marked: !!lanePoints(track, value)?.length,
    ...(grouped && { group: own.includes(value) ? soundLabel(track) : 'Channel' }),
  }));
}
