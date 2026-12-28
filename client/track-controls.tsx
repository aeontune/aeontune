import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { Project, ProjectTrack, TrackEditor, Workflow } from '../shared/project.js';
import { editorId } from './editor-controls.js';
import type { EditProject } from './editor-controls.js';
import { defaultPreset, presets } from './instruments.js';

const PATTERN_COLORS = [34, 207, 159, 273, 353, 57, 188, 306, 12, 226, 130, 324, 76, 254, 172, 43];

export const patternColor = (number: number) =>
  `hsl(${PATTERN_COLORS[(number - 1) % PATTERN_COLORS.length]} 52% ${80 - Math.min(28, Math.floor((number - 1) / PATTERN_COLORS.length) * 7)}%)`;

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

export function TrackName({ track, edit }: { track: ProjectTrack; edit: EditProject }) {
  const [editing, setEditing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editing) {
      input.current?.focus();
      input.current?.select();
    }
  }, [editing]);
  return editing && !track.locked ? (
    <input
      ref={input}
      aria-label="Track name"
      defaultValue={track.name}
      maxLength={100}
      onBlur={(event) => {
        const name = event.target.value.trim();
        if (name && name !== track.name) edit({ type: 'rename-track', trackId: track.id, name });
        setEditing(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          event.currentTarget.blur();
        }
        if (event.key === 'Escape') setEditing(false);
      }}
    />
  ) : (
    <button
      className="track-name"
      type="button"
      disabled={track.locked}
      onClick={() => setEditing(true)}
    >
      {track.name}
      {track.locked && ' · Locked'}
    </button>
  );
}

export function TrackSound({ track, edit }: { track: ProjectTrack; edit: EditProject }) {
  return (
    <select
      aria-label={track.name + ' sound'}
      disabled={track.locked}
      value={
        track.channel === 9
          ? track.presetId === 'tr-909'
            ? 'tr-909'
            : track.presetId === 'tr-808'
              ? 'tr-808'
              : 'kit'
          : defaultPreset(track.role, track.presetId)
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
          <option value="kit">Project kit</option>
          <option value="tr-808">TR-808</option>
          <option value="tr-909">TR-909</option>
        </>
      ) : (
        Object.entries(presets).map(([id, sound]) => (
          <option key={id} value={id}>
            {sound.label}
          </option>
        ))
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
    const channel = sound.startsWith('tr-')
      ? 9
      : (Array.from({ length: 16 }, (_, index) => index).find(
          (index) => index !== 9 && !project.tracks.some((track) => track.channel === index),
        ) ?? 0);
    const track: ProjectTrack = {
      id: editorId('track'),
      name:
        String(data.get('name')).trim() ||
        (channel === 9 ? 'Drums' : presets[sound as keyof typeof presets].label),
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
              <option value="tr-808">TR-808 drums</option>
              <option value="tr-909">TR-909 drums</option>
              {Object.entries(presets).map(([id, sound]) => (
                <option key={id} value={id}>
                  {sound.label}
                </option>
              ))}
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
