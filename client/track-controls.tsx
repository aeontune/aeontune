import { isKitId, kitId, KITS, trackKit } from './drum-kit.js';
import { engineOf, engines } from './engines/registry.js';
import { useEffect, useRef } from 'react';
import type { FormEvent } from 'react';
import type { Project, ProjectTrack, TrackEditor, Workflow } from '../shared/project.js';
import { editorId } from './editor-controls.js';
import type { EditProject } from './editor-controls.js';
import { defaultPreset, presets } from './instruments.js';
import { isMidiTrack, MIDI_INSTRUMENT_ID } from '../shared/midi-instrument.js';

/** Names and hues in the order of the color numbers that a project stores */
const TRACK_COLORS = [
  ['Orange', 28],
  ['Blue', 210],
  ['Green', 135],
  ['Violet', 268],
  ['Yellow', 50],
  ['Red', 355],
  ['Turquoise', 178],
  ['Pink', 322],
  ['Lime', 85],
  ['Sky', 194],
  ['Indigo', 238],
  ['Magenta', 295],
] as const;

const colorNumber = (project: Project, track: ProjectTrack) =>
  track.color ?? Math.max(0, project.tracks.indexOf(track)) % TRACK_COLORS.length;
const shade = (color: number, step: number) =>
  `hsl(${TRACK_COLORS[color][1]} 68% ${76 - step * 6}%)`;

export const trackColor = (project: Project, track: ProjectTrack) =>
  shade(colorNumber(project, track), 0);
/** The color of the track, in one of four shades that tell neighbouring patterns apart */
export const patternColor = (project: Project, track: ProjectTrack, number: number) =>
  shade(colorNumber(project, track), (number - 1) % 4);

export function TrackColor({
  project,
  track,
  edit,
}: {
  project: Project;
  track: ProjectTrack;
  edit: EditProject;
}) {
  const current = colorNumber(project, track);
  return (
    <div className="track-colors" role="group" aria-label={`Color of ${track.name}`}>
      {TRACK_COLORS.map(([name], color) => (
        <button
          key={name}
          type="button"
          aria-label={name}
          title={name}
          aria-pressed={color === current}
          disabled={track.locked}
          style={{ background: shade(color, 0) }}
          onClick={() => {
            if (color !== track.color) edit({ type: 'set-track-color', trackId: track.id, color });
          }}
        />
      ))}
    </div>
  );
}

export function trackEditor(track: ProjectTrack): TrackEditor {
  return (
    track.editor ??
    (track.channel === 9
      ? 'drums'
      : track.presetId === 'acid'
        ? 'mono'
        : track.role === 'chords'
          ? 'chords'
          : 'piano')
  );
}

/** The name of a track among its settings. Enter or leaving the field saves it. */
export function TrackName({ track, edit }: { track: ProjectTrack; edit: EditProject }) {
  return (
    <input
      className="track-rename"
      aria-label={`Name of ${track.name}`}
      defaultValue={track.name}
      maxLength={100}
      disabled={track.locked}
      onBlur={(event) => {
        const name = event.target.value.trim();
        if (name && name !== track.name) edit({ type: 'rename-track', trackId: track.id, name });
        else event.target.value = track.name;
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
        if (event.key === 'Escape') {
          event.currentTarget.value = track.name;
          event.currentTarget.blur();
        }
      }}
    />
  );
}

/** The synth engines, then the simple sounds */
function MelodicSounds() {
  return (
    <>
      {engines.map(({ id, label }) => (
        <option key={id} value={id}>
          {label}
        </option>
      ))}
      {Object.entries(presets).map(([id, sound]) => (
        <option key={id} value={id}>
          {sound.label}
        </option>
      ))}
    </>
  );
}

export function TrackSound({
  track,
  edit,
  label = track.name + ' sound',
}: {
  track: ProjectTrack;
  edit: EditProject;
  label?: string;
}) {
  return (
    <select
      aria-label={label}
      disabled={track.locked}
      value={
        isMidiTrack(track)
          ? MIDI_INSTRUMENT_ID
          : track.channel === 9
            ? kitId(trackKit(track))
            : (engineOf(track.presetId)?.id ?? defaultPreset(track.role, track.presetId))
      }
      onChange={(event) =>
        edit({
          type: 'set-track-sound',
          trackId: track.id,
          presetId: event.target.value,
        })
      }
    >
      {track.channel === 9 ? (
        <>
          {KITS.map((kit) => (
            <option key={kit} value={kitId(kit)}>
              {kit}
            </option>
          ))}
          {/* External gear in place of a drum machine. Melodic tracks list it as an engine. */}
          <option value={MIDI_INSTRUMENT_ID}>MIDI</option>
        </>
      ) : (
        <MelodicSounds />
      )}
    </select>
  );
}

export function TrackWorkflow({ track, edit }: { track: ProjectTrack; edit: EditProject }) {
  return (
    <select
      className="track-editor-select"
      aria-label={track.name + ' workflow'}
      disabled={track.locked}
      value={track.workflow ?? 'timeline'}
      onChange={(event) =>
        edit({
          type: 'set-track-workflow',
          trackId: track.id,
          workflow: event.target.value as Workflow,
        })
      }
    >
      <option value="pattern">Patterns</option>
      <option value="timeline">Timeline</option>
    </select>
  );
}

export function AddTrack({
  project,
  edit,
  close,
}: {
  project: Project;
  edit: EditProject;
  close: () => void;
}) {
  const nameInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    nameInput.current?.focus();
  }, []);
  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const sound = String(data.get('sound'));
    const channel = isKitId(sound)
      ? 9
      : (Array.from({ length: 16 }, (_, index) => index).find(
          (index) => index !== 9 && !project.tracks.some((track) => track.channel === index),
        ) ?? 0);
    const track: ProjectTrack = {
      id: editorId('track'),
      name:
        String(data.get('name')).trim() ||
        (channel === 9
          ? 'Drums'
          : (engineOf(sound)?.label ?? presets[sound as keyof typeof presets].label)),
      kind: 'midi',
      channel,
      role: channel === 9 ? 'drums' : 'instrument',
      editor: channel === 9 ? 'drums' : sound === 'acid' ? 'mono' : 'piano',
      presetId: sound,
      workflow: data.get('workflow') === 'pattern' ? 'pattern' : 'timeline',
      muted: false,
      solo: false,
      gain: 1,
      pan: 0,
      locked: false,
    };
    if (edit({ type: 'add-track', track })) close();
  }

  return (
    <div className="editor-panel add-track-panel">
      <form className="editor-form" onSubmit={add}>
        <div className="fields">
          <label>
            Track name
            <input ref={nameInput} name="name" maxLength={100} placeholder="Use instrument name" />
          </label>
          <label>
            Instrument
            <select name="sound">
              {KITS.map((kit) => (
                <option key={kit} value={kitId(kit)}>
                  {kit} drums
                </option>
              ))}
              <MelodicSounds />
            </select>
          </label>
          <label>
            Workflow
            <select name="workflow">
              <option value="pattern">Patterns</option>
              <option value="timeline">Timeline</option>
            </select>
          </label>
        </div>
        <div className="editor-actions">
          <button type="submit">Add track</button>
          <button type="button" onClick={close}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}
