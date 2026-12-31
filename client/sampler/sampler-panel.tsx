import { useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { AudioAsset, ProjectTrack } from '../../shared/project.js';
import {
  FIRST_LOOP,
  LOOP_PPQ,
  loopBpm,
  loopName,
  MAX_LOOPS,
  MAX_SLICE_LEVEL,
  resizedLoop,
  SLICE_PITCH_RANGE,
  slicePitch,
  trackLoops,
} from '../../shared/sampler.js';
import type { SamplerLoop, SamplerSlice, SliceSource } from '../../shared/sampler.js';
import type { AudioTracks } from '../audio-track/use-audio-tracks.js';
import { Dropdown } from '../dropdown.js';
import { editorId, pitchName } from '../editor-controls.js';
import { Knob } from '../knob.js';
import { formatDecibels } from '../level-meter.js';
import { RackGroup } from '../rack/rack-group.js';
import { cutLoop, LOOP_FILE_ACCEPT } from './loop-file.js';

/** The width of the waveform in cells of the rack and in columns of its outline */
const CELLS = 6;
const COLUMNS = 180;
const BEATS = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64];
const SOURCES: readonly { value: SliceSource; label: string }[] = [
  { value: 'file', label: 'As in the file' },
  { value: 'transients', label: 'At the hits' },
  { value: '1/4', label: 'Every 1/4' },
  { value: '1/8', label: 'Every 1/8' },
  { value: '1/16', label: 'Every 1/16' },
];

const signed = (value: number) => `${value > 0 ? '+' : ''}${value}`;

/** The outline of a loop as one closed shape around the middle of a box of 2 by COLUMNS */
export function outlinePath(peaks: readonly number[]) {
  const side = (sign: 1 | -1) =>
    peaks.map(
      (peak, x) => `${x + 0.5} ${(1 - sign * Math.max(0.01, Math.min(1, peak))).toFixed(3)}`,
    );
  return `M${side(1).join('L')}L${side(-1).reverse().join('L')}Z`;
}

/**
 * The loops of a slice sampler, before the controls of its engine: the waveform of the chosen one
 * with its slices, the list of loops, how the loop is cut, the pitch, level and pan of the chosen
 * slice, and the import of a file.
 */
export function SamplerPanel({
  track,
  assets,
  audio,
  preview,
  commit,
  toPattern,
  remove,
  audition,
}: {
  track: ProjectTrack;
  /** The recordings of the project */
  assets: readonly AudioAsset[] | undefined;
  audio: AudioTracks;
  /** Hear a change of the slices before it is saved */
  preview: (loopId: string, slices: readonly SamplerSlice[]) => void;
  commit: (loopId: string, loop: SamplerLoop) => void;
  /** Place a pattern that plays the loop where the song stands */
  toPattern: (loopId: string, loop: SamplerLoop) => void;
  remove: (loopId: string) => void;
  audition: (loopId: string, pitch: number) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  // Whether the file that is picked becomes a new loop or takes the place of the chosen one
  const adds = useRef(false);
  const [shown, setShown] = useState(FIRST_LOOP);
  const [chosen, setChosen] = useState(0);
  const [turned, setTurned] = useState<number>();
  const [draft, setDraft] = useState<Partial<SamplerSlice>>();
  const loops = trackLoops(track);
  const loopId = loops.has(shown) ? shown : FIRST_LOOP;
  const loop = loops.get(loopId);
  const asset = loop && assets?.find(({ id }) => id === loop.audioId);
  const buffer = loop && audio.buffers.get(loop.audioId);
  const state = loop && audio.state(loop.audioId);
  const working = audio.busy === track.id;
  const problem = audio.problem(track.id);
  const index = loop ? Math.min(chosen, loop.slices.length - 1) : 0;
  const slice = loop && { ...loop.slices[index], ...draft };

  const changed = (loop: SamplerLoop, change: Partial<SamplerSlice>) =>
    loop.slices.map((item, place) => (place === index ? { ...item, ...change } : item));
  const sliceKnob = (key: 'pitch' | 'level' | 'pan', valueOf: (position: number) => number) => ({
    disabled: !loop || track.locked,
    change: (position: number) => {
      if (!loop) return;
      setDraft({ [key]: valueOf(position) });
      preview(loopId, changed(loop, { [key]: valueOf(position) }));
    },
    commit: (position: number) => {
      setDraft(undefined);
      if (loop) commit(loopId, { ...loop, slices: changed(loop, { [key]: valueOf(position) }) });
    },
  });
  const pitchOf = (position: number) => Math.round((position * 2 - 1) * SLICE_PITCH_RANGE);

  function recut(source: SliceSource, sensitivity: number) {
    setTurned(undefined);
    if (!loop || !asset || !buffer || source === 'file') return;
    commit(loopId, cutLoop(loop, asset.sampleRate, buffer, source, sensitivity));
  }

  function show(id: string) {
    setShown(id);
    setChosen(0);
    setDraft(undefined);
    setTurned(undefined);
  }

  async function load(file: File, add = false) {
    const target = add && loop ? editorId('loop') : loopId;
    if ((await audio.importLoop(track, file, target)) && target !== loopId) show(target);
  }

  function pick(add: boolean) {
    adds.current = add;
    picker.current?.click();
  }

  const beats = loop ? loop.lengthTicks / LOOP_PPQ : 4;
  const lengths = [...new Set([...BEATS, beats])]
    .sort((a, b) => a - b)
    .map((count) => ({
      value: count,
      label: `${Number(count.toFixed(3))} ${count === 1 ? 'beat' : 'beats'}`,
    }));
  // The slices of a file may stand apart in it, so its frames tell no tempo.
  const tempo =
    loop && asset && loop.source !== 'file'
      ? `, ${loopBpm(loop, asset.sampleRate).toFixed(1)} BPM`
      : '';

  return (
    <>
      <RackGroup label={loop ? loopName(loop, assets) : 'Loop'} columns={CELLS}>
        <div
          className="sampler-loop"
          onDragOver={(event) => {
            if (!event.dataTransfer.types.includes('Files')) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = track.locked ? 'none' : 'copy';
          }}
          onDrop={(event) => {
            const [file] = event.dataTransfer.files;
            if (!file) return;
            event.preventDefault();
            if (!working) void load(file);
          }}
        >
          {loop && asset ? (
            <LoopWave
              loop={loop}
              asset={asset}
              audio={audio}
              name={track.name}
              missing={state === 'missing'}
              chosen={index}
              choose={(next) => {
                setChosen(next);
                audition(loopId, slicePitch(next));
              }}
            />
          ) : (
            <button
              type="button"
              className="sampler-empty"
              disabled={track.locked || working}
              onClick={() => pick(false)}
            >
              Import a loop or drop it here
            </button>
          )}
          <p className="sampler-status" role="status" data-problem={problem ? true : undefined}>
            {problem ||
              (working
                ? 'Reading the loop…'
                : state === 'missing'
                  ? 'The sound is not in this browser. Import the file again.'
                  : loop
                    ? `${loop.slices.length} ${loop.slices.length === 1 ? 'slice' : 'slices'} from ${pitchName(slicePitch(0))} up${tempo}. The sound stays in this browser and in the .aeon files you export.`
                    : 'REX (.rx2, .rex, .rcy), WAV or MP3, up to 2 minutes. It is not uploaded.')}
          </p>
        </div>
      </RackGroup>
      <RackGroup label="Loops" columns={4}>
        <label className="rack-option rack-select sampler-loops">
          <Dropdown<string>
            label={`Loop of ${track.name}`}
            value={loopId}
            disabled={loops.size < 2}
            options={
              loops.size
                ? [...loops].map(([id, item], place) => ({
                    value: id,
                    label: `${place + 1}. ${loopName(item, assets)}`,
                  }))
                : [{ value: FIRST_LOOP, label: 'No loop' }]
            }
            onChange={show}
          />
          <span aria-hidden="true">{loops.size > 1 ? `Loop, ${loops.size} in all` : 'Loop'}</span>
        </label>
        <label className="rack-option sampler-name">
          <input
            // Another loop, and a name that Undo brings back, start the field anew.
            key={`${loopId}/${loop ? loopName(loop, assets) : ''}`}
            aria-label={`Name of the loop of ${track.name}`}
            defaultValue={loop ? loopName(loop, assets) : ''}
            maxLength={100}
            disabled={track.locked || !loop}
            onBlur={(event) => {
              if (!loop) return;
              const before = loopName(loop, assets);
              const name = event.target.value.trim();
              if (name && name !== before) commit(loopId, { ...loop, name });
              else event.target.value = before;
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && loop)
                event.currentTarget.value = loopName(loop, assets);
              if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur();
            }}
          />
          <span aria-hidden="true">Name</span>
        </label>
        <div className="rack-option audio-import">
          <button
            type="button"
            title="Add another loop to this track from a REX, WAV or MP3 file"
            disabled={track.locked || working || !loop || loops.size >= MAX_LOOPS}
            onClick={() => pick(true)}
          >
            Add
          </button>
          <span aria-hidden="true">Loop</span>
        </div>
        <div className="rack-option audio-import">
          <button
            type="button"
            title="Remove this loop from the track"
            disabled={track.locked || working || !loop}
            onClick={() => remove(loopId)}
          >
            Remove
          </button>
          <span aria-hidden="true">Loop</span>
        </div>
      </RackGroup>
      <RackGroup label="Slices" columns={3}>
        <label className="rack-option rack-select sampler-wide">
          <Dropdown<SliceSource>
            label={`Slices of ${track.name}`}
            value={loop?.source ?? 'transients'}
            disabled={track.locked || !buffer}
            options={SOURCES.filter(({ value }) => value !== 'file' || loop?.source === 'file')}
            onChange={(source) => recut(source, loop?.sensitivity ?? 0)}
          />
          <span aria-hidden="true">Cut</span>
        </label>
        <Knob
          label="Sensitivity"
          value={turned ?? loop?.sensitivity ?? 0}
          format={(value) => `${Math.round(value * 100)}%`}
          brief
          disabled={track.locked || !buffer || loop?.source !== 'transients'}
          change={setTurned}
          commit={(sensitivity) => recut('transients', sensitivity)}
        />
        <label className="rack-option rack-select sampler-wide">
          <Dropdown<number>
            label={`Length of the loop of ${track.name}`}
            value={beats}
            disabled={track.locked || !loop}
            options={lengths}
            onChange={(count) =>
              loop && commit(loopId, resizedLoop(loop, Math.round(count * LOOP_PPQ)))
            }
          />
          <span aria-hidden="true">Length</span>
        </label>
      </RackGroup>
      <RackGroup label={loop ? `Slice ${index + 1}` : 'Slice'} columns={3}>
        <Knob
          label="Pitch"
          value={((slice?.pitch ?? 0) / SLICE_PITCH_RANGE + 1) / 2}
          format={(position) => `${signed(pitchOf(position))} st`}
          initial={0.5}
          brief
          {...sliceKnob('pitch', pitchOf)}
        />
        <Knob
          label="Level"
          value={(slice?.level ?? 1) / MAX_SLICE_LEVEL}
          format={(position) => formatDecibels(position * MAX_SLICE_LEVEL)}
          initial={1 / MAX_SLICE_LEVEL}
          brief
          {...sliceKnob('level', (position) => position * MAX_SLICE_LEVEL)}
        />
        <Knob
          label="Pan"
          min={-1}
          value={slice?.pan ?? 0}
          format={(pan) =>
            Math.round(pan * 100) === 0
              ? 'Center'
              : `${pan < 0 ? 'L' : 'R'}${Math.round(Math.abs(pan) * 100)}`
          }
          initial={0}
          brief
          {...sliceKnob('pan', (position) => position)}
        />
      </RackGroup>
      <RackGroup label="File" columns={2}>
        <div className="rack-option audio-import">
          <input
            ref={picker}
            type="file"
            hidden
            accept={LOOP_FILE_ACCEPT}
            onChange={(event) => {
              const [file] = event.currentTarget.files ?? [];
              event.currentTarget.value = '';
              if (file) void load(file, adds.current);
            }}
          />
          <button
            type="button"
            title={
              loop
                ? 'Load a REX, WAV or MP3 file in place of this loop'
                : 'Load a REX, WAV or MP3 file'
            }
            disabled={track.locked || working}
            onClick={() => pick(false)}
          >
            {loop ? 'Replace' : 'Import'}
          </button>
          <span aria-hidden="true">Loop</span>
        </div>
        <div className="rack-option audio-import">
          <button
            type="button"
            title="Place a pattern that plays the loop at the bar of the play marker"
            disabled={track.locked || !loop}
            onClick={() => loop && toPattern(loopId, loop)}
          >
            To track
          </button>
          <span aria-hidden="true">Pattern</span>
        </div>
      </RackGroup>
    </>
  );
}

function LoopWave({
  loop,
  asset,
  audio,
  name,
  missing,
  chosen,
  choose,
}: {
  loop: SamplerLoop;
  asset: AudioAsset;
  audio: AudioTracks;
  name: string;
  missing: boolean;
  chosen: number;
  choose: (index: number) => void;
}) {
  const buttons = useRef(new Map<number, HTMLButtonElement>());
  const { outline } = audio;
  const path = useMemo(
    () => outlinePath(outline(asset, loop.start, loop.start + loop.frames, COLUMNS)),
    [outline, asset, loop.start, loop.frames],
  );
  function step(event: KeyboardEvent) {
    const last = loop.slices.length - 1;
    const to = {
      ArrowLeft: Math.max(0, chosen - 1),
      ArrowRight: Math.min(last, chosen + 1),
      Home: 0,
      End: last,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    choose(to);
    buttons.current.get(to)?.focus();
  }
  const share = (frames: number) => `${(frames / loop.frames) * 100}%`;
  return (
    <div
      className="sampler-wave"
      role="group"
      aria-label={`Slices of ${name}`}
      data-missing={missing || undefined}
      onKeyDown={step}
    >
      <svg viewBox={`0 0 ${COLUMNS} 2`} preserveAspectRatio="none" aria-hidden="true">
        <path d={path} />
      </svg>
      {loop.slices.map((slice, index) => (
        <button
          key={index}
          ref={(element) => {
            if (element) buttons.current.set(index, element);
            else buttons.current.delete(index);
          }}
          type="button"
          // One stop for the Tab key. The arrow keys move between the slices.
          tabIndex={index === chosen ? 0 : -1}
          aria-pressed={index === chosen}
          aria-label={`Slice ${index + 1}, ${pitchName(slicePitch(index))}`}
          title={`Slice ${index + 1} · ${pitchName(slicePitch(index))}`}
          data-silent={slice.level === 0 || undefined}
          style={{ left: share(slice.start - loop.start), width: share(slice.frames) }}
          onClick={() => choose(index)}
        />
      ))}
    </div>
  );
}
