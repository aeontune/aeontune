import type { ComponentProps } from 'react';
import { automationParameters } from '../shared/project.js';
import type { AutomationParameter, ProjectTrack } from '../shared/project.js';
import type { Knob, KnobAutomation } from './knob.js';

/** Connects the controls of a track to its automation lanes */
export interface Lanes {
  state: (track: ProjectTrack, parameter: AutomationParameter) => KnobAutomation | undefined;
  /** Knob settings that show, bypass or record a lane. `preview` and `save` set the base value. */
  knob: (
    track: ProjectTrack,
    parameter: AutomationParameter,
    preview?: (value: number) => void,
    save?: (value: number) => void,
  ) => Pick<ComponentProps<typeof Knob>, 'automation' | 'follow' | 'moving' | 'change' | 'commit'>;
  bypass: (track: ProjectTrack, parameter: AutomationParameter, on: boolean) => void;
}

const LANE_NAMES: Record<AutomationParameter, string> = {
  cutoff: 'cutoff',
  resonance: 'resonance',
  velocity: 'velocity',
  envMod: 'env mod',
  decay: 'decay',
  accent: 'accent',
};

/** The knobs of a track that follow lanes: its filter, and the other knobs of a TB-303 */
function knobParameters(track: ProjectTrack) {
  return automationParameters(track).filter((name) => name !== 'velocity');
}

/** Buttons that return bypassed knobs to their lanes */
export function BackToAutomation({ track, lanes }: { track: ProjectTrack; lanes: Lanes }) {
  return knobParameters(track)
    .filter((name) => lanes.state(track, name) === 'bypassed')
    .map((name) => (
      <button key={name} type="button" onClick={() => lanes.bypass(track, name, false)}>
        Back to {LANE_NAMES[name]} automation
      </button>
    ));
}

export function hasFilterLanes(track: ProjectTrack, lanes: Lanes) {
  return knobParameters(track).some((name) => lanes.state(track, name));
}

export const TAKE_OVER_HINT =
  'Turn an automated knob to take over. With Rec on, it records during playback.';
