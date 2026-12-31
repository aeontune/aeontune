import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, PointerEvent, ReactNode } from 'react';
import type { InstrumentPatch } from '../../shared/instrument-patch.js';
import type { TrackMix } from '../../shared/project-edits.js';
import type { DrumShapes } from '../../shared/drum-shapes.js';
import type { DrumLevels, Project, ProjectTrack } from '../../shared/project.js';
import { DEFAULT_TB303 } from '../../shared/tb303-settings.js';
import type { Tb303Settings } from '../../shared/tb303-settings.js';
import type { Lanes } from '../automation-lanes.js';
import { kitId, trackKit } from '../drum-kit.js';
import { DrumPanel } from '../drum-levels.js';
import type { EditProject } from '../editor-controls.js';
import { Icon } from '../icons.js';
import { presets } from '../instruments.js';
import type { Channel } from '../preview.js';
import { emptyTrack, trackColor, TrackSound } from '../track-controls.js';
import { foldInstrument } from '../workspace-layout.js';
import { setWorkspaceSizes, useWorkspaceSize } from '../workspace-sizes.js';
import { InstrumentBadge } from './badge.js';
import { EnginePanel, ProgramBar, ProgramList } from './engine-panel.js';
import { dropPlace } from './reorder.js';
import { isDark, skinOf, SKINS, skinStyle } from './skins.js';
import { Tb303Panel } from './sound-panels.js';
import { MIDI_INSTRUMENT_ID } from '../../shared/midi-instrument.js';
import { SAMPLER_ID } from '../../shared/sampler.js';
import { MidiPanel } from '../midi-io/midi-panel.js';

/** What the rack needs from playback to preview a control and to save it as one edit */
export interface RackSounds {
  preview: (track: ProjectTrack, patch: Partial<Channel>) => void;
  commitMix: (track: ProjectTrack, mix: Partial<TrackMix>) => void;
  commitTb303: (track: ProjectTrack, settings: Tb303Settings) => void;
  commitPatch: (track: ProjectTrack, patch: InstrumentPatch) => void;
  commitDrumLevels: (track: ProjectTrack, levels: DrumLevels) => void;
  commitDrumShapes: (track: ProjectTrack, shapes: DrumShapes) => void;
}

/** Which panel a track gets */
export function moduleKind(track: ProjectTrack, channel: Channel) {
  if (track.kind === 'audio') return 'audio';
  // MIDI has a panel of its own, on a drum track too.
  if (channel.engine?.engine.id === MIDI_INSTRUMENT_ID) return 'midi';
  if (track.channel === 9) return 'drums';
  if (channel.engine) return 'engine';
  return channel.preset === 'acid' ? 'tb303' : 'preset';
}

/** A track sounds unless it is muted or another track plays solo. */
export const audible = (
  channel: Pick<Channel, 'muted' | 'solo'>,
  channels: readonly Pick<Channel, 'muted' | 'solo'>[],
) => !channel.muted && (channel.solo || !channels.some(({ solo }) => solo));

/** The ID that picks the badge of a module, and the name on its model plate */
export function moduleModel(track: ProjectTrack, channel: Channel) {
  if (track.kind === 'audio') return { id: 'audio', name: 'Audio' };
  if (track.channel === 9 && !channel.engine) {
    const kit = trackKit(track);
    return { id: kitId(kit), name: kit as string };
  }
  if (channel.engine) return { id: channel.engine.engine.id, name: channel.engine.engine.label };
  return { id: channel.preset as string, name: presets[channel.preset].label };
}

/**
 * In a row of modules a panel fills the height of its row section by section and grows to the
 * right. Browsers do not size a box from such an upright flow inside it, so the body takes the
 * width of its panel here. Beside the timeline the panel flows as text does and needs no width.
 *
 * Where the rows wrap, a module that is wider than the rack cannot stand in a row. It is marked
 * wide, takes a row of its own and flows as it does beside the timeline. `layout` names what its
 * width in a row depends on besides the width of the rack.
 */
function useFittedBody(layout: string) {
  const body = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  // What a wide module was last measured for: it cannot tell its width in a row while it wraps.
  const measured = useRef('');
  useLayoutEffect(() => {
    const element = body.current;
    const panel = element?.querySelector<HTMLElement>(':scope > .rack-panel');
    const module = element?.closest<HTMLElement>('.rack-module');
    const rack = module?.parentElement;
    if (!element || !panel || !module || !rack) return;
    const fit = () => {
      const { paddingLeft, paddingRight, flexWrap } = getComputedStyle(rack);
      const room = rack.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
      const state = `${layout}/${room}`;
      if (module.hasAttribute('data-wide') && measured.current === state) return;
      measured.current = state;
      // Stand in a row for the measurement. React sets the attribute again from the state below.
      module.removeAttribute('data-wide');
      const upright = getComputedStyle(panel).writingMode !== 'horizontal-tb';
      const plate = module.querySelector<HTMLElement>('.rack-plate')?.offsetWidth ?? 0;
      const frame = module.offsetWidth - module.clientWidth;
      const tooWide =
        upright && flexWrap === 'wrap' && panel.offsetWidth + plate + frame > Math.max(room, 0);
      if (tooWide) module.setAttribute('data-wide', '');
      setWide(tooWide);
      const width = upright && !tooWide ? `${panel.offsetWidth}px` : '';
      if (element.style.width !== width) element.style.width = width;
    };
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    observer.observe(panel);
    observer.observe(rack);
    fit();
    return () => observer.disconnect();
  });
  return [body, wide] as const;
}

/** Pixels that the pointer moves before a press on the grip becomes a drag */
const DRAG_START = 5;

/**
 * One module for each track, in the order of the tracks. A module is the instrument of its track:
 * a title strip in the color of the track, the instrument and its program, and its own panel.
 */
export function InstrumentRack({
  project,
  channels,
  lanes,
  edit,
  sounds,
  audioPanel,
  samplerPanel,
}: {
  project: Project;
  /** The channel of each track as it sounds now, previews included */
  channels: readonly Channel[];
  lanes: Lanes;
  edit: EditProject;
  sounds: RackSounds;
  /** The panel of an audio track, which plays recordings in place of an instrument */
  audioPanel?: (track: ProjectTrack) => ReactNode;
  /** The loop of a slice sampler, before the controls of its engine */
  samplerPanel?: (track: ProjectTrack, channel: Channel) => ReactNode;
}) {
  const { tracks } = project;
  const folded = useWorkspaceSize('folded');
  // Generated projects name their tracks alike, so a folded instrument belongs to its project.
  const foldKey = (track: ProjectTrack) => `${project.projectId}/${track.id}`;
  const [drag, setDrag] = useState<{ id: string; place: number }>();
  const [moved, setMoved] = useState('');
  const press = useRef<{ x: number; y: number }>(undefined);
  const modules = useRef(new Map<string, HTMLElement>());
  // The grip that keeps the focus after its module moved
  const refocus = useRef<string>(undefined);

  useEffect(() => {
    if (!refocus.current) return;
    const module = modules.current.get(refocus.current);
    refocus.current = undefined;
    module?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    module?.querySelector<HTMLElement>('.rack-grip')?.focus({ preventScroll: true });
  });

  function move(track: ProjectTrack, index: number) {
    const from = tracks.indexOf(track);
    if (index < 0 || index >= tracks.length || index === from) return;
    if (!edit({ type: 'move-track', trackId: track.id, index })) return;
    refocus.current = track.id;
    setMoved(`${track.name} moved to place ${index + 1} of ${tracks.length}.`);
  }

  function grip(track: ProjectTrack, index: number) {
    const cancel = () => {
      press.current = undefined;
      setDrag(undefined);
    };
    return {
      onPointerDown(event: PointerEvent<HTMLElement>) {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        press.current = { x: event.clientX, y: event.clientY };
      },
      onPointerMove(event: PointerEvent<HTMLElement>) {
        const from = press.current;
        if (!from || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const point = { x: event.clientX, y: event.clientY };
        if (!drag && Math.hypot(point.x - from.x, point.y - from.y) < DRAG_START) return;
        const boxes = tracks.map(
          ({ id }) => modules.current.get(id)?.getBoundingClientRect() ?? new DOMRect(),
        );
        setDrag({ id: track.id, place: dropPlace(boxes, index, point) });
      },
      onPointerUp() {
        if (drag?.id === track.id) move(track, drag.place);
        cancel();
      },
      onPointerCancel: cancel,
      onLostPointerCapture: cancel,
      onKeyDown(event: KeyboardEvent<HTMLElement>) {
        const to = {
          ArrowLeft: index - 1,
          ArrowUp: index - 1,
          ArrowRight: index + 1,
          ArrowDown: index + 1,
          Home: 0,
          End: tracks.length - 1,
        }[event.key];
        if (to === undefined) return;
        event.preventDefault();
        move(track, to);
      },
    };
  }

  // The module that the dragged one would land before, or after for the last place
  const others = drag ? tracks.filter(({ id }) => id !== drag.id) : [];
  const unchanged = drag && tracks.findIndex(({ id }) => id === drag.id) === drag.place;
  const dropBefore = drag && !unchanged ? others[drag.place]?.id : undefined;
  const dropAfter = drag && !unchanged && !dropBefore ? others.at(-1)?.id : undefined;

  return (
    <div className="instrument-rack" data-dragging={drag ? '' : undefined}>
      <div className="rack-modules" role="list" aria-label="Instruments">
        {tracks.map((track, index) => {
          const channel = channels[index];
          if (!channel) return null;
          return (
            <RackModule
              key={track.id}
              place={(element) => {
                if (element) modules.current.set(track.id, element);
                else modules.current.delete(track.id);
              }}
              project={project}
              track={track}
              index={index}
              channel={channel}
              audible={audible(channel, channels)}
              lanes={lanes}
              edit={edit}
              sounds={sounds}
              audioPanel={audioPanel}
              samplerPanel={samplerPanel}
              folded={folded.includes(foldKey(track))}
              fold={(fold) =>
                setWorkspaceSizes({ folded: foldInstrument(folded, foldKey(track), fold) })
              }
              grip={grip(track, index)}
              dragging={drag?.id === track.id}
              drop={
                dropBefore === track.id ? 'before' : dropAfter === track.id ? 'after' : undefined
              }
            />
          );
        })}
      </div>
      <p className="visually-hidden" role="status">
        {moved}
      </p>
    </div>
  );
}

function RackModule({
  place,
  project,
  track,
  index,
  channel,
  audible,
  lanes,
  edit,
  sounds,
  audioPanel,
  samplerPanel,
  folded,
  fold,
  grip,
  dragging,
  drop,
}: {
  place: (element: HTMLElement | null) => void;
  project: Project;
  track: ProjectTrack;
  index: number;
  channel: Channel;
  /** Whether the lamp of the module is lit */
  audible: boolean;
  lanes: Lanes;
  edit: EditProject;
  sounds: RackSounds;
  audioPanel?: (track: ProjectTrack) => ReactNode;
  /** The loop of a slice sampler, before the controls of its engine */
  samplerPanel?: (track: ProjectTrack, channel: Channel) => ReactNode;
  folded: boolean;
  fold: (fold: boolean) => void;
  grip: object;
  dragging: boolean;
  drop: 'before' | 'after' | undefined;
}) {
  const [browsing, setBrowsing] = useState(false);
  const bodyId = useId();
  const listId = useId();
  const kind = moduleKind(track, channel);
  const engine = kind === 'engine' ? channel.engine : undefined;
  const rowHeight = useWorkspaceSize('rackHeight');
  const [body, wide] = useFittedBody(`${rowHeight}/${kind}/${engine?.engine.id}`);
  const model = moduleModel(track, channel);
  const skin = skinOf(model.id);
  const count = project.tracks.length;
  return (
    <article
      ref={place}
      className="rack-module"
      role="listitem"
      aria-label={track.name}
      data-kind={kind}
      data-engine={engine?.engine.id}
      data-skin={skin}
      data-tone={skin && (isDark(SKINS[skin]) ? 'dark' : 'light')}
      data-audible={audible || undefined}
      data-folded={folded || undefined}
      data-wide={wide && !folded ? '' : undefined}
      data-dragging={dragging || undefined}
      data-drop={drop}
      style={
        {
          '--track-color': trackColor(project, track),
          ...(skin && skinStyle(skin)),
        } as CSSProperties
      }
    >
      <header className="rack-module-header">
        <div className="rack-module-title">
          <button
            type="button"
            className="icon-button rack-grip"
            aria-label={`Move ${track.name}, place ${index + 1} of ${count}`}
            title="Drag to arrange, or use the arrow keys"
            aria-keyshortcuts="ArrowLeft ArrowRight Home End"
            disabled={count < 2}
            {...grip}
          >
            <Icon name="grip" />
          </button>
          <InstrumentBadge id={model.id} />
          <h4 className="rack-module-name">
            {track.name}
            {track.locked && ' · Locked'}
          </h4>
          <div className="rack-mix" role="group" aria-label={`${track.name} mix`}>
            <button
              type="button"
              className="icon-button"
              aria-label="Mute"
              title="Mute"
              data-switch="mute"
              aria-pressed={channel.muted}
              onClick={() => sounds.commitMix(track, { muted: !channel.muted })}
            >
              M
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label="Solo"
              title="Solo"
              data-switch="solo"
              aria-pressed={channel.solo}
              onClick={() => sounds.commitMix(track, { solo: !channel.solo })}
            >
              S
            </button>
          </div>
          <button
            type="button"
            className="icon-button rack-fold"
            aria-expanded={!folded}
            aria-controls={folded ? undefined : bodyId}
            aria-label={`${folded ? 'Unfold' : 'Fold'} ${track.name}`}
            title={folded ? 'Unfold' : 'Fold'}
            onClick={() => fold(!folded)}
          >
            <Icon name={folded ? 'plus' : 'minus'} />
          </button>
        </div>
      </header>
      {!folded && (
        <div id={bodyId} className="rack-module-content">
          <div className="rack-module-sound">
            <div className="rack-module-instrument">
              <TrackSound
                track={track}
                edit={edit}
                label={`Instrument of ${track.name}`}
                empty={emptyTrack(project, track)}
              />
              {engine && (
                <ProgramBar
                  engine={engine.engine}
                  track={track}
                  listId={listId}
                  open={browsing}
                  setOpen={setBrowsing}
                  commit={(patch) => sounds.commitPatch(track, patch)}
                />
              )}
            </div>
          </div>
          {kind !== 'preset' && (
            <div className="rack-module-stage" data-browsing={(engine && browsing) || undefined}>
              <div ref={body} className="rack-module-body">
                {kind === 'audio' ? (
                  audioPanel?.(track)
                ) : kind === 'midi' ? (
                  <MidiPanel track={track} commit={(patch) => sounds.commitPatch(track, patch)} />
                ) : kind === 'drums' ? (
                  <DrumPanel
                    project={project}
                    track={track}
                    levels={channel.drumLevels}
                    shapes={channel.drumShapes}
                    preview={(patch) => sounds.preview(track, patch)}
                    commitLevels={(levels) => sounds.commitDrumLevels(track, levels)}
                    commitShapes={(shapes) => sounds.commitDrumShapes(track, shapes)}
                  />
                ) : engine ? (
                  <EnginePanel
                    engine={engine.engine}
                    track={track}
                    values={engine.values}
                    hidden={browsing}
                    lanes={lanes}
                    lead={
                      engine.engine.id === SAMPLER_ID ? samplerPanel?.(track, channel) : undefined
                    }
                    preview={(values) =>
                      sounds.preview(track, { engine: { engine: engine.engine, values } })
                    }
                    commit={(patch) => sounds.commitPatch(track, patch)}
                  />
                ) : (
                  <Tb303Panel
                    track={track}
                    lanes={lanes}
                    settings={channel.acid ?? DEFAULT_TB303}
                    change={(acid) => sounds.preview(track, { acid })}
                    commit={(acid) => sounds.commitTb303(track, acid)}
                  />
                )}
              </div>
              {/* The model plate at the end of the faceplate: decoration, the name is in the menu. */}
              <div className="rack-plate" aria-hidden="true">
                <InstrumentBadge id={model.id} />
                <span>{model.name}</span>
              </div>
              {engine && browsing && (
                <div className="program-layer">
                  <ProgramList
                    id={listId}
                    engine={engine.engine}
                    track={track}
                    close={() => setBrowsing(false)}
                    commit={(patch) => sounds.commitPatch(track, patch)}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </article>
  );
}
