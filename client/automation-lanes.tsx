import type { ComponentProps } from 'react';
import { isControlLane } from '../shared/project.js';
import type { AutomationParameter, LaneName, MixParameter } from '../shared/project.js';
import { filterParameter } from './channel-owner.js';
import type { ChannelOwner } from './channel-owner.js';
import type { Knob, KnobAutomation } from './knob.js';
import { controlName, trackLanes } from './lane-values.js';

/** Connects the controls of a track or a group to its automation lanes */
export interface Lanes {
  state: (track: ChannelOwner, parameter: LaneName) => KnobAutomation | undefined;
  /** Knob settings that show, bypass or record a lane. `preview` and `save` set the base value. */
  knob: (
    track: ChannelOwner,
    parameter: LaneName,
    preview?: (value: number) => void,
    save?: (value: number) => void,
  ) => Pick<ComponentProps<typeof Knob>, 'automation' | 'follow' | 'moving' | 'change' | 'commit'>;
  bypass: (track: ChannelOwner, parameter: LaneName, on: boolean) => void;
}

const LANE_NAMES: Record<AutomationParameter, string> = {
  cutoff: 'cutoff',
  resonance: 'resonance',
  velocity: 'velocity',
  envMod: 'env mod',
  decay: 'decay',
  accent: 'accent',
  volume: 'volume',
  pan: 'pan',
  lowCut: 'low cut',
};
function laneName(track: ChannelOwner, lane: LaneName) {
  const filter = filterParameter(track, lane);
  if (filter) return LANE_NAMES[filter];
  return controlName(track, lane) ?? LANE_NAMES[lane as AutomationParameter];
}

/** The lanes of the fader and the pan in the mixer */
export const MIX_PARAMETERS: readonly MixParameter[] = ['volume', 'pan'];

/** The knobs of a track that follow lanes: its filter, and the knobs of a sound with lanes of its own */
function knobParameters(track: ChannelOwner) {
  return trackLanes(track).filter(
    (name) =>
      !isControlLane(name) &&
      name !== 'velocity' &&
      name !== 'lowCut' &&
      !MIX_PARAMETERS.some((mix) => mix === name),
  );
}

/** Buttons that return bypassed controls to their lanes: the knobs of the sound, or those named */
export function BackToAutomation({
  track,
  lanes,
  parameters = knobParameters(track),
}: {
  track: ChannelOwner;
  lanes: Lanes;
  parameters?: readonly LaneName[];
}) {
  return parameters
    .filter((name) => lanes.state(track, name) === 'bypassed')
    .map((name) => (
      <button key={name} type="button" onClick={() => lanes.bypass(track, name, false)}>
        Back to {laneName(track, name)} automation
      </button>
    ));
}

export function hasFilterLanes(
  track: ChannelOwner,
  lanes: Lanes,
  parameters: readonly LaneName[] = knobParameters(track),
) {
  return parameters.some((name) => lanes.state(track, name));
}

export const TAKE_OVER_HINT =
  'Turn an automated knob to take over. With Rec on, it records during playback.';
