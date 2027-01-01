import { useEffect, useRef, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import { laneOfPan, panOfLane } from '../shared/automation.js';
import type { Lanes } from './automation-lanes.js';
import { CommitSlider } from './commit-slider.js';
import { Knob, useFollowed } from './knob.js';
import { formatDecibels } from './level-meter.js';
import { trimKnob } from './tone-values.js';

/** What a control needs to show, bypass or record its lane, as `Lanes.knob` gives it */
type Automated = ReturnType<Lanes['knob']>;

export const formatPan = (pan: number) =>
  pan === 0 ? 'Center' : (pan < 0 ? 'L' : 'R') + Math.round(Math.abs(pan) * 100);

/** The level of a channel in front of its effects and its fader, in decibels. It has no lane. */
export function TrimKnob({
  value,
  disabled,
  change,
  commit,
}: {
  value: number;
  disabled?: boolean;
  change: (trimDb: number) => void;
  commit: (trimDb: number) => void;
}) {
  return (
    <Knob
      label={trimKnob.label}
      min={trimKnob.min}
      step={trimKnob.step}
      value={trimKnob.turn(value)}
      initial={0}
      disabled={disabled}
      format={(turned) => trimKnob.format(turned)}
      change={(turned) => change(trimKnob.read(turned))}
      commit={(turned) => commit(trimKnob.read(turned))}
    />
  );
}

/** A pan from -1 to 1. Its lane goes from 0 to 1. */
export function PanKnob({
  lane: { automation, follow, moving, change, commit },
  ...knob
}: Pick<ComponentProps<typeof Knob>, 'value' | 'disabled'> & { lane: Automated }) {
  return (
    <Knob
      {...knob}
      label="Pan"
      min={-1}
      format={formatPan}
      initial={0}
      automation={automation}
      follow={
        follow &&
        (() => {
          const value = follow();
          return value === undefined ? undefined : panOfLane(value);
        })
      }
      moving={moving}
      change={(pan) => change(laneOfPan(pan))}
      commit={(pan) => commit?.(laneOfPan(pan))}
    />
  );
}

/** A fader with its meter. With a lane it follows the lane, takes over from it and records it. */
export function Fader({
  label,
  value,
  disabled,
  automation,
  follow,
  moving,
  change,
  commit,
  meter,
}: Pick<Automated, 'automation' | 'follow' | 'moving'> & {
  label: string;
  value: number;
  disabled?: boolean;
  change: (value: number) => void;
  commit?: (value: number) => void;
  meter: ReactNode;
}) {
  const followed = useFollowed(follow, moving);
  // The value of the hand while it holds the fader
  const held = useRef<number>(undefined);
  const [turned, setTurned] = useState<number>();
  const shown = turned ?? followed ?? value;
  const latest = useRef(commit);
  useEffect(() => {
    latest.current = commit;
  });

  function finish(next: number) {
    held.current = undefined;
    setTurned(undefined);
    latest.current?.(next);
  }

  return (
    <label
      className="mixer-fader"
      data-automation={automation}
      onPointerUp={() => {
        // The browser reports no change where the fader came back to where it began.
        window.setTimeout(() => {
          if (held.current !== undefined) finish(held.current);
        });
      }}
    >
      <CommitSlider
        min={0}
        value={shown}
        disabled={disabled}
        label={label}
        valueText={formatDecibels(shown) + (automation ? ', ' + automation : '')}
        change={(next) => {
          held.current = next;
          setTurned(next);
          change(next);
        }}
        commit={finish}
      />
      {meter}
      <span className="mixer-level">{formatDecibels(shown)}</span>
    </label>
  );
}
