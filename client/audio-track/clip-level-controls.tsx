import { useState } from 'react';
import {
  longestFade,
  MAX_CLIP_GAIN_DB,
  MIN_CLIP_GAIN_DB,
  secondsPerTick,
} from '../../shared/clip-level.js';
import type { AudioClipLevel } from '../../shared/clip-level.js';
import type { AudioClip, Project } from '../../shared/project.js';
import { Knob } from '../knob.js';

const RANGE = MAX_CLIP_GAIN_DB - MIN_CLIP_GAIN_DB;
/** Half a decibel */
const STEP = 0.5 / RANGE;
/** Places of the gain on a knob from 0 to 1 */
export const gainTurn = (db: number) => (db - MIN_CLIP_GAIN_DB) / RANGE;
export const gainRead = (turn: number) => Math.round((MIN_CLIP_GAIN_DB + turn * RANGE) * 2) / 2;
export const gainText = (db: number) =>
  `${db > 0 ? '+' : db < 0 ? '−' : ''}${Number(Math.abs(db).toFixed(1))} dB`;

/** The length of a fade in seconds. It is taken when the field is left or with Enter. */
function FadeField({
  label,
  name,
  ticks,
  longest,
  tickSeconds,
  disabled,
  commit,
}: {
  label: string;
  name: string;
  ticks: number;
  longest: number;
  tickSeconds: number;
  disabled: boolean;
  commit: (ticks: number) => void;
}) {
  const text = String(Number((ticks * tickSeconds).toFixed(3)));
  const [draft, setDraft] = useState<string>();
  function take() {
    setDraft(undefined);
    if (draft === undefined || draft === text) return;
    const seconds = Number(draft.replace(',', '.'));
    if (!draft.trim() || !Number.isFinite(seconds)) return;
    const next = Math.max(0, Math.min(longest, Math.round(seconds / tickSeconds)));
    if (next !== ticks) commit(next);
  }
  return (
    <label>
      {name}
      <input
        type="text"
        inputMode="decimal"
        aria-label={`${name} of ${label} in seconds`}
        title={`Seconds, up to ${Number((longest * tickSeconds).toFixed(2))}`}
        value={draft ?? text}
        disabled={disabled}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={take}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            take();
          } else if (event.key === 'Escape') setDraft(undefined);
        }}
      />
      s
    </label>
  );
}

/** The gain and the fades of one clip */
export function ClipLevelControls({
  project,
  clip,
  label,
  disabled,
  commit,
}: {
  project: Project;
  clip: AudioClip;
  /** The name and the place of the clip, which tell its controls from those of the others */
  label: string;
  disabled: boolean;
  commit: (level: AudioClipLevel) => void;
}) {
  const field = (edge: 'in' | 'out') => {
    const key = edge === 'in' ? 'fadeInTicks' : 'fadeOutTicks';
    return (
      <FadeField
        label={label}
        name={edge === 'in' ? 'Fade in' : 'Fade out'}
        ticks={clip[key] ?? 0}
        longest={longestFade(clip, edge)}
        tickSeconds={secondsPerTick(project)}
        disabled={disabled}
        commit={(ticks) => commit({ [key]: ticks })}
      />
    );
  };
  return (
    <div className="clip-level" role="group" aria-label={`Level of ${label}`}>
      <Knob
        label="Gain"
        value={gainTurn(clip.gainDb ?? 0)}
        step={STEP}
        initial={gainTurn(0)}
        format={(turn) => gainText(gainRead(turn))}
        disabled={disabled}
        change={() => undefined}
        commit={(turn) => {
          const gainDb = gainRead(turn);
          if (gainDb !== (clip.gainDb ?? 0)) commit({ gainDb });
        }}
      />
      {field('in')}
      {field('out')}
    </div>
  );
}
