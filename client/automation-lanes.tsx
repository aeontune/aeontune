import type { ComponentProps } from 'react';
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

const FILTER_PARAMETERS = ['cutoff', 'resonance'] as const;

/** Buttons that return bypassed filter knobs to their lanes */
export function BackToAutomation({ track, lanes }: { track: ProjectTrack; lanes: Lanes }) {
  return FILTER_PARAMETERS.filter((name) => lanes.state(track, name) === 'bypassed').map((name) => (
    <button key={name} type="button" onClick={() => lanes.bypass(track, name, false)}>
      Back to {name} automation
    </button>
  ));
}

export function hasFilterLanes(track: ProjectTrack, lanes: Lanes) {
  return FILTER_PARAMETERS.some((name) => lanes.state(track, name));
}

export const TAKE_OVER_HINT =
  'Turn an automated knob to take over. With Rec on, it records during playback.';
