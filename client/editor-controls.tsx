import type { ChordFields } from '../shared/range-edits.js';
import type { KeyboardEvent } from 'react';
import type { ProjectChange } from '../shared/project-edits.js';
import type { Project } from '../shared/project.js';

export const PITCH_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

export type EditProject = (change: ProjectChange) => Project | undefined;

export function editorId(prefix: string) {
  return `${prefix}-${crypto.getRandomValues(new Uint32Array(4)).join('-')}`;
}

export function pitchName(pitch: number) {
  return `${PITCH_NAMES[pitch % 12]}${Math.floor(pitch / 12) - 1}`;
}

export function barPosition(tick: number, ppq: number) {
  const bar = Math.floor(tick / (ppq * 4)) + 1;
  const beat = (Math.floor(tick / ppq) % 4) + 1;
  const remainder = tick % ppq;
  return remainder ? `${bar}.${beat}+${remainder}` : `${bar}.${beat}`;
}

export function readNumber(data: FormData, key: string) {
  return Number(data.get(key));
}

export function PageButtons({
  index,
  count,
  label,
  onChange,
}: {
  index: number;
  count: number;
  label: string;
  onChange: (page: number) => void;
}) {
  return (
    <div className="editor-pages">
      <button
        type="button"
        aria-label={`Previous ${label.toLowerCase()}`}
        disabled={index === 0}
        onClick={() => onChange(index - 1)}
      >
        ←
      </button>
      <label>
        {label}
        <input
          type="number"
          min={1}
          max={count}
          value={index + 1}
          onChange={(event) => {
            const value = event.currentTarget.valueAsNumber;
            if (Number.isInteger(value) && value >= 1 && value <= count) onChange(value - 1);
          }}
        />
      </label>
      <span>of {count}</span>
      <button
        type="button"
        aria-label={`Next ${label.toLowerCase()}`}
        disabled={index >= count - 1}
        onClick={() => onChange(index + 1)}
      >
        →
      </button>
    </div>
  );
}

export function navigateGrid(event: KeyboardEvent<HTMLDivElement>) {
  if (!(event.target instanceof HTMLButtonElement)) return;
  const { row, step } = event.target.dataset;
  if (row === undefined || step === undefined) return;
  const offsets = {
    ArrowLeft: [0, -1],
    ArrowRight: [0, 1],
    ArrowUp: [-1, 0],
    ArrowDown: [1, 0],
  } as const;
  if (!Object.hasOwn(offsets, event.key)) return;
  const [dy, dx] = offsets[event.key as keyof typeof offsets];
  const next = event.currentTarget.querySelector<HTMLButtonElement>(
    `button[data-row="${Number(row) + dy}"][data-step="${Number(step) + dx}"]`,
  );
  event.preventDefault();
  next?.focus();
}

const CHORD_SIGNS: Record<string, string> = {
  major: '',
  minor: 'm',
  diminished: 'dim',
  augmented: 'aug',
};
export const chordNames = (chords: readonly ChordFields[]) =>
  chords
    .map(({ root, quality }) => PITCH_NAMES[root] + (CHORD_SIGNS[quality] ?? quality))
    .join(' ') || 'none';
