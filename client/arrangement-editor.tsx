import { useState } from 'react';
import type { FormEvent } from 'react';
import type { Clip, Pattern, Project, ProjectTrack } from '../shared/project.js';
import { barPosition, editorId, PageButtons, readNumber } from './editor-controls.js';
import type { EditProject } from './editor-controls.js';
import { TimingFields, useEditorTiming } from './editor-timing.js';

const BARS_PER_PAGE = 8;
const TRACKS_PER_PAGE = 8;

function layout<T extends { startTick: number; durationTicks: number }>(
  items: readonly T[],
  from: number,
  size: number,
) {
  const lines: { end: number; items: { item: T; style: { left: string; width: string } }[] }[] = [];
  for (const item of [...items].sort((a, b) => a.startTick - b.startTick).slice(0, 32)) {
    const left = Math.max(item.startTick, from);
    const end = Math.min(item.startTick + item.durationTicks, from + size);
    const style = {
      left: `${((left - from) / size) * 100}%`,
      width: `${((end - left) / size) * 100}%`,
    };
    const previous = lines.find((line) => line.end <= left);
    if (previous) {
      previous.end = end;
      previous.items.push({ item, style });
    } else {
      lines.push({ end, items: [{ item, style }] });
    }
  }
  return lines;
}

function Timeline({
  project,
  clipId,
  select,
}: {
  project: Project;
  clipId: string | undefined;
  select: (clipId: string, trackId?: string) => void;
}) {
  const [barPage, setBarPage] = useState(0);
  const [trackPage, setTrackPage] = useState(0);
  const windowSize = project.ppq * 4 * BARS_PER_PAGE;
  const barPages = Math.ceil(project.durationTicks / windowSize);
  const trackPages = Math.max(1, Math.ceil(project.tracks.length / TRACKS_PER_PAGE));
  const page = Math.min(barPage, barPages - 1);
  const tracksPage = Math.min(trackPage, trackPages - 1);
  const from = page * windowSize;
  const tracks = project.tracks.slice(
    tracksPage * TRACKS_PER_PAGE,
    (tracksPage + 1) * TRACKS_PER_PAGE,
  );
  const lanes = new Map(tracks.map(({ id }) => [id, [] as Clip[]]));
  const patternIndexes = new Map(
    project.patterns.map(({ id, notes }, index) => [
      id,
      { number: index + 1, notes: notes.length },
    ]),
  );
  const inWindow = ({ startTick, durationTicks }: { startTick: number; durationTicks: number }) =>
    startTick < from + windowSize && startTick + durationTicks > from;
  const sections = layout(project.sections.filter(inWindow), from, windowSize);
  for (const clip of project.clips) {
    if (inWindow(clip)) {
      lanes.get(clip.trackId)?.push(clip);
    }
  }

  return (
    <>
      <div className="editor-actions">
        <PageButtons index={page} count={barPages} label="Timeline page" onChange={setBarPage} />
        {trackPages > 1 && (
          <PageButtons
            index={tracksPage}
            count={trackPages}
            label="Track page"
            onChange={setTrackPage}
          />
        )}
      </div>
      <div className="editor-scroll" tabIndex={0} role="region" aria-label="Arrangement timeline">
        <div className="arrangement-lanes">
          <div className="lane-row">
            <span className="lane-label">Track</span>
            <div className="lane-ruler">
              {Array.from({ length: BARS_PER_PAGE }, (_, i) => (
                <span key={i}>{page * BARS_PER_PAGE + i + 1}</span>
              ))}
            </div>
          </div>
          {sections.length > 0 && (
            <div className="lane-row">
              <span className="lane-label">Sections</span>
              <div className="lane-clips">
                {sections.map(({ items }, index) => (
                  <div className="lane-line" key={index}>
                    {items.map(({ item, style }) => (
                      <span className="lane-section" title={item.label} style={style} key={item.id}>
                        {item.label}
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          )}
          {tracks.map((track) => {
            const visible = lanes.get(track.id)!;
            return (
              <div className="lane-row" key={track.id}>
                <span className="lane-label">
                  {track.name}
                  {track.locked && ' · Locked'}
                </span>
                <div className="lane-clips">
                  {layout(visible, from, windowSize).map(({ items }, index) => (
                    <div className="lane-line" key={index}>
                      {items.map(({ item, style }) => (
                        <button
                          key={item.id}
                          type="button"
                          className="lane-clip"
                          data-track-kind={track.channel === 9 ? 'drums' : 'melody'}
                          style={style}
                          aria-pressed={clipId === item.id}
                          aria-label={`Select ${track.name} clip at ${barPosition(item.startTick, project.ppq)}`}
                          onClick={() => select(item.id)}
                        >
                          Pattern {patternIndexes.get(item.patternId)?.number} ·{' '}
                          {patternIndexes.get(item.patternId)?.notes} notes
                        </button>
                      ))}
                    </div>
                  ))}
                  {visible.length > 32 && (
                    <small className="lane-overflow">
                      Use the clip selector for the remaining clips.
                    </small>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}

function AddTrack({ edit }: { edit: EditProject }) {
  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const channel = readNumber(data, 'channel') - 1;
    const track: ProjectTrack = {
      id: editorId('track'),
      name: String(data.get('name')).trim(),
      kind: 'midi',
      channel,
      role: channel === 9 ? 'drums' : 'instrument',
      presetId: null,
      muted: false,
      solo: false,
      gain: 1,
      pan: 0,
      locked: false,
    };
    if (edit({ type: 'add-track', track })) form.reset();
  }

  return (
    <details className="editor-panel">
      <summary>Add a track</summary>
      <form className="editor-form" onSubmit={add}>
        <div className="fields">
          <label>
            Track name
            <input name="name" required maxLength={100} />
          </label>
          <label>
            MIDI channel
            <input name="channel" type="number" required min={1} max={16} defaultValue={1} />
          </label>
        </div>
        <button type="submit">Add track</button>
      </form>
    </details>
  );
}

function ClipForm({
  project,
  clip,
  trackId,
  edit,
  select,
}: {
  project: Project;
  clip?: Clip;
  trackId: string;
  edit: EditProject;
  select: (clipId: string, trackId?: string) => void;
}) {
  const [patternId, setPatternId] = useState(clip?.patternId ?? '');
  const timing = useEditorTiming(
    clip?.startTick ?? 0,
    clip?.durationTicks ?? Math.min(project.ppq * 4, project.durationTicks),
    project.ppq,
  );
  const selectedPattern = project.patterns.find(({ id }) => id === patternId);
  const protectedClip =
    !!clip &&
    (project.tracks.some(({ id, locked }) => id === clip.trackId && locked) ||
      selectedPattern?.notes.some(({ locked }) => locked));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const placement = {
      trackId: String(data.get('track')),
      startTick: timing.startTick,
      durationTicks: timing.durationTicks,
      transpose: readNumber(data, 'transpose'),
      repeat: data.has('repeat'),
    };
    if (clip) {
      edit({ type: 'update-clip', clipId: clip.id, placement });
      return;
    }
    const pattern: Pattern | undefined = patternId
      ? undefined
      : {
          id: editorId('pattern'),
          lengthTicks: placement.durationTicks,
          notes: [],
        };
    const next = { ...placement, id: editorId('clip'), patternId: pattern?.id ?? patternId };
    if (edit({ type: 'add-clip', clip: next, pattern })) select(next.id, next.trackId);
  }

  return (
    <form className="editor-form" onSubmit={submit}>
      <fieldset disabled={protectedClip}>
        <legend>{clip ? 'Selected clip' : 'Place a clip'}</legend>
        <div className="fields">
          <label>
            Destination track
            <select name="track" defaultValue={clip?.trackId ?? trackId} required>
              <option value="" disabled>
                Select an unlocked track
              </option>
              {project.tracks.map((track) => (
                <option key={track.id} value={track.id} disabled={track.locked}>
                  {track.name}
                </option>
              ))}
            </select>
          </label>
          {!clip && (
            <label>
              Pattern to place
              <select
                value={patternId}
                onChange={(event) => {
                  const next = event.target.value;
                  setPatternId(next);
                  const pattern = project.patterns.find(({ id }) => id === next);
                  if (pattern)
                    timing.setDurationTicks(Math.min(pattern.lengthTicks, project.durationTicks));
                }}
              >
                <option value="">New empty pattern</option>
                {project.patterns.map((pattern, index) => (
                  <option key={pattern.id} value={pattern.id}>
                    Pattern {index + 1} ({pattern.notes.length} notes)
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Transpose (semitones)
            <input
              name="transpose"
              type="number"
              required
              min={-127}
              max={127}
              defaultValue={clip?.transpose ?? 0}
            />
          </label>
          <label className="editor-checkbox">
            <input type="checkbox" name="repeat" defaultChecked={clip?.repeat} /> Repeat pattern
          </label>
        </div>
        <TimingFields timing={timing} limit={project.durationTicks} />
        {clip && (
          <div
            className="editor-actions editor-nudges"
            role="group"
            aria-label="Move clip by one bar"
          >
            {[-1, 1].map((direction) => {
              const start = timing.startTick + direction * project.ppq * 4;
              return (
                <button
                  key={direction}
                  type="button"
                  className="editor-secondary"
                  disabled={!(start >= 0 && start + timing.durationTicks <= project.durationTicks)}
                  onClick={() => timing.setStartTicks(start)}
                >
                  {direction < 0 ? 'Earlier by one bar' : 'Later by one bar'}
                </button>
              );
            })}
          </div>
        )}
        <div className="editor-actions">
          <button type="submit">{clip ? 'Update clip' : 'Place clip'}</button>
          {clip && (
            <button
              type="button"
              onClick={() => {
                if (
                  window.confirm(
                    'Remove this clip from the arrangement? Its pattern stays available.',
                  )
                ) {
                  edit({ type: 'delete-clip', clipId: clip.id });
                }
              }}
            >
              Remove clip
            </button>
          )}
        </div>
      </fieldset>
      {protectedClip && (
        <p>Unlock the track and its protected notes to move, resize or remove this clip.</p>
      )}
    </form>
  );
}

export function ArrangementEditor({
  project,
  clip,
  trackId,
  edit,
  select,
  openNotes,
  editLabel,
}: {
  project: Project;
  clip?: Clip;
  trackId: string;
  edit: EditProject;
  select: (clipId: string, trackId?: string) => void;
  openNotes: () => void;
  editLabel: string;
}) {
  return (
    <div className="editor-stack">
      <p>
        Select a clip on the timeline, then open its note editor. Chords shows the song’s
        progression.
      </p>
      {clip && (
        <button type="button" onClick={openNotes}>
          {editLabel}
        </button>
      )}
      <Timeline project={project} clipId={clip?.id} select={select} />
      {project.tracks.length > 0 && (
        <>
          <p>Placing an existing pattern creates a shared clip.</p>
          <div className="editor-panel">
            <ClipForm
              key={`new-${trackId}`}
              project={project}
              trackId={trackId}
              edit={edit}
              select={select}
            />
          </div>
          {clip && (
            <div className="editor-panel editor-stack">
              <ClipForm
                key={`${clip.id}-${project.revisionId}`}
                project={project}
                clip={clip}
                trackId={trackId}
                edit={edit}
                select={select}
              />
            </div>
          )}
        </>
      )}
      <AddTrack edit={edit} />
    </div>
  );
}
