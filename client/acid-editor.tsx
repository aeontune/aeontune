import { useLayoutEffect, useMemo, useState } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import type { NoteChange } from '../shared/project-edits.js';
import type { ProjectNote } from '../shared/project.js';
import { isAccented, isGhost, LineEditor, MAX_REPEATS } from './acid-steps.js';
import type { LineNote, LineStep } from './acid-steps.js';
import { download } from './download.js';
import { PITCH_NAMES, pitchName } from './editor-controls.js';
import { Icon } from './icons.js';
import {
  PAGE_STEPS,
  StepNumbers,
  StepPages,
  StepsAfterEnd,
  stepsOfPage,
  usePlayingStep,
} from './step-grid.js';
import type { StepEditorProps } from './step-grid.js';
import { td3File } from './td3-file.js';

const FIRST_OCTAVE = 36;
const HIGHEST_KEY = 120;
const octaveOf = (pitch: number) => Math.min(108, Math.floor(pitch / 12) * 12);

/** The keys of some octaves and the C above them, with the place of each in white keys */
const keysOf = (octaves: number) =>
  Array.from({ length: octaves * 12 + 1 }, (_, offset) => ({
    offset,
    black: [1, 3, 6, 8, 10].includes(offset % 12),
    at: Math.floor(offset / 12) * 7 + [0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 6][offset % 12],
  }));

/** As many octaves as fit with keys that are wide enough for a finger */
const octavesFor = (width: number) => (width < 560 ? 1 : width < 1000 ? 2 : 3);

/** The lowest key that brings a pitch into view, close to where the keys are now */
function keysAround(pitch: number, lowest: number, octaves: number) {
  if (pitch < lowest) return octaveOf(pitch);
  if (pitch > lowest + octaves * 12) return Math.max(0, octaveOf(pitch) - (octaves - 1) * 12);
  return lowest;
}

// The copied line stays when another bar or track opens.
let clipboard: readonly LineNote[] | undefined;

function describe({ note, hits, tie, slide }: LineStep) {
  if (!note) return 'rest';
  const more =
    (isAccented(note) ? ', accent' : isGhost(note) ? ', ghost' : '') +
    (hits.length > 1 ? `, ${hits.length} times` : '') +
    (slide ? ', slide' : '');
  return `${tie ? 'tie of ' : ''}${pitchName(note.pitch)}${more}`;
}

/**
 * Sixteen steps of a line, and keys for the selected step. A TB-303 has accents and slides. The
 * other sounds also have ghost notes and notes that repeat within their step.
 */
export function AcidEditor({
  target,
  track,
  pattern,
  ppq,
  edit,
  audition,
  playing,
  playedTick,
  bar = 0,
  random,
}: StepEditorProps & {
  /** New notes for one bar */
  random: () => Omit<ProjectNote, 'id'>[];
}) {
  const stepTicks = ppq / 4;
  const editor = useMemo(() => new LineEditor(pattern, stepTicks), [pattern, stepTicks]);
  const { line } = editor;
  const pages = Math.ceil(line.length / PAGE_STEPS);
  const [chosen, setChosen] = useState(bar * PAGE_STEPS);
  const selected = Math.min(chosen, line.length - 1);
  const first = Math.floor(selected / PAGE_STEPS) * PAGE_STEPS;
  const [octaves, setOctaves] = useState(1);
  const [lowestKey, setOctave] = useState(() =>
    octaveOf(line[selected].note?.pitch ?? pattern.notes[0]?.pitch ?? FIRST_OCTAVE),
  );
  const [advance, setAdvance] = useState(false);
  const [copied, setCopied] = useState(clipboard);
  const grid = usePlayingStep(playing, playedTick, stepTicks, first);
  useLayoutEffect(() => {
    const element = grid.current;
    if (!element) return;
    const measure = () => setOctaves(octavesFor(element.clientWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [grid]);

  const highestOctave = HIGHEST_KEY - octaves * 12;
  const octave = Math.max(0, Math.min(highestOctave, lowestKey));
  const steps = stepsOfPage(first, line.length);
  const cell = line[selected];
  const { note } = cell;
  const locked = track.locked || cell.hits.some((hit) => hit.locked);
  const rhythmic = track.presetId !== 'acid';
  const fixed = track.locked || editor.isLocked(first);
  const empty = steps.every((step) => !line[step].note);
  const td3 = useMemo(() => td3File(line, first, stepTicks), [line, first, stepTicks]);
  const pitches = steps.flatMap((step) => line[step].note?.pitch ?? []);
  const low = Math.min(...pitches);
  const range = Math.max(1, Math.max(...pitches) - low);
  const height = (pitch: number) => (Math.max(...pitches) === low ? 0.5 : (pitch - low) / range);

  function apply(changes: NoteChange[]) {
    if (changes.length && !track.locked)
      edit({ type: 'edit-notes', ...target, source: 'user', changes });
  }
  function select(step: number, focus = false) {
    if (step < 0 || step >= line.length) return;
    setChosen(step);
    const pitch = line[step].note?.pitch;
    if (pitch !== undefined) setOctave(keysAround(pitch, octave, octaves));
    if (focus)
      requestAnimationFrame(() =>
        grid.current?.querySelector<HTMLElement>(`.acid-step[data-step="${step}"]`)?.focus(),
      );
  }
  function play(pitch: number) {
    audition(pitch);
    apply(editor.play(selected, pitch));
    // The keys keep their octave, so that a line can be typed in.
    if (advance) setChosen(first + ((selected - first + 1) % steps.length));
  }
  function moveOctave(by: number) {
    if (!note) {
      setOctave(octave + by);
      return;
    }
    setOctave(keysAround(note.pitch + by, octave, octaves));
    audition(note.pitch + by);
    apply(editor.move(selected, by));
  }
  const inRange = (by: number) => {
    const moved = (note?.pitch ?? octave) + by;
    return moved >= 0 && moved <= (note ? HIGHEST_KEY : highestOctave);
  };
  /** One more repeat, and a single note after the most */
  const repeatMore = (step: number) =>
    editor.repeat(step, (line[step].hits.length % MAX_REPEATS) + 1);
  function key(event: KeyboardEvent<HTMLElement>) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const by = { ArrowUp: 1, ArrowDown: -1 }[event.key];
    if (event.key === 'ArrowLeft') select(selected - 1, true);
    else if (event.key === 'ArrowRight') select(selected + 1, true);
    else if (locked) return;
    else if (by && note) {
      const semitones = by * (event.shiftKey ? 12 : 1);
      const moved = editor.move(selected, semitones);
      if (moved.length) {
        audition(note.pitch + semitones);
        setOctave(keysAround(note.pitch + semitones, octave, octaves));
        apply(moved);
      }
    } else if (event.key.toLowerCase() === 'a') apply(editor.accent(selected));
    else if (event.key.toLowerCase() === 's') apply(editor.slide(selected));
    else if (event.key.toLowerCase() === 't') apply(editor.tie(selected));
    else if (rhythmic && event.key.toLowerCase() === 'g') apply(editor.ghost(selected));
    else if (rhythmic && event.key.toLowerCase() === 'r') apply(repeatMore(selected));
    else if (event.key === 'Delete' || event.key === 'Backspace') apply(editor.rest(selected));
    else return;
    event.preventDefault();
  }

  const tool = (
    name: string,
    icon: Parameters<typeof Icon>[0]['name'],
    disabled: boolean,
    act: () => void,
  ) => (
    <button
      type="button"
      className="icon-button"
      aria-label={name}
      title={name}
      disabled={disabled}
      onClick={act}
    >
      <Icon name={icon} />
    </button>
  );
  const still = fixed || empty;
  const rows = {
    Accent: { on: ({ note }: LineStep) => !!note && isAccented(note), act: editor.accent },
    Ghost: { on: ({ note }: LineStep) => !!note && isGhost(note), act: editor.ghost },
    Slide: { on: ({ slide }: LineStep) => slide, act: editor.slide },
    Repeats: { on: ({ hits }: LineStep) => hits.length > 1, act: repeatMore },
  };
  /** A row that shows and switches one property of every step */
  const row = (name: keyof typeof rows) => (
    <div className="step-row acid-switches" role="group" aria-label={name}>
      <div className="step-heading">{name}</div>
      <div className="step-cells">
        {steps.map((step) => {
          const { note, hits, tie } = line[step];
          const on = !tie && rows[name].on(line[step]);
          return (
            <button
              key={step}
              type="button"
              className="step-cell"
              data-step={step}
              aria-label={
                `${name}, step ${step + 1}` +
                (name === 'Repeats' && on ? `, ${hits.length} times` : '')
              }
              aria-pressed={on}
              disabled={track.locked || !note || tie || hits.some((hit) => hit.locked)}
              onClick={() => {
                select(step);
                apply(rows[name].act.call(editor, step));
              }}
            >
              {on &&
                (name === 'Repeats' ? (
                  hits.length
                ) : (
                  <span className={`${name.toLowerCase()}-mark`} aria-hidden="true" />
                ))}
            </button>
          );
        })}
        <StepsAfterEnd steps={steps} />
      </div>
    </div>
  );

  return (
    <div className="step-editor acid-editor" ref={grid}>
      <div className="step-tools" role="group" aria-label="Line of the bar">
        <div className="step-all">
          <span>Shift</span>
          <div className="button-group">
            {tool('Shift the line one step earlier', 'left', still, () =>
              apply(editor.shift(first, -1)),
            )}
            {tool('Shift the line one step later', 'right', still, () =>
              apply(editor.shift(first, 1)),
            )}
          </div>
        </div>
        <div className="step-all">
          <span>Pitch</span>
          <div className="button-group">
            {tool('Transpose the line down a semitone', 'minus', still, () =>
              apply(editor.transpose(first, -1)),
            )}
            {tool('Transpose the line up a semitone', 'plus', still, () =>
              apply(editor.transpose(first, 1)),
            )}
          </div>
        </div>
        <div className="button-group">
          {/* A bar of the pattern workflow has the dice and the bin in its own bar. */}
          {track.workflow !== 'pattern' &&
            tool('Random line for this bar', 'random', fixed, () =>
              apply(
                editor.paste(
                  first,
                  random().map(({ startTick, durationTicks, ...note }) => ({
                    ...note,
                    step: startTick / stepTicks,
                    length: durationTicks / stepTicks,
                  })),
                ),
              ),
            )}
          {tool('Copy the line of this bar', 'copy', empty, () => {
            clipboard = editor.copy(first);
            setCopied(clipboard);
          })}
          {tool('Paste a line to this bar', 'paste', fixed || !copied, () =>
            apply(editor.paste(first, copied ?? [])),
          )}
          {track.workflow !== 'pattern' &&
            tool('Clear the line of this bar', 'remove', still, () =>
              apply(editor.paste(first, [])),
            )}
        </div>
        <button
          type="button"
          className="accent-button"
          title="Save this bar as a .seq file for a Behringer TD-3. Open it in SynthTribe to send it."
          disabled={empty}
          onClick={() =>
            download(
              `${track.name}-steps-${first + 1}-${first + steps.length}`,
              '.seq',
              new Blob([td3.bytes], { type: 'application/octet-stream' }),
            )
          }
        >
          <Icon name="download" /> TD-3
        </button>
        {!empty && td3.changes.length > 0 && <small>On a TD-3, {td3.changes.join(', ')}.</small>}
        <StepPages
          pages={pages}
          page={first / PAGE_STEPS}
          open={(page) => select(page * PAGE_STEPS)}
        />
      </div>
      <div className="step-ruler">
        <div className="step-corner">
          <span>Line</span>
        </div>
        <StepNumbers steps={steps} />
      </div>
      <div className="step-row">
        <div className="step-heading acid-range">
          {empty ? 'No notes' : 'Notes'}
          {!empty && (
            <small>
              {pitchName(low)} to {pitchName(Math.max(...pitches))}
            </small>
          )}
        </div>
        <div
          className="step-cells acid-line"
          role="group"
          aria-label="Steps of the line"
          onKeyDown={key}
        >
          {steps.map((step) => {
            const { note, hits, tie, end, slide } = line[step];
            const next = line[end + 1]?.note;
            const slides = slide && step === end;
            const from = note ? height(note.pitch) : 0;
            const to = slides && next && steps.includes(end + 1) ? height(next.pitch) : from;
            return (
              <button
                key={step}
                type="button"
                className="acid-step"
                data-step={step}
                data-number={(step % PAGE_STEPS) + 1}
                aria-label={`Step ${step + 1}, ${describe(line[step])}`}
                aria-pressed={step === selected}
                tabIndex={step === selected ? 0 : -1}
                onClick={() => select(step)}
              >
                {note && (
                  <span
                    className="acid-note"
                    aria-hidden="true"
                    data-accent={isAccented(note) || undefined}
                    data-ghost={isGhost(note) || undefined}
                    data-repeats={(!tie && hits.length > 1) || undefined}
                    data-tie={tie || undefined}
                    data-held={step < end || slides || undefined}
                    style={{ '--pitch': from, '--hits': hits.length } as CSSProperties}
                  >
                    {!tie && pitchName(note.pitch)}
                  </span>
                )}
                {slides && (
                  <span
                    className="acid-slide"
                    aria-hidden="true"
                    style={
                      { '--low': Math.min(from, to), '--high': Math.max(from, to) } as CSSProperties
                    }
                  />
                )}
              </button>
            );
          })}
          <StepsAfterEnd steps={steps} />
        </div>
      </div>
      {row('Accent')}
      {rhythmic && row('Ghost')}
      {row('Slide')}
      {rhythmic && row('Repeats')}
      <div className="acid-panel" role="group" aria-label={`Step ${selected + 1}`}>
        <div className="acid-controls">
          <div className="step-all">
            <div className="button-group">
              {tool('Previous step', 'left', selected === 0, () => select(selected - 1))}
              {tool('Next step', 'right', selected === line.length - 1, () => select(selected + 1))}
            </div>
            <strong className="acid-place" aria-live="polite">
              Step {(selected % PAGE_STEPS) + 1}
            </strong>
          </div>
          <div className="button-group acid-kind" role="group" aria-label="What the step plays">
            <button
              type="button"
              aria-pressed={!!note && !cell.tie}
              disabled={locked}
              onClick={() => {
                if (!note || cell.tie) {
                  const pitch = note?.pitch ?? octave;
                  audition(pitch);
                  apply(editor.play(selected, pitch));
                }
              }}
            >
              Note
            </button>
            <button
              type="button"
              aria-pressed={cell.tie}
              title="Hold the previous note over this step"
              disabled={
                locked ||
                (!cell.tie && !editor.canTie(selected)) ||
                (!cell.tie && !!line[selected - 1]?.note?.locked)
              }
              onClick={() => apply(editor.tie(selected))}
            >
              Tie
            </button>
            <button
              type="button"
              aria-pressed={!note}
              disabled={locked}
              onClick={() => apply(editor.rest(selected))}
            >
              Rest
            </button>
          </div>
          <div className="button-group">
            <button
              type="button"
              className="accent-button"
              aria-pressed={!!note && isAccented(note)}
              disabled={locked || !note}
              onClick={() => apply(editor.accent(selected))}
            >
              <span className="accent-mark" aria-hidden="true" />
              Accent
            </button>
            {rhythmic && (
              <button
                type="button"
                className="accent-button"
                aria-pressed={!!note && isGhost(note)}
                title="A soft note that is felt more than heard"
                disabled={locked || !note}
                onClick={() => apply(editor.ghost(selected))}
              >
                <span className="ghost-mark" aria-hidden="true" />
                Ghost
              </button>
            )}
            <button
              type="button"
              className="accent-button"
              aria-pressed={cell.slide}
              title="Glide into the next note"
              disabled={locked || !note}
              onClick={() => apply(editor.slide(selected))}
            >
              <span className="slide-mark" aria-hidden="true" />
              Slide
            </button>
          </div>
          {rhythmic && (
            <div className="step-all acid-octave">
              <span>Repeats</span>
              <div className="button-group">
                {tool(
                  'Fewer repeats in the step',
                  'minus',
                  locked || cell.tie || cell.hits.length < 2,
                  () => apply(editor.repeat(selected, cell.hits.length - 1)),
                )}
                <output title="How many times the note plays in its step">
                  ×{cell.tie || !note ? 0 : cell.hits.length}
                </output>
                {tool(
                  'More repeats in the step',
                  'plus',
                  locked || !note || cell.tie || cell.hits.length >= MAX_REPEATS,
                  () => apply(editor.repeat(selected, cell.hits.length + 1)),
                )}
              </div>
            </div>
          )}
          <div className="step-all acid-octave">
            <span>Octave</span>
            <div className="button-group">
              {tool('Octave down', 'minus', locked || !inRange(-12), () => moveOctave(-12))}
              <output title="The first key">{pitchName(octave)}</output>
              {tool('Octave up', 'plus', locked || !inRange(12), () => moveOctave(12))}
            </div>
          </div>
          <button
            type="button"
            className="accent-button"
            aria-pressed={advance}
            title="A key also selects the next step, for writing a line in one go"
            onClick={() => setAdvance(!advance)}
          >
            Auto next
          </button>
        </div>
        <div className="step-row">
          <div className="step-heading acid-range">
            Keys
            <small>
              {pitchName(octave)} to {pitchName(octave + octaves * 12)}
            </small>
          </div>
          <div
            className="acid-keys"
            role="group"
            aria-label="Keys"
            style={{ '--white-keys': octaves * 7 + 1 } as CSSProperties}
          >
            {keysOf(octaves).map(({ offset, black, at }) => {
              const pitch = octave + offset;
              return (
                <button
                  key={offset}
                  type="button"
                  data-black={black || undefined}
                  style={{ '--at': at } as CSSProperties}
                  aria-label={pitchName(pitch)}
                  aria-pressed={!!note && !cell.tie && note.pitch === pitch}
                  disabled={locked}
                  onClick={() => play(pitch)}
                >
                  {!black &&
                    (offset % 12 || octaves === 1 ? PITCH_NAMES[offset % 12] : pitchName(pitch))}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
