import type { ComponentProps } from 'react';
import { automationParameters } from '../shared/project.js';
import type { AutomationParameter, MixParameter, ProjectTrack } from '../shared/project.js';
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
  volume: 'volume',
  pan: 'pan',
  lowCut: 'low cut',
};

/** The lanes of the fader and the pan in the mixer */
export const MIX_PARAMETERS: readonly MixParameter[] = ['volume', 'pan'];

/** The knobs of a track that follow lanes: its filter, and the knobs of a sound with lanes of its own */
function knobParameters(track: ProjectTrack) {
  return automationParameters(track).filter(
    (name) =>
      name !== 'velocity' && name !== 'lowCut' && !MIX_PARAMETERS.some((mix) => mix === name),
  );
}

/** Buttons that return bypassed controls to their lanes: the knobs of the sound, or those named */
export function BackToAutomation({
  track,
  lanes,
  parameters = knobParameters(track),
}: {
  track: ProjectTrack;
  lanes: Lanes;
  parameters?: readonly AutomationParameter[];
}) {
  return parameters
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
