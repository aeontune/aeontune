import { isKitId, kitId, KITS, trackKit } from './drum-kit.js';
import { engineOf, engines } from './engines/registry.js';
import { AUDIO_PRESET_ID, playsInSteps } from '../shared/project.js';
import type {
  Project,
  ProjectGroup,
  ProjectTrack,
  TrackEditor,
  Workflow,
} from '../shared/project.js';
import { canJoin } from '../shared/track-groups.js';
import { editorId } from './editor-controls.js';
import type { EditProject } from './editor-controls.js';
import { emptyTrack, freeChannel, trackKindOf } from '../shared/project-edits.js';
import { defaultPreset, presets } from './instruments.js';
import { isMidiTrack, MIDI_INSTRUMENT_ID } from '../shared/midi-instrument.js';
import { Dropdown } from './dropdown.js';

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
      : playsInSteps(track.presetId)
        ? 'mono'
        : track.role === 'chords'
          ? 'chords'
          : 'piano')
  );
}

/** The name of a track or a group among its settings. Enter or leaving the field saves it. */
export function NameField({
  name: current,
  disabled,
  save,
}: {
  name: string;
  disabled?: boolean;
  save: (name: string) => void;
}) {
  return (
    <input
      className="track-rename"
      aria-label={`Name of ${current}`}
      defaultValue={current}
      maxLength={100}
      disabled={disabled}
      onBlur={(event) => {
        const name = event.target.value.trim();
        if (name && name !== current) save(name);
        else event.target.value = current;
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
        if (event.key === 'Escape') {
          event.currentTarget.value = current;
          event.currentTarget.blur();
        }
      }}
    />
  );
}

const NO_GROUP = '';
const NEW_GROUP = 'new';

/** The group that a track plays through, or a new one that starts with this track */
export function TrackGroup({
  project,
  track,
  edit,
}: {
  project: Project;
  track: ProjectTrack;
  edit: EditProject;
}) {
  const groups = project.groups ?? [];
  return (
    <Dropdown<string>
      className="track-editor-select"
      label={`Group of ${track.name}`}
      disabled={track.locked}
      value={track.groupId ?? NO_GROUP}
      options={[
        { value: NO_GROUP, label: 'No group' },
        // A compressor of the track must not listen to its own group.
        ...groups
          .filter(({ id }) => id === track.groupId || canJoin(project, track.id, id))
          .map(({ id, name }) => ({ value: id, label: name })),
        { value: NEW_GROUP, label: 'New group' },
      ]}
      onChange={(value) => {
        if (value === NEW_GROUP)
          edit({ type: 'add-group', group: newGroup(project), trackIds: [track.id] });
        else edit({ type: 'set-track-group', trackId: track.id, groupId: value || undefined });
      }}
    />
  );
}

/** A group that changes nothing until its channel is turned */
export function newGroup(project: Project): ProjectGroup {
  const names = new Set(project.groups?.map(({ name }) => name));
  let number = names.size + 1;
  while (names.has(`Group ${number}`)) number++;
  return {
    id: editorId('group'),
    name: `Group ${number}`,
    muted: false,
    solo: false,
    gain: 1,
    pan: 0,
  };
}

/** The synth engines, then the simple sounds */
const melodicSounds = () => [
  ...engines.map(({ id, label }) => ({ value: id, label })),
  ...Object.entries(presets).map(([id, sound]) => ({ value: id, label: sound.label })),
];

const WORKFLOWS: readonly { value: Workflow; label: string }[] = [
  { value: 'pattern', label: 'Patterns' },
  { value: 'timeline', label: 'Timeline' },
];

export { emptyTrack };

/** A track that the user then gives its sound and its other choices */
export function newTrack(project: Project): ProjectTrack {
  const names = new Set(project.tracks.map(({ name }) => name));
  let number = project.tracks.length + 1;
  while (names.has(`Track ${number}`)) number++;
  return {
    id: editorId('track'),
    name: `Track ${number}`,
    kind: 'midi',
    channel: freeChannel(project),
    role: 'instrument',
    editor: 'piano',
    presetId: engines[0].id,
    workflow: 'timeline',
    muted: false,
    solo: false,
    gain: 1,
    pan: 0,
    locked: false,
  };
}

const AUDIO_SOUND = { value: AUDIO_PRESET_ID as string, label: 'Audio' };

export function TrackSound({
  track,
  edit,
  label = track.name + ' sound',
  empty = false,
}: {
  track: ProjectTrack;
  edit: EditProject;
  label?: string;
  /** A track without patterns or recordings lists every kind of sound alike */
  empty?: boolean;
}) {
  const kind = trackKindOf(track);
  const kits = KITS.map((kit) => ({
    value: kitId(kit) as string,
    label: empty ? `${kit} drums` : (kit as string),
  }));
  return (
    <Dropdown<string>
      label={label ?? `${track.name} sound`}
      disabled={track.locked}
      value={
        kind === 'audio'
          ? AUDIO_PRESET_ID
          : isMidiTrack(track)
            ? MIDI_INSTRUMENT_ID
            : kind === 'drums'
              ? kitId(trackKit(track))
              : (engineOf(track.presetId)?.id ?? defaultPreset(track.presetId))
      }
      options={
        empty
          ? // MIDI stays on the kind that the track has. Audio plays recordings in place of notes.
            [...kits, ...melodicSounds(), AUDIO_SOUND]
          : kind === 'audio'
            ? [AUDIO_SOUND]
            : kind === 'drums'
              ? // External gear in place of a drum machine. Melodic tracks list it as an engine.
                [...kits, { value: MIDI_INSTRUMENT_ID, label: 'MIDI' }]
              : melodicSounds()
      }
      onChange={(presetId) =>
        edit({
          type: 'set-track-sound',
          trackId: track.id,
          presetId,
          ...(empty && {
            kind:
              presetId === AUDIO_PRESET_ID
                ? 'audio'
                : presetId === MIDI_INSTRUMENT_ID
                  ? kind === 'drums'
                    ? 'drums'
                    : 'notes'
                  : isKitId(presetId)
                    ? 'drums'
                    : 'notes',
          }),
        })
      }
    />
  );
}

export function TrackWorkflow({ track, edit }: { track: ProjectTrack; edit: EditProject }) {
  return (
    <Dropdown
      className="track-editor-select"
      label={track.name + ' workflow'}
      disabled={track.locked}
      value={track.workflow ?? 'timeline'}
      options={WORKFLOWS}
      onChange={(workflow) => edit({ type: 'set-track-workflow', trackId: track.id, workflow })}
    />
  );
}
