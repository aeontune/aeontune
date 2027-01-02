import {
  Fragment,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { ComponentProps, CSSProperties, ReactNode, Ref } from 'react';
import type { DrumShapes } from '../shared/drum-shapes.js';
import type {
  Pattern,
  CompiledArrangement,
  DrumLevels,
  Project,
  ProjectGroup,
  ProjectTrack,
} from '../shared/project.js';
import { groupChannel, groupTracks } from '../shared/track-groups.js';
import type { ChannelEffect } from '../shared/channel-effects.js';
import { DEFAULT_LOW_CUT } from '../shared/channel-tone.js';
import type { ChannelTone } from '../shared/channel-tone.js';
import {
  loopPatterns,
  patternBank,
  patternNumbers,
  patternSong,
} from '../shared/pattern-workflow.js';
import {
  DEFAULT_MASTER_GAIN,
  DEFAULT_TRACK_FILTER,
  isControlLane,
  trackFilter,
} from '../shared/project.js';
import type {
  AutomationParameter,
  AutomationPoint,
  LaneName,
  TrackAutomation,
  TrackFilter,
} from '../shared/project.js';
import { laneOfPan, panOfLane, recordAutomation, recordSteps } from '../shared/automation.js';
import type { LoopPlace } from '../shared/automation.js';
import type { TrackMix } from '../shared/project-edits.js';
import { editorId } from './editor-controls.js';
import type { EditProject } from './editor-controls.js';
import { engineLoops, loopRecordings } from './sampler/loops.js';
import { SamplerPanel } from './sampler/sampler-panel.js';
import { decodeKit, drumSound, KITS, shapeSample, trackKit } from './drum-kit.js';
import type { Kit, Samples } from './drum-kit.js';
import { defaultPreset, synthVoice } from './instruments.js';
import { loadHiisi, HiisiVoice } from './hiisi-node.js';
import { engineValues } from './engines/engine.js';
import { engineOf, engines } from './engines/registry.js';
import type { InstrumentPatch } from '../shared/instrument-patch.js';
import { FIRST_LOOP, loopName, loopPattern, sliceOfPitch, trackLoops } from '../shared/sampler.js';
import type { SamplerLoop } from '../shared/sampler.js';
import { DEFAULT_TB303 } from '../shared/tb303-settings.js';
import type { Tb303Settings } from '../shared/tb303-settings.js';
import { LIVE_RANGE, Transport } from './preview.js';
import { PatternPlay } from '../shared/pattern-play.js';
import { applyProjectEdit } from '../shared/project-edits.js';
import type { Slot } from '../shared/pattern-play.js';
import { liveProject } from './pattern-play/live-mix.js';
import { PatternRecControls } from './pattern-play/pattern-rec.js';
import type { PatternRecSettings } from './pattern-play/pattern-rec.js';
import { inCountIn, recordPlace } from './pattern-play/record-place.js';
import type { RecordTarget } from './pattern-play/record-place.js';
import { PatternPlayView } from './pattern-play/pattern-play.js';
import type { LiveActions } from './pattern-play/pattern-play.js';
import { beatClock } from './beat-clock.js';
import type { BeatClock } from './beat-clock.js';
import type { Channel, Metered, Mix } from './preview.js';
import { playAsMedia } from './audio-session.js';
import { Icon } from './icons.js';
import { trackColor } from './track-controls.js';
import { Knob } from './knob.js';
import { BackToAutomation, MIX_PARAMETERS } from './automation-lanes.js';
import { filterParameter, isLocked, isTrack, lanePoints, soundLanes } from './channel-owner.js';
import type { ChannelOwner } from './channel-owner.js';
import type { Lanes } from './automation-lanes.js';
import {
  controlName,
  formatPosition,
  laneAt,
  laneChoices,
  laneControl,
  lanePositions,
  laneSteps,
  laneValues,
  trackLanes,
} from './lane-values.js';
import { Fader, formatPan, PanKnob, TrimKnob } from './mix-controls.js';
import { InstrumentRack } from './rack/instrument-rack.js';
import { knobPosition, knobValue, turnedPatch } from './rack/patch.js';
import { midiSound, useMidi, useMidiTracks } from './midi-io/track.js';
import { midiClock, midiHub, transportSync } from './midi-io/studio.js';
import { MidiRecording } from './midi-io/recording.js';
import type { CapturePlace, MidiPass } from './midi-io/recording.js';
import { buildMidiRecordingPass } from './midi-io/record-pass.js';
import type { MidiRecordingMode } from './midi-io/record-pass.js';
import { isMidiTrack } from '../shared/midi-instrument.js';
import { SyncMenu, SyncedTempo } from './midi-io/sync-menu.js';
import { FilterControls } from './filter-controls.js';
import { EffectControls } from './effect-controls.js';
import { ToneControls, toneState } from './tone-controls.js';
import { formatLowCut } from './tone-values.js';
import { loadEffects } from './effects/node.js';
import { formatDecibels, LevelMeter, MasterReadout } from './level-meter.js';
import type { MasterReading } from './master-bus.js';
import { Dropdown } from './dropdown.js';
import { AudioPanel } from './audio-track/audio-panel.js';
import { useAudioTracks } from './audio-track/use-audio-tracks.js';
import type { AudioTracks } from './audio-track/use-audio-tracks.js';
import { isTransportSpace } from './space-key.js';
import { heardTime } from './song-lyrics/heard-time.js';
import { masterDelay } from './master-delay.js';
import { download } from './download.js';
import { renderWav, WavExportError } from './wav-export.js';
import type { WavSource } from './wav-export.js';
import { WavDialog } from './wav-dialog.js';

export interface PlaybackControls {
  stop: () => void;
  /** Open the dialog that saves the song as WAV */
  saveWav: () => void;
}

/** How a track of a project sounds before the mixer changes it */
export function initialChannel(track: ProjectTrack): Channel {
  const { muted, solo, gain, trimDb, pan, presetId } = track;
  const engine = track.channel === 9 ? undefined : engineOf(presetId);
  return {
    ...(engine && { engine: { engine, values: engineValues(engine, track.patch) } }),
    muted,
    solo,
    gain,
    trimDb,
    pan,
    preset: defaultPreset(presetId),
    kit: track.channel === 9 ? trackKit(track) : undefined,
    automation: track.automation,
    filter: trackFilter(track),
    tone: track.tone,
    groupId: track.groupId,
    drumLevels: track.drumLevels,
    drumShapes: track.drumShapes,
    effects: track.effects,
    acid: track.tb303,
    // A MIDI track plays external gear, also on a drum track, in place of a kit.
    ...midiSound(track),
  };
}

const percent = (value: number) => String(Math.round(value * 100));

function Mixer({
  project,
  channels,
  groups,
  change,
  master,
  setMaster,
  commit,
  commitMaster,
  commitFilter,
  commitTone,
  commitEffects,
  lanes,
  peak,
  loudness,
  metering,
  live,
}: {
  project: Project;
  channels: readonly Channel[];
  /** The groups of the project as they are heard */
  groups: readonly ProjectGroup[];
  change: (owner: ChannelOwner, patch: Partial<Channel>) => void;
  master: number;
  setMaster: (value: number) => void;
  commit: (owner: ChannelOwner, mix: Partial<TrackMix>) => void;
  commitMaster: (value: number) => void;
  commitFilter: (owner: ChannelOwner, filter: TrackFilter) => void;
  commitTone: (owner: ChannelOwner, tone: ChannelTone) => void;
  commitEffects: (owner: ChannelOwner, effects: readonly ChannelEffect[]) => void;
  lanes: Lanes;
  peak: (place: Metered) => number;
  loudness: () => MasterReading | undefined;
  metering: boolean;
  /** Whether the changes last only as long as a performance */
  live: boolean;
}) {
  const { tracks, groups: projectGroups = NO_GROUPS } = project;
  // The panel below the channels: the tone or the effects of one of them
  const [open, setOpen] = useState<{ owner: string; panel: 'tone' | 'effects' }>();
  // Groups whose tracks are out of the way
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const panelId = useId();
  const opened =
    tracks.find(({ id }) => id === open?.owner) ??
    projectGroups.find(({ id }) => id === open?.owner);
  const channelOf = (owner: ChannelOwner) =>
    (isTrack(owner) ? channels[tracks.indexOf(owner)] : groups.find(({ id }) => id === owner.id)) ??
    owner;
  const panelButton = (owner: ChannelOwner, panel: 'tone' | 'effects') => {
    const expanded = open?.owner === owner.id && open.panel === panel;
    return {
      type: 'button',
      className: 'mixer-effects',
      'aria-expanded': expanded,
      'aria-controls': expanded ? panelId : undefined,
      onClick: () => setOpen(expanded ? undefined : { owner: owner.id, panel }),
    } as const;
  };
  if (!tracks.length && !projectGroups.length) return null;

  /** The channel of a track or a group */
  function strip(
    owner: ChannelOwner,
    place: Metered,
    heading: ReactNode,
    look: ComponentProps<'div'> & { 'data-group'?: 'channel' | 'member' },
  ) {
    const locked = isLocked(owner);
    const channel = channelOf(owner);
    return (
      <div key={owner.id} className="mixer-strip" role="group" aria-label={owner.name} {...look}>
        {heading}
        <div className="mixer-pan">
          <TrimKnob
            value={channel.trimDb ?? 0}
            disabled={locked}
            change={(trimDb) => change(owner, { trimDb })}
            commit={(trimDb) => commit(owner, { trimDb })}
          />
          <PanKnob
            value={channel.pan}
            disabled={locked}
            lane={lanes.knob(
              owner,
              'pan',
              (value) => change(owner, { pan: panOfLane(value) }),
              (value) => commit(owner, { pan: panOfLane(value) }),
            )}
          />
        </div>
        <Fader
          label="Volume"
          value={channel.gain}
          disabled={locked}
          {...lanes.knob(
            owner,
            'volume',
            (gain) => change(owner, { gain }),
            (gain) => commit(owner, { gain }),
          )}
          meter={<LevelMeter active={metering} read={() => peak(place)} />}
        />
        <div className="mix-switches">
          <button
            type="button"
            className="icon-button"
            aria-label="Mute"
            title="Mute"
            data-switch="mute"
            aria-pressed={channel.muted}
            onClick={() => commit(owner, { muted: !channel.muted })}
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
            onClick={() => commit(owner, { solo: !channel.solo })}
          >
            S
          </button>
        </div>
        <BackToAutomation track={owner} lanes={lanes} parameters={MIX_PARAMETERS} />
        <FilterControls
          track={owner}
          filter={channel.filter}
          lanes={lanes}
          preview={(filter) => change(owner, { filter })}
          change={(filter) => commitFilter(owner, filter)}
        />
        <button {...panelButton(owner, 'tone')}>Tone{toneState(owner)}</button>
        <button {...panelButton(owner, 'effects')}>
          Effects{owner.effects?.length ? ` (${owner.effects.length})` : ''}
        </button>
      </div>
    );
  }

  function groupStrip(group: ProjectGroup) {
    const members = groupTracks(tracks, group.id).length;
    const shut = folded.has(group.id);
    const heading = (
      <button
        type="button"
        className="mixer-fold"
        aria-expanded={!shut}
        aria-label={`Tracks of ${group.name}`}
        title={shut ? 'Show the tracks of the group' : 'Hide the tracks of the group'}
        onClick={() => setFolded((previous) => toggled(previous, group.id, !shut))}
      >
        <Icon name="chevron" />
        <strong>{group.name}</strong>
        <small>{members}</small>
      </button>
    );
    return strip(group, { group: group.id }, heading, { 'data-group': 'channel' });
  }

  return (
    <div className="channel-mixer">
      <div className="mixer-channels" role="region" aria-label="Mixer channels" tabIndex={0}>
        {tracks.map((track, index) => {
          const group = projectGroups.find(({ id }) => id === track.groupId);
          const first = group && tracks[index - 1]?.groupId !== group.id;
          return (
            <Fragment key={track.id}>
              {first && groupStrip(group)}
              {!(group && folded.has(group.id)) &&
                strip(track, index, <strong>{track.name}</strong>, {
                  style: { '--track-color': trackColor(project, track) } as CSSProperties,
                  'data-group': group && 'member',
                })}
            </Fragment>
          );
        })}
        {projectGroups.filter(({ id }) => !groupTracks(tracks, id).length).map(groupStrip)}
        <div className="mixer-strip mixer-master" role="group" aria-label="Master">
          <strong>Master</strong>
          <MasterReadout active={metering} read={loudness} />
          <Fader
            label="Master volume"
            value={master}
            change={setMaster}
            commit={commitMaster}
            meter={<LevelMeter active={metering} read={() => peak('master')} />}
          />
        </div>
      </div>
      {opened && open?.panel === 'tone' && (
        <ToneControls
          key={opened.id}
          id={panelId}
          track={opened}
          tone={channelOf(opened).tone}
          lanes={lanes}
          preview={(tone) => change(opened, { tone })}
          change={(tone) => commitTone(opened, tone)}
        />
      )}
      {opened && open?.panel === 'effects' && (
        <EffectControls
          key={opened.id}
          id={panelId}
          track={opened}
          project={project}
          preview={(effects) => change(opened, { effects })}
          change={(effects) => commitEffects(opened, effects)}
        />
      )}
      <p>
        {live
          ? 'Mixer changes are for this performance. Leaving Pattern Play brings back the mix of the project.'
          : 'Mixer changes are part of the project and support Undo. Bypassed automation is for this session.'}
      </p>
    </div>
  );
}

/** A knob that is held while its track records */
interface Gesture {
  parameter: LaneName;
  ownerId: string;
  samples: (LoopPlace & { value: number })[];
  range: { start: number; end: number };
  /** Set when playback stops before the knob is released */
  end?: LoopPlace;
}

const NO_POINTS: readonly AutomationPoint[] = [];
const NO_GROUPS: readonly ProjectGroup[] = [];

const laneKey = (track: ChannelOwner, parameter: LaneName) => `${track.id}:${parameter}`;

/** The bar and the beat that play, such as 3.1. It alone is drawn again on a new beat. */
function BeatNumber({ clock, ppq }: { clock: BeatClock; ppq: number }) {
  const tick = useSyncExternalStore(clock.subscribe, clock.get);
  const beat = Math.floor(tick / ppq);
  return (
    <>
      {Math.floor(beat / 4) + 1}.{(beat % 4) + 1}
    </>
  );
}

function toggled(set: ReadonlySet<string>, key: string, on: boolean) {
  const next = new Set(set);
  if (on) next.add(key);
  else next.delete(key);
  return next;
}

/** The value of the control of a lane, which applies before the first point, as a position */
function baseValue(track: ChannelOwner, parameter: LaneName) {
  if (parameter === 'velocity') return 0.5;
  if (parameter === 'volume') return track.gain;
  if (parameter === 'pan') return laneOfPan(track.pan);
  if (parameter === 'lowCut') return track.tone?.lowCut?.cutoff ?? 0;
  const filter = filterParameter(track, parameter);
  if (filter) return (track.filter ?? DEFAULT_TRACK_FILTER)[filter];
  const control = laneControl(track, parameter);
  if (control && isTrack(track))
    return knobPosition(control, engineValues(engineOf(track.presetId)!, track.patch)[control.id]);
  if (isControlLane(parameter)) return 0;
  if (isTrack(track) && track.presetId === 'acid') return (track.tb303 ?? DEFAULT_TB303)[parameter];
  const engine = isTrack(track) && soundLanes(track) && engineOf(track.presetId);
  if (engine) return engineValues(engine, track.patch)[parameter];
  // Only sounds with lanes of their own play the lanes of the other knobs.
  return DEFAULT_TB303[parameter];
}

const LANE_NAMES: Record<AutomationParameter, string> = {
  cutoff: 'Filter cutoff',
  resonance: 'Filter resonance',
  velocity: 'Velocity scale',
  envMod: 'Env mod',
  decay: 'Decay',
  accent: 'Accent',
  volume: 'Volume',
  pan: 'Pan',
  lowCut: 'Low cut',
};
const KNOB_NAMES: Record<AutomationParameter, string> = {
  ...LANE_NAMES,
  cutoff: 'Cutoff',
  resonance: 'Resonance',
  velocity: 'Velocity',
};

/** The value of a lane as its control shows it */
const LANE_FORMATS: Partial<Record<AutomationParameter, (value: number) => string>> = {
  volume: formatDecibels,
  pan: (value) => formatPan(panOfLane(value)),
  lowCut: formatLowCut,
};
function laneFormat(track: ChannelOwner, parameter: LaneName): (value: number) => string {
  const control = laneControl(track, parameter);
  if (control) return (position) => formatPosition(control, position);
  const format = LANE_FORMATS[parameter as AutomationParameter];
  return format ?? ((value) => percent(value) + '%');
}

/** The name of a lane, from a table for the lanes of every track and from the panel for others */
function nameOf(names: Record<AutomationParameter, string>, track: ChannelOwner, lane: LaneName) {
  return controlName(track, lane) ?? names[lane as AutomationParameter];
}

/** The lane that the automation row of a track shows: the chosen one if its sound plays it */
function shownParameter(track: ChannelOwner, chosen: LaneName | undefined) {
  if (chosen && trackLanes(track).includes(chosen)) return chosen;
  return isTrack(track) && track.kind === 'audio' ? 'volume' : 'cutoff';
}

interface PatternPlace {
  trackId: string;
  patternId: string;
}

/** Adds a pattern to an empty bar and returns it with the project that has it. */
type NewPattern = () => { project: Project; patternId: string } | undefined;

export interface TimelineAudio {
  /** Play one pattern alone in a loop, or stop with undefined */
  preview: (pattern: PatternPlace | undefined) => void;
  previewing: boolean;
  /** Save one pattern as a raw WAV file: its instrument alone */
  saveWav: (pattern: PatternPlace) => void;
  savingWav: boolean;
  playing: boolean;
  /** Whether the loop of the arrangement plays, or is about to */
  looping: boolean;
  /** Play the loop, or keep it playing if it already does */
  playLoop: () => void;
  /** Play the song from the play marker to its end */
  playSong: () => void;
  stop: () => void;
  /** The tick that leaves the master bus now, in the song or in the previewed pattern */
  position: () => number | undefined;
  /**
   * The tick of the song that the listener hears, now or at a time of `performance.now()`, which
   * is behind `position` by the latency of the output. Missing while no song plays.
   */
  heard: (at?: number) => number | undefined;
  /** The tick of the song where the play marker stands, and where the song starts to play */
  cursor: number;
  /** Move the play marker. A song that plays goes on from there. */
  seek: (tick: number) => void;
  audition: (track: ProjectTrack, pitch: number, loop?: string) => void;
  mixer: ReactNode;
  /** The launch grid of Pattern Play, which takes the place of the arrangement while it is open */
  patternPlay?: ReactNode;
  /**
   * The controls that record into a pattern of a track. An empty bar has no pattern yet, and
   * `create` adds one and returns its ID.
   */
  patternRec: (track: ProjectTrack, pattern: Pattern | undefined, create: NewPattern) => ReactNode;
  /** The tick that plays of a pattern that is recorded, or undefined where it is not */
  recordedTick: (patternId: string) => number | undefined;
  /** The instruments of the tracks with their own controls */
  rack: ReactNode;
  /** The recordings of the audio tracks, their import and their recording */
  audioTracks: AudioTracks;
  recordingTrack?: string;
  activateTrack: (track: ChannelOwner) => void;
  noteControls: (track: ProjectTrack) => ReactNode;
  armed: (ownerId: string) => boolean;
  toggleRecord: (owner: ChannelOwner) => void;
  automation: (owner: ChannelOwner) => ReactNode;
  /** The lane that the automation row of a track or a group shows */
  lane: (owner: ChannelOwner) => {
    parameter: LaneName;
    label: string;
    /** With positions from 0 to 1 as values */
    points: readonly AutomationPoint[];
    base: number;
    bypassed: boolean;
    /** For a switch: the steps between its first and its last position */
    steps?: number;
    format: (value: number) => string;
    /** Points of the curve as the project holds them */
    store: (points: readonly AutomationPoint[]) => readonly AutomationPoint[];
  };
}

export function Playback({
  song: arrangement,
  project,
  masterGain = DEFAULT_MASTER_GAIN,
  controls,
  edit,
  loopBars,
  playhead,
  title,
  tools,
  keyName,
  children,
}: {
  song: CompiledArrangement;
  project: Project;
  masterGain?: number;
  /** Shown in the transport bar */
  title: ReactNode;
  tools: ReactNode;
  keyName: string;
  controls: Ref<PlaybackControls>;
  edit: EditProject;
  loopBars: { start: number; end: number };
  playhead: (bar: number) => void;
  children: (audio: TimelineAudio) => ReactNode;
}) {
  const { tracks, groups: projectGroups = NO_GROUPS } = project;
  const midi = useMidi();
  const [keyboard, setKeyboard] = useState('');
  const input = keyboard ? midi.inputs.find(({ id }) => id === keyboard) : midi.inputs[0];
  const [recordingTrack, setRecordingTrack] = useState<string>();
  const activeTrackRef = useRef<string>(undefined);
  const [midiRecording, setMidiRecording] = useState<string>();
  const midiCapture = useRef<MidiRecording>(undefined);
  const [midiMode, setMidiMode] = useState<MidiRecordingMode>('overdub');
  const [currentMidiMode, setCurrentMidiMode] = useState<MidiRecordingMode>('overdub');
  const current = useRef({ project, edit, midiMode });
  current.current = { project, edit, midiMode };
  const midiStarting = useRef<object>(undefined);
  const midiInput = useRef<(data: ArrayLike<number>, at?: number) => void>(() => undefined);
  useMidiTracks(project.projectId, tracks);
  // The pattern that plays alone in place of the song
  const [preview, setPreview] = useState<PatternPlace>();
  const patternOnly = useMemo(
    () => preview && patternSong(project, preview.trackId, preview.patternId),
    [preview, project],
  );
  // Pattern Play: the tracks without the notes of the song, which plays what is launched
  const [live, setLive] = useState(false);
  const liveRef = useRef(false);
  const [patternPlay] = useState(
    () =>
      new PatternPlay(
        project.ppq,
        (id) => current.current.project.patterns.find((pattern) => pattern.id === id)?.lengthTicks,
      ),
  );
  useSyncExternalStore(patternPlay.subscribe, patternPlay.version);
  // What the mixer previewed before the performance, which comes back after it
  const mixBefore = useRef<Map<string, Partial<Channel>>>(new Map());
  const liveSong = useMemo<CompiledArrangement>(
    () => ({
      ...arrangement,
      sections: [],
      tracks: arrangement.tracks.map(({ id, name, channel }) => ({ id, name, channel, notes: [] })),
    }),
    [arrangement],
  );
  // Pattern Rec: the pattern that loops while it is recorded, and what plays along
  const [target, setTarget] = useState<RecordTarget>();
  const targetRef = useRef<RecordTarget>(undefined);
  const [recSettings, setRecSettings] = useState<PatternRecSettings>({
    countIn: false,
    click: false,
  });
  const clickOn = useRef(false);
  clickOn.current = recSettings.click;
  const [backing, setBacking] = useState<ReadonlyMap<string, string>>(new Map());
  // Both play launched patterns in place of the song.
  const launched = live || !!target;
  const song = launched ? liveSong : (patternOnly ?? arrangement);
  const context = useRef<AudioContext | null>(null);
  const transport = useRef<Transport | null>(null);
  const transportPreview = useRef(false);
  const generation = useRef(0);
  const [mode, setMode] = useState<'stopped' | 'playing' | 'paused'>('stopped');
  const [loop, setLoop] = useState(false);
  const [range, setRange] = useState({ start: 0, end: 0 });
  // The beat that plays. It is not state, so a beat does not render the studio again.
  const [beat] = useState(() => beatClock());
  // Where the play marker stands while the song is stopped, and where it starts to play
  const [cursor, setCursor] = useState(0);
  const cursorTick = useRef(0);
  const auditionContext = useRef<AudioContext | null>(null);
  const auditionSources = useRef(new Set<{ stop: () => void }>());
  const keyboardSources = useRef(new Set<{ stop: () => void }>());
  const keyboardGeneration = useRef(0);
  const [error, setError] = useState('');
  const [overrides, setOverrides] = useState(new Map<string, Partial<Channel>>());
  const [parameters, setParameters] = useState(new Map<string, LaneName>());
  const [armed, setArmed] = useState<ReadonlySet<string>>(new Set());
  // Lanes that a knob has taken over in this session
  const [bypassed, setBypassed] = useState<ReadonlySet<string>>(new Set());
  const gestures = useRef(new Map<string, Gesture>());
  // Values of the knobs that record, which are heard in place of their lanes
  const [touched, setTouched] = useState<ReadonlyMap<string, number>>(new Map());
  // The level while the master fader moves. The project holds the released value.
  const [masterDraft, setMaster] = useState<number>();
  const master = masterDraft ?? masterGain;

  const [banks, setBanks] = useState<ReadonlyMap<Kit, Samples>>(new Map());
  const [loading, setLoading] = useState(false);
  const [wavDialog, setWavDialog] = useState(false);
  const [savingWav, setSavingWav] = useState(false);

  const bar = song.ppq * 4;
  const audioTracks = useAudioTracks(project, edit, {
    clock: audio,
    rate: () => context.current?.sampleRate,
    capturePlace: (time) =>
      !transportPreview.current && context.current?.state === 'running'
        ? transport.current?.capturePlace(time)
        : undefined,
    play: () => play(loop, undefined, undefined, { startingWav: true }),
    isActive: (id) => activeTrackRef.current === id,
    // A new clip lands on the bar where the song stands.
    place: () => Math.floor(beat.get() / bar) * bar,
  });
  // The loops of the samplers whose sound is at hand. A knob that turns leaves them as they are.
  const samples = useMemo(
    () =>
      new Map(
        tracks.map((track) => [track.id, engineLoops(track, project.audio, audioTracks.buffers)]),
      ),
    [tracks, project.audio, audioTracks.buffers],
  );
  /** The lanes as they are heard, with the knobs that record in place of theirs */
  function heardLanes(owner: ChannelOwner) {
    const automation: TrackAutomation = { ...owner.automation };
    for (const parameter of trackLanes(owner)) {
      const key = laneKey(owner, parameter);
      const value = touched.get(key);
      if (value !== undefined) automation[parameter] = [{ tick: 0, value }];
      else if (bypassed.has(key)) delete automation[parameter];
    }
    return automation;
  }
  const channels = useMemo(
    () =>
      tracks.map((track) => ({
        ...initialChannel(track),
        loops: samples.get(track.id),
        ...overrides.get(track.id),
        automation: heardLanes(track),
      })),
    [tracks, samples, overrides, touched, bypassed],
  );
  /** The groups with their channels as they are heard */
  const groups = useMemo(
    () =>
      projectGroups.map((group) => ({
        ...group,
        ...(overrides.get(group.id) as Partial<ProjectGroup> | undefined),
        automation: heardLanes(group),
      })),
    [projectGroups, overrides, touched, bypassed],
  );
  const channelOf = (owner: ChannelOwner): Partial<Channel> | undefined =>
    isTrack(owner) ? channels[tracks.indexOf(owner)] : groups.find(({ id }) => id === owner.id);
  const mix: Mix = useMemo(() => {
    // A pattern is heard without lanes, which belong to places in the song. Alone it is heard
    // even when its track is muted.
    const alone = preview
      ? { muted: false, solo: false, automation: {} }
      : launched
        ? { automation: {} }
        : undefined;
    return {
      channels: alone ? channels.map((channel) => ({ ...channel, ...alone })) : channels,
      groups: (alone ? groups.map((group) => ({ ...group, ...alone })) : groups).map(groupChannel),
      master,
      kits: banks,
      audio: audioTracks.buffers,
    };
  }, [channels, groups, preview, launched, master, banks, audioTracks.buffers]);
  const mixedProject = useMemo(
    () => (live ? liveProject(project, overrides) : project),
    [live, project, overrides],
  );

  function playedRange(repeat: boolean, alone: boolean, played: CompiledArrangement) {
    return repeat && !alone
      ? { start: (loopBars.start - 1) * bar, end: Math.min(loopBars.end * bar, played.duration) }
      : { start: 0, end: played.duration };
  }

  useEffect(() => {
    transport.current?.update(mix, song);
  }, [mix, song, loading]);

  useEffect(() => {
    if (mode === 'stopped' || loading || launched || !transport.current) return;
    if (preview && !patternOnly) {
      stop();
      return;
    }
    const { start, end } = playedRange(loop, !!preview, song);
    if (!loop && transport.current.position() >= end) {
      stop();
      return;
    }
    try {
      const capturePlace = transport.current.capturePlace();
      if (capturePlace.start !== start || capturePlace.end !== end || capturePlace.loop !== loop)
        endCapture();
      transport.current.changeLoopRange(start, end, loop);
      setRange({ start, end });
    } catch {
      setError('Too many notes in this playback range.');
    }
  }, [
    bar,
    loop,
    loopBars.start,
    loopBars.end,
    mode,
    loading,
    launched,
    song.duration,
    preview,
    patternOnly,
  ]);

  function audio() {
    playAsMedia();
    context.current ??= new AudioContext();
    return context.current;
  }

  function moveCursor(tick: number) {
    cursorTick.current = tick;
    setCursor(tick);
  }

  useEffect(() => {
    if (cursorTick.current >= arrangement.duration) moveCursor(0);
  }, [arrangement.duration]);

  /**
   * Stop, and show the play marker at a tick: where it stood before the song played. Patterns that
   * were launched or wait are forgotten, unless playback starts with them.
   */
  function stop(
    tick = liveRef.current ? 0 : cursorTick.current,
    starting: {
      startingWav?: boolean;
      startingMidi?: object;
      staged?: boolean;
      target?: RecordTarget;
    } = {},
  ) {
    generation.current++;
    if (!starting.staged) patternPlay.stopAll();
    // A take ends with the song and becomes a clip.
    finishMidi();
    midiStarting.current = starting.startingMidi;
    targetRef.current = starting.target;
    setTarget(starting.target);
    audioTracks.finish(starting.startingWav);
    if (transport.current) {
      const end = transport.current.place();
      for (const gesture of gestures.current.values()) gesture.end ??= end;
    }
    transport.current?.stop();
    transport.current = null;
    for (const source of auditionSources.current) source.stop();
    auditionSources.current.clear();
    keyboardSources.current.clear();
    setLoading(false);
    setMode('stopped');
    setPreview(undefined);
    beat.set(tick);
    playhead(Math.floor(tick / bar) + 1);
  }

  useEffect(() => {
    const leave = () => stop();
    window.addEventListener('hashchange', leave);
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('hashchange', leave);
      window.removeEventListener('pagehide', leave);
      generation.current++;
      transport.current?.stop();
      transport.current = null;
      if (context.current) context.current.onstatechange = null;
      // A context is closed once. The next play makes a new one.
      for (const clock of [context, auditionContext]) {
        if (clock.current && clock.current.state !== 'closed') void clock.current.close();
        clock.current = null;
      }
    };
  }, []);

  /**
   * Play the song, its loop or one pattern. `begin` is the place of the MIDI device that asked for
   * it, in clocks from the beginning of its song, where one did.
   */
  async function play(
    repeat: boolean,
    pattern?: PatternPlace,
    begin?: number,
    starting: { startingWav?: boolean; startingMidi?: object; target?: RecordTarget } = {},
  ) {
    if (loading) return;
    const recorded = starting.target;
    const launched = live || !!recorded;
    if (live) {
      // A device that starts the studio starts its clock, also before a pattern is chosen.
      if (pattern || (!patternPlay.active && begin === undefined)) return;
      repeat = false;
    }
    const played = launched
      ? liveSong
      : pattern
        ? patternSong(project, pattern.trackId, pattern.patternId)
        : arrangement;
    if (!played) return;
    const { start, end } = launched ? LIVE_RANGE : playedRange(repeat, !!pattern, played);
    // The song plays from its marker. A loop that the marker is outside of plays from its start.
    const marker = cursorTick.current;
    const first = !launched && !pattern && marker > start && marker < end ? marker : start;
    stop(first, { ...starting, staged: live });
    if (recorded) {
      const { trackId, patternId, offset } = recorded;
      patternPlay.launch(trackId, patternId, offset);
      for (const [id, slot] of backing) if (id !== trackId) patternPlay.launch(id, slot, offset);
    }
    setPreview(pattern);
    // The loop of the arrangement stays chosen for the time after the performance.
    if (!launched) setLoop(repeat);
    setRange({ start, end });
    setError('');
    const request = generation.current;
    try {
      const clock = audio();
      setLoading(true);
      setMode('playing');
      await clock.resume();
      if (request !== generation.current) return;
      // Without the processors the reverb and the compressor pass the sound on as it is.
      await Promise.all([loadHiisi(clock), loadEffects(clock).catch(() => undefined)]);
      // An engine that cannot load leaves its tracks on the simple sound.
      await Promise.all(engines.map((engine) => engine.load(clock).catch(() => undefined)));
      if (request !== generation.current) return;
      const loaded = new Map(banks);
      if (repeat || song.tracks.some((track) => track.channel === 9)) {
        const needed = KITS.filter((kit) => !loaded.has(kit));
        await Promise.all(needed.map(async (kit) => loaded.set(kit, await decodeKit(kit, clock))));
      }
      if (request !== generation.current) return;
      if (loaded.size !== banks.size) setBanks(loaded);
      setLoading(false);
      clock.onstatechange = () => {
        if (request === generation.current && transport.current) {
          setMode(clock.state === 'running' ? 'playing' : 'paused');
        }
      };
      // The song records on its own places, and a pattern on those of `midiPlace`.
      transportPreview.current = !!pattern || launched;
      const player = new Transport(
        clock,
        played,
        { start, end, loop: repeat },
        { ...mix, kits: loaded },
        (tick) => {
          if (!pattern && !live) advanceCapture();
          const place = Math.max(0, tick - (recorded?.offset ?? 0));
          beat.set(Math.floor(place / song.ppq) * song.ppq);
          if (!pattern && !launched) playhead(Math.floor(tick / bar) + 1);
        },
        (message) => {
          stop();
          if (message) setError(message);
        },
        first,
        undefined,
        {
          ...transportSync(clock, begin),
          beforeAlign: () => {
            if (midiCapture.current) {
              finishMidi();
              // The pattern plays on from the new place, and so does its recording.
              if (recorded)
                queueMicrotask(() => {
                  if (targetRef.current === recorded && !midiCapture.current)
                    startMidi(recorded.trackId);
                });
            }
            audioTracks.finish(true);
          },
        },
        launched
          ? {
              play: patternPlay,
              ...(recorded && {
                click: (tick: number) => tick < recorded.offset || clickOn.current,
                upcoming: (_trackId: string, patternId: string, tick: number) =>
                  patternId === recorded.patternId ? nextPass(recorded, tick) : undefined,
              }),
              pattern: (trackId, patternId) =>
                patternSong(current.current.project, trackId, patternId),
            }
          : undefined,
      );
      transport.current = player;
      player.start();
    } catch {
      if (request !== generation.current) return;
      stop();
      setError('Playback unavailable. Check the connection and audio settings, then retry.');
    }
  }

  /** Open the launch grid in place of the arrangement, or go back with the mix of the project. */
  function showPatternPlay(on: boolean) {
    if (on === live || loading) return;
    stop();
    if (on) {
      // Nothing of a performance is recorded, so no track stays ready for it.
      activate();
      mixBefore.current = overrides;
    } else {
      setOverrides(mixBefore.current);
      setMaster(undefined);
    }
    liveRef.current = on;
    setLive(on);
    beat.set(on ? 0 : cursorTick.current);
  }

  const liveActions: LiveActions = {
    play: () => void play(false),
    launch: (trackId, slot) => {
      if (transport.current) transport.current.launch(trackId, slot);
      else patternPlay.launch(trackId, slot, 0);
    },
    cancel: (trackId) => {
      if (transport.current) transport.current.cancelLaunch(trackId);
      else patternPlay.cancel(trackId, 0);
    },
    stop: (trackId) => {
      if (transport.current) transport.current.stopTrack(trackId);
      else patternPlay.stop(trackId);
    },
    stopAll: () => stop(),
    mix: (trackId, mix) => {
      const track = tracks.find(({ id }) => id === trackId);
      if (track) commit(track, mix);
    },
  };

  /** The tick of the performance that leaves the master bus now, or -1 before it starts */
  const liveTick = () =>
    transport.current && context.current
      ? transport.current.tickAt(context.current.currentTime - masterDelay(context.current))
      : -1;

  function seek(tick: number) {
    if (live || targetRef.current) return;
    const next = Math.max(0, Math.min(arrangement.duration - 1, Math.round(tick)));
    moveCursor(next);
    const player = transport.current;
    if (!player || preview || loading) {
      if (!player) {
        beat.set(next);
        playhead(Math.floor(next / bar) + 1);
      }
      return;
    }
    try {
      endCapture();
      if (next < range.start || next >= range.end) {
        // The marker left the loop, so the song plays on from there.
        const whole = { start: 0, end: arrangement.duration };
        player.changeLoopRange(whole.start, whole.end, false);
        setLoop(false);
        setRange(whole);
      }
      player.seek(next);
    } catch {
      setError('Too many notes in this playback range.');
    }
  }

  async function pauseOrResume() {
    const clock = context.current;
    if (!clock || !transport.current) return;
    // A pass has no gap, so a pause ends the recording.
    if (targetRef.current) {
      stop();
      return;
    }
    const request = generation.current;
    try {
      const pause = mode === 'playing';
      if (pause) endCapture();
      await (pause ? clock.suspend() : clock.resume());
      if (request === generation.current) setMode(pause ? 'paused' : 'playing');
    } catch {
      if (request !== generation.current) return;
      stop();
      setError('Could not change playback state.');
    }
  }

  /** The song as the project has it, without what the mixer only previews in this session */
  function wavSource(song: CompiledArrangement): WavSource {
    return {
      title: project.title,
      song,
      channels: tracks.map((track) => ({
        ...initialChannel(track),
        loops: samples.get(track.id),
      })),
      groups: projectGroups.map(groupChannel),
      master: masterGain,
      audio: audioTracks.buffers,
      loops: tracks.map(loopRecordings),
    };
  }

  function saveWav() {
    // A render takes the processor that playback needs.
    stop();
    setError('');
    setWavDialog(true);
  }

  async function savePatternWav({ trackId, patternId }: PatternPlace) {
    const index = tracks.findIndex(({ id }) => id === trackId);
    const pattern = patternSong(project, trackId, patternId);
    if (savingWav || index < 0 || !pattern) return;
    stop();
    setError('');
    setSavingWav(true);
    try {
      const number = patternNumbers(patternBank(project, trackId)).get(patternId);
      const name = `${tracks[index].name} pattern${number ? ` ${number}` : ''}`;
      const file = await renderWav({ kind: 'pattern', track: index, name }, wavSource(pattern));
      download(file.name, file.extension, file.blob);
    } catch (failure) {
      setError(
        failure instanceof WavExportError
          ? failure.message
          : 'Could not save the pattern as WAV. Try again.',
      );
    } finally {
      setSavingWav(false);
    }
  }

  useImperativeHandle(controls, () => ({ stop, saveWav }));

  // The device whose clock the studio follows starts and stops the song with its own transport.
  const device = useRef<{ begin: (pulses: number) => void; stop: () => void }>({
    begin: () => {},
    stop: () => {},
  });
  useEffect(() => {
    device.current = {
      begin: (pulses) => {
        if (loading || !tracks.length || targetRef.current) return;
        if (live) {
          void play(false, undefined, pulses);
          return;
        }
        const tick = Math.round((pulses * arrangement.ppq) / 24);
        // The device is beyond the end of this song.
        if (tick >= arrangement.duration) return;
        moveCursor(tick);
        // The song or the loop, whichever played last, as the space bar starts it
        void play(loop, undefined, pulses);
      },
      stop: () => {
        if (mode === 'stopped') return;
        // The marker stays where the device stopped, since it may go on from there.
        const tick = preview || launched ? undefined : transport.current?.position();
        if (tick !== undefined) moveCursor(tick);
        stop();
      },
    };
  });
  useEffect(
    () =>
      midiClock().listen({
        begin: (pulses) => device.current.begin(pulses),
        stop: () => device.current.stop(),
      }),
    [],
  );

  // The space bar starts the song or the loop, whichever played last, and pauses and resumes it.
  const root = useRef<HTMLDivElement>(null);
  const spaceBar = useRef(() => {});
  useEffect(() => {
    spaceBar.current = () => {
      if (loading || !tracks.length) return;
      if (mode === 'stopped') void play(loop);
      else void pauseOrResume();
    };
  });
  useEffect(() => {
    // The press that the transport took must not also press a button on its release.
    let taken = false;
    const down = (event: KeyboardEvent) => {
      // The studio stays in the page while another page of the app is shown.
      if (!root.current || root.current.closest('[hidden]') || !isTransportSpace(event)) return;
      event.preventDefault();
      taken = true;
      spaceBar.current();
    };
    const up = (event: KeyboardEvent) => {
      if (taken && (event.code === 'Space' || event.key === ' ')) event.preventDefault();
      taken = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  const patternPass = (
    { patternId }: RecordTarget,
    { trackId, startTick, endTick, notes, mode }: MidiPass,
  ) =>
    ({
      type: 'record-pattern-pass',
      patternId,
      trackId,
      startTick,
      endTick,
      notes,
      mode,
    }) as const;

  /** The recorded pattern as the pass that still runs will leave it for the pass at a tick */
  function nextPass(recorded: RecordTarget, tick: number) {
    const pass = midiCapture.current?.peek();
    if (!pass || pass.cycle >= (tick - recorded.offset) / recorded.length) return undefined;
    const { project } = current.current;
    try {
      const next = applyProjectEdit(project, {
        ...patternPass(recorded, pass),
        expectedRevision: project.revisionId,
      });
      return patternSong(next, recorded.trackId, recorded.patternId);
    } catch {
      // The pass cannot be written, and its end says why.
      return undefined;
    }
  }

  function commitMidi({ trackId, startTick, endTick, notes, mode }: MidiPass) {
    const { project, edit } = current.current;
    const track = project.tracks.find(({ id }) => id === trackId);
    if (!track || track.locked || track.kind === 'audio') return;
    const recorded = targetRef.current;
    if (recorded) {
      const { patternId, length } = recorded;
      // A pattern that was resized or taken away meanwhile has no place for the pass.
      if (
        !project.patterns.some(({ id, lengthTicks }) => id === patternId && lengthTicks === length)
      )
        return;
    }
    const updated = edit(
      recorded
        ? patternPass(recorded, { trackId, startTick, endTick, notes, mode })
        : buildMidiRecordingPass(project, trackId, startTick, endTick, notes, mode),
    );
    if (updated) current.current.project = updated;
  }

  function midiPlace(at?: number) {
    const clock = context.current;
    const player = transport.current;
    if (!player || !clock) return;
    const latest = player.capturePlace();
    if (!latest.loop && latest.tick === latest.end) return latest;
    const place = player.capturePlace(heardTime(clock, performance.now(), at));
    return targetRef.current ? recordPlace(place, targetRef.current) : place;
  }

  function startMidi(trackId: string, place = midiPlace()) {
    if (!place) return;
    midiCapture.current = new MidiRecording(trackId, place, current.current.midiMode, commitMidi);
    setCurrentMidiMode(current.current.midiMode);
    setMidiRecording(trackId);
  }

  function finishMidi(place = midiPlace()) {
    const capture = midiCapture.current;
    midiCapture.current = undefined;
    midiStarting.current = undefined;
    setMidiRecording(undefined);
    if (capture && place) capture.finish(place, current.current.midiMode);
  }

  function endCapture() {
    finishMidi();
    audioTracks.finish();
  }

  function advanceCapture() {
    const place = midiPlace();
    if (place && midiCapture.current?.advance(place, current.current.midiMode))
      setCurrentMidiMode(current.current.midiMode);
    audioTracks.advance();
  }

  /** Ask for the MIDI devices and return the ID of the keyboard that is played, or say why not. */
  async function connectKeyboard(request: object, trackId: string) {
    await midiHub().request();
    if (midiStarting.current !== request || activeTrackRef.current !== trackId) return;
    const state = midiHub().snapshot();
    const connected = keyboard ? state.inputs.find(({ id }) => id === keyboard) : state.inputs[0];
    if (!connected) {
      midiStarting.current = undefined;
      setError(
        state.status === 'ready'
          ? state.inputs.length
            ? 'Choose a connected MIDI keyboard to record notes.'
            : 'Connect a MIDI keyboard to record notes.'
          : 'MIDI is unavailable. Check your browser settings and allow access to MIDI devices.',
      );
      return;
    }
    setKeyboard(connected.id);
    return connected.id;
  }

  /** Whether the count-in of a pattern still plays for the one who hears it */
  function countingIn(at?: number) {
    const clock = context.current;
    const recorded = targetRef.current;
    if (!clock || !transport.current || !recorded) return false;
    const heard = heardTime(clock, performance.now(), at);
    return inCountIn(transport.current.tickAt(heard) ?? 0, recorded, project.ppq);
  }

  async function toggleMidi(track: ProjectTrack) {
    if (targetRef.current) {
      stop();
      return;
    }
    if (midiCapture.current || midiStarting.current) {
      finishMidi();
      return;
    }
    if (activeTrackRef.current !== track.id || track.locked) return;
    const request = {};
    midiStarting.current = request;
    const connected = await connectKeyboard(request, track.id);
    if (!connected) return;
    const ready =
      transport.current && context.current?.state === 'running' && !transportPreview.current;
    if (!ready) await play(loop, undefined, undefined, { startingMidi: request });
    if (midiStarting.current !== request || activeTrackRef.current !== track.id) return;
    midiStarting.current = undefined;
    if (
      midiHub()
        .snapshot()
        .inputs.some(({ id }) => id === connected)
    ) {
      setError('');
      startMidi(track.id);
    }
  }

  /** Record the keyboard into a pattern that loops, or end that. */
  async function togglePatternRec(
    track: ProjectTrack,
    pattern: Pattern | undefined,
    create: NewPattern,
  ) {
    if (targetRef.current) {
      const { trackId } = targetRef.current;
      stop();
      if (trackId === track.id) return;
    }
    if (loading || track.locked) return;
    if (activeTrackRef.current !== track.id) activate(track);
    finishMidi();
    const request = {};
    midiStarting.current = request;
    const connected = await connectKeyboard(request, track.id);
    if (!connected) return;
    const added = pattern ? undefined : create();
    if (added) current.current.project = added.project;
    const patternId = pattern?.id ?? added?.patternId;
    // The answer to the browser's question about MIDI may have taken a while.
    const length = current.current.project.patterns.find(({ id }) => id === patternId)?.lengthTicks;
    if (!patternId || !length) {
      midiStarting.current = undefined;
      return;
    }
    const target = {
      trackId: track.id,
      patternId,
      length,
      offset: recSettings.countIn ? project.ppq * 4 : 0,
    };
    await play(false, undefined, undefined, { startingMidi: request, target });
    if (midiStarting.current !== request || targetRef.current !== target) return;
    midiStarting.current = undefined;
    if (
      midiHub()
        .snapshot()
        .inputs.some(({ id }) => id === connected)
    )
      startMidi(track.id);
    else stop();
  }

  // The passes need the track and the length that they began with.
  useEffect(() => {
    if (!target) return;
    const pattern = project.patterns.find(({ id }) => id === target.patternId);
    if (pattern?.lengthTicks !== target.length || recordingTrack !== target.trackId) stop();
  }, [target, project.patterns, recordingTrack]);

  /** Choose what a track plays along with the recording. */
  function back(trackId: string, slot: Slot) {
    setBacking((previous) => {
      const next = new Map(previous);
      if (slot === null) next.delete(trackId);
      else next.set(trackId, slot);
      return next;
    });
    if (targetRef.current) transport.current?.launch(trackId, slot);
  }

  midiInput.current = (data, at) => {
    const track = current.current.project.tracks.find(({ id }) => id === activeTrackRef.current);
    if (!track || track.kind === 'audio') return;
    const clock = context.current;
    if (clock?.state === 'running' && midiCapture.current?.trackId === track.id) {
      const place = midiPlace(at);
      if (place) {
        if (midiCapture.current.advance(place, current.current.midiMode))
          setCurrentMidiMode(current.current.midiMode);
        const strike = (data[0] & 0xf0) === 0x90 && data[2] > 0;
        if (!strike || !countingIn(at)) midiCapture.current.receive(data, place);
      }
    }
    if ((data[0] & 0xf0) === 0x90 && data[2] > 0 && !isMidiTrack(track))
      void audition(track, data[1], FIRST_LOOP, data[2], true);
  };

  const midiInputId = input?.id;
  const keyboardActive =
    recordingTrack !== undefined &&
    tracks.some(({ id, kind }) => id === recordingTrack && kind !== 'audio');
  useEffect(() => {
    if (!midiInputId || !keyboardActive) return;
    return midiHub().listenKeyboard(
      midiInputId,
      (data, at) => midiInput.current(data, at),
      () => {
        silenceKeyboard();
        if (!midiCapture.current) return;
        if (targetRef.current) stop();
        else finishMidi();
        setError('The MIDI keyboard disconnected. Choose an input and start recording again.');
      },
    );
  }, [midiInputId, keyboardActive]);

  useEffect(() => {
    if (!recordingTrack) return;
    const owner = [...tracks, ...projectGroups].find(({ id }) => id === recordingTrack);
    if (!owner || isLocked(owner)) activate();
  }, [tracks, projectGroups, recordingTrack]);

  function silenceKeyboard() {
    keyboardGeneration.current++;
    for (const source of keyboardSources.current) {
      source.stop();
      auditionSources.current.delete(source);
    }
    keyboardSources.current.clear();
  }

  function activate(track?: ChannelOwner) {
    const old = activeTrackRef.current;
    // A pattern belongs to its track, so its recording is not handed over.
    if (targetRef.current) stop();
    silenceKeyboard();
    const next = track?.id === old || (track && isLocked(track)) ? undefined : track?.id;
    const handoff: CapturePlace | undefined = midiCapture.current && midiPlace();
    finishMidi(handoff);
    audioTracks.finish();
    const owner = [...tracks, ...projectGroups].find(({ id }) => id === old);
    if (owner) disarm(owner);
    activeTrackRef.current = next;
    setRecordingTrack(next);
    if (next && track && isTrack(track) && track.kind !== 'audio') {
      if (handoff) startMidi(next, handoff);
      else void midiHub().resume();
    }
  }

  /** The keyboard that is played and what a pass does with the notes that are there */
  function midiControls() {
    return (
      <Fragment>
        {(midi.inputs.length > 1 || (midi.inputs.length > 0 && !input)) && (
          <Dropdown
            label="MIDI keyboard"
            value={input?.id ?? ''}
            placeholder="Choose MIDI input"
            options={midi.inputs.map(({ id, name }) => ({ value: id, label: name }))}
            onChange={(id) => {
              if (targetRef.current) stop();
              else finishMidi();
              silenceKeyboard();
              setKeyboard(id);
            }}
          />
        )}
        <Dropdown<MidiRecordingMode>
          label="MIDI loop recording mode"
          title={midiRecording ? 'Applies from the next pass' : 'MIDI loop recording mode'}
          value={midiMode}
          options={[
            {
              value: 'overdub',
              label:
                midiRecording && currentMidiMode !== midiMode && midiMode === 'overdub'
                  ? 'Overdub next pass'
                  : 'Overdub',
            },
            {
              value: 'replace',
              label:
                midiRecording && currentMidiMode !== midiMode && midiMode === 'replace'
                  ? 'Replace next pass'
                  : 'Replace',
            },
          ]}
          onChange={setMidiMode}
        />
      </Fragment>
    );
  }

  function noteControls(track: ProjectTrack) {
    if (track.kind === 'audio' || recordingTrack !== track.id) return null;
    return (
      <Fragment>
        {midiControls()}
        <button
          type="button"
          aria-pressed={midiRecording === track.id}
          onClick={() => void toggleMidi(track)}
        >
          <span className="record-dot" aria-hidden="true" />
          Note Rec
        </button>
      </Fragment>
    );
  }

  /** Hear a note of a track, for a sampler a slice of one of its loops */
  async function audition(
    track: ProjectTrack,
    pitch: number,
    loop = FIRST_LOOP,
    velocity = 96,
    keyboard = false,
  ) {
    playAsMedia();
    auditionContext.current ??= new AudioContext();
    const clock = auditionContext.current;
    const request = generation.current;
    const keyboardRequest = keyboardGeneration.current;
    const valid = () =>
      request === generation.current &&
      (!keyboard || keyboardRequest === keyboardGeneration.current);
    const addSource = (source: { stop: () => void }) => {
      auditionSources.current.add(source);
      if (keyboard) keyboardSources.current.add(source);
    };
    const removeSource = (source: { stop: () => void }) => {
      auditionSources.current.delete(source);
      keyboardSources.current.delete(source);
    };
    try {
      await clock.resume();
      if (!valid() || clock.state !== 'running') return;
      const channel = channels[tracks.findIndex((item) => item.id === track.id)];
      if (!channel || master === 0 || auditionSources.current.size >= 24) return;
      if (channel.kit) {
        const samples = banks.get(channel.kit) ?? (await decodeKit(channel.kit, clock));
        if (!banks.has(channel.kit))
          setBanks((previous) => new Map(previous).set(channel.kit!, samples));
        const plain = samples.get(pitch);
        if (!valid() || !plain) return;
        const shape = channel.drumShapes?.[drumSound(pitch)];
        const sample = shapeSample(clock, channel.kit, pitch, plain, shape);
        const source = clock.createBufferSource();
        const level = clock.createGain();
        source.buffer = sample.buffer;
        const volume = (channel.drumLevels?.[drumSound(pitch)] ?? 1) * (velocity / 96);
        level.gain.value = sample.level * volume * master * 0.75;
        source.connect(level).connect(clock.destination);
        addSource(source);
        source.onended = () => {
          removeSource(source);
          level.disconnect();
        };
        source.start();
        return;
      }
      if (channel.engine) await channel.engine.engine.load(clock).catch(() => undefined);
      else if (channel.preset === 'acid') await loadHiisi(clock);
      if (!valid()) return;
      const when = clock.currentTime;
      const sound = channel.engine?.engine.create(clock, channel.engine.values, song.bpm);
      if (sound) {
        const level = clock.createGain();
        level.gain.value = master * 0.6;
        sound.node.connect(level).connect(clock.destination);
        addSource(sound);
        const sample = channel.loops?.get(loop);
        sound.sample?.(sample && new Map([[loop, sample]]));
        // A slice is heard whole, a note of a synth for a moment.
        const slice = sample && sliceOfPitch(sample.slices, pitch);
        const seconds = slice ? Math.min(2, slice.frames / sample.sampleRate) : 0.28;
        sound.add({
          start: when,
          end: when + seconds,
          pitch,
          velocity: velocity / 127,
          ...(loop && { loop }),
        });
        sound.finish(() => {
          removeSource(sound);
          level.disconnect();
        });
        return;
      }
      const hiisi =
        !channel.engine && channel.preset === 'acid'
          ? HiisiVoice.create(clock, channel.acid ?? DEFAULT_TB303)
          : undefined;
      if (hiisi) {
        const level = clock.createGain();
        level.gain.value = master * 0.6;
        hiisi.node.connect(level).connect(clock.destination);
        addSource(hiisi);
        hiisi.add({ start: when, end: when + 0.28, pitch, accent: false, slide: false, level: 1 });
        hiisi.finish(() => {
          removeSource(hiisi);
          level.disconnect();
        });
        return;
      }
      const voice = synthVoice(
        clock,
        channel,
        { pitch, velocity, tick: 0, duration: 1 },
        when,
        0.28,
      );
      const envelope = clock.createGain();
      envelope.gain.setValueAtTime(0.0001, when);
      envelope.gain.linearRampToValueAtTime(voice.level * master * 0.6, when + 0.008);
      envelope.gain.exponentialRampToValueAtTime(0.0001, when + 0.28);
      voice.output.connect(envelope).connect(clock.destination);
      addSource(voice.source);
      voice.source.onended = () => {
        removeSource(voice.source);
        voice.output.disconnect();
        envelope.disconnect();
      };
      voice.source.start(when);
      voice.source.stop(when + 0.28);
    } catch {
      if (request === generation.current) setError('Could not audition this note.');
    }
  }

  function change(owner: ChannelOwner, patch: Partial<Channel>) {
    if (
      isLocked(owner) &&
      (patch.preset || patch.acid || patch.filter || patch.tone || patch.engine)
    )
      return;
    const channel = { ...overrides.get(owner.id), ...patch };
    setOverrides(new Map(overrides).set(owner.id, channel));
  }

  /** Drop previews so that the project controls the channel again. */
  function drop(track: ChannelOwner, keys: readonly (keyof Channel)[]) {
    setOverrides((previous) => {
      const rest = { ...previous.get(track.id) };
      for (const key of keys) delete rest[key];
      return new Map(previous).set(track.id, rest);
    });
  }

  /**
   * Save a mixer change and drop its preview so that Undo and Redo control the channel. In Pattern
   * Play this and the other changes of the mixer stay previews, which leaving it takes back.
   */
  function commit(owner: ChannelOwner, mix: Partial<TrackMix>) {
    if (live) return change(owner, mix);
    // The mixer saves a trim alone. One that came back to where it was is no step for Undo.
    const same = mix.trimDb !== undefined && mix.trimDb === (owner.trimDb ?? 0);
    if (!same) {
      if (isTrack(owner)) edit({ type: 'set-track-mix', trackId: owner.id, mix });
      else edit({ type: 'set-group', groupId: owner.id, changes: mix });
    }
    drop(owner, Object.keys(mix) as (keyof TrackMix)[]);
  }

  function commitHiisi(track: ProjectTrack, tb303: Tb303Settings) {
    edit({ type: 'set-track-tb303', trackId: track.id, tb303 });
    drop(track, ['acid']);
  }

  function commitPatch(track: ProjectTrack, patch: InstrumentPatch) {
    edit({ type: 'set-track-patch', trackId: track.id, patch });
    drop(track, ['engine']);
  }

  /** Save a loop of a sampler, and with `place` a pattern that plays it where the song stands. */
  function commitSampler(track: ProjectTrack, loopId: string, sampler: SamplerLoop, place = false) {
    const startTick = Math.floor(beat.get() / bar) * bar;
    edit({
      type: 'set-track-sampler',
      trackId: track.id,
      sampler,
      loopId,
      ...(place && {
        place: {
          pattern: loopPattern(sampler, project, track.id, editorId, loopId),
          startTick: startTick < project.durationTicks ? startTick : 0,
        },
      }),
    });
    drop(track, ['loops']);
  }

  /** Take a loop away from a sampler, after a question where patterns play it. */
  function removeLoop(track: ProjectTrack, loopId: string) {
    const count = loopPatterns(project, track, loopId).length;
    const name = loopName(trackLoops(track).get(loopId)!, project.audio);
    const patterns = count === 1 ? '1 pattern plays' : `${count} patterns play`;
    if (
      count &&
      !window.confirm(
        `${patterns} the loop “${name}”. Remove the loop together with ${count === 1 ? 'it' : 'them'}? Undo brings everything back.`,
      )
    )
      return;
    edit({ type: 'remove-track-loop', trackId: track.id, loopId, withPatterns: count > 0 });
    drop(track, ['loops']);
  }

  function commitFilter(owner: ChannelOwner, filter: TrackFilter) {
    if (live) return change(owner, { filter });
    if (isTrack(owner)) edit({ type: 'set-track-filter', trackId: owner.id, filter });
    else edit({ type: 'set-group', groupId: owner.id, changes: { filter } });
    drop(owner, ['filter']);
  }

  function commitTone(owner: ChannelOwner, tone: ChannelTone) {
    if (live) return change(owner, { tone });
    if (isTrack(owner)) edit({ type: 'set-track-tone', trackId: owner.id, tone });
    else edit({ type: 'set-group', groupId: owner.id, changes: { tone } });
    drop(owner, ['tone']);
  }

  function commitDrumLevels(track: ProjectTrack, levels: DrumLevels) {
    edit({ type: 'set-drum-levels', trackId: track.id, levels });
    drop(track, ['drumLevels']);
  }

  function commitDrumShapes(track: ProjectTrack, shapes: DrumShapes) {
    edit({ type: 'set-drum-shapes', trackId: track.id, shapes });
    drop(track, ['drumShapes']);
  }

  function commitEffects(owner: ChannelOwner, effects: readonly ChannelEffect[]) {
    if (live) return change(owner, { effects });
    if (isTrack(owner)) edit({ type: 'set-track-effects', trackId: owner.id, effects });
    else edit({ type: 'set-group', groupId: owner.id, changes: { effects } });
    drop(owner, ['effects']);
  }

  /** Save one lane, and the filter that has to be on for it to be heard */
  function commitLane(
    owner: ChannelOwner,
    parameter: LaneName,
    points: readonly AutomationPoint[] | undefined,
    filter?: TrackFilter,
  ) {
    const latest = [
      ...current.current.project.tracks,
      ...(current.current.project.groups ?? []),
    ].find(({ id }) => id === owner.id);
    const automation = { ...(latest ?? owner).automation, [parameter]: points };
    if (isTrack(owner))
      edit({ type: 'set-track-automation', trackId: owner.id, automation, filter });
    else
      edit({
        type: 'set-group',
        groupId: owner.id,
        changes: { automation, ...(filter && { filter }) },
      });
  }

  /** The filter that a recording switches on so that its lane is heard */
  function recordingFilter(track: ChannelOwner, parameter: LaneName) {
    if (!filterParameter(track, parameter) || track.filter?.enabled) return undefined;
    return { ...(track.filter ?? DEFAULT_TRACK_FILTER), enabled: true };
  }

  function commitMaster(gain: number) {
    if (live) return setMaster(gain);
    edit({ type: 'set-master-gain', gain });
    setMaster(undefined);
  }

  // Lanes follow the song, so they neither move nor record while a pattern plays alone.
  const playing = mode === 'playing' && !loading && !preview;

  function bypass(track: ChannelOwner, parameter: LaneName, on: boolean) {
    setBypassed((previous) => toggled(previous, laneKey(track, parameter), on));
  }

  function turn(track: ChannelOwner, parameter: LaneName, value: number) {
    const key = laneKey(track, parameter);
    let gesture = gestures.current.get(key);
    const player = transport.current;
    if (activeTrackRef.current !== track.id) return false;
    if (!gesture && armed.has(track.id) && playing && player) {
      gesture = { samples: [], range, parameter, ownerId: track.id };
      gestures.current.set(key, gesture);
      // The row of the track shows what is recorded, also from the mixer or an instrument.
      setParameters((previous) => new Map(previous).set(track.id, parameter));
      const filter = recordingFilter(track, parameter);
      if (filter) change(track, { filter });
    }
    if (!gesture) return false;
    if (player && !gesture.end) {
      gesture.samples.push({ ...player.place(), value });
      const control = laneControl(track, parameter);
      const heard = control ? knobValue(control, value) : value;
      setTouched((previous) => new Map(previous).set(key, heard));
    }
    return true;
  }

  function disarm(owner: ChannelOwner) {
    for (const gesture of gestures.current.values()) {
      if (gesture.ownerId === owner.id) record(owner, gesture.parameter);
    }
    setArmed((previous) => toggled(previous, owner.id, false));
  }

  /** Write a recorded gesture to the lane as one edit. */
  function record(track: ChannelOwner, parameter: LaneName) {
    const key = laneKey(track, parameter);
    const gesture = gestures.current.get(key);
    if (!gesture) return false;
    gestures.current.delete(key);
    drop(track, ['filter']);
    setTouched((previous) => {
      const next = new Map(previous);
      next.delete(key);
      return next;
    });
    const end = gesture.end ?? transport.current?.place();
    if (!end || isLocked(track)) return true;
    const control = laneControl(track, parameter);
    const points = lanePositions(control, lanePoints(track, parameter) ?? NO_POINTS);
    const lane = control?.options
      ? recordSteps(points, gesture.samples, { grid: song.ppq / 4, end: gesture.range.end })
      : recordAutomation(points, gesture.samples, end, {
          range: gesture.range,
          duration: song.duration,
          base: baseValue(track, parameter),
          ramp: song.ppq / 8,
        });
    commitLane(track, parameter, laneValues(control, lane), recordingFilter(track, parameter));
    bypass(track, parameter, false);
    return true;
  }

  const lanes: Lanes = {
    state(track, parameter) {
      if (armed.has(track.id) && !isLocked(track)) return 'armed';
      if (!lanePoints(track, parameter)?.length) return undefined;
      return bypassed.has(laneKey(track, parameter)) ? 'bypassed' : 'automated';
    },
    bypass,
    knob(track, parameter, show, save) {
      const control = laneControl(track, parameter);
      const points = lanePositions(control, lanePoints(track, parameter) ?? NO_POINTS);
      const followed = points.length > 0 && !bypassed.has(laneKey(track, parameter));
      return {
        automation: lanes.state(track, parameter),
        follow: followed
          ? () =>
              // Before the first point the lane has the value of the knob.
              laneAt(
                control,
                points,
                (!preview && transport.current?.position()) || beat.get(),
                baseValue(track, parameter),
              )
          : undefined,
        moving: followed && playing,
        change(value) {
          if (turn(track, parameter, value) || !show) return;
          if (followed) bypass(track, parameter, true);
          show(value);
        },
        commit(value) {
          // A double tap has no length, so it does not record.
          if (record(track, parameter) || (armed.has(track.id) && playing) || !save) return;
          if (followed) bypass(track, parameter, true);
          save(value);
        },
      };
    },
  };

  /** The control that a lane moves: its value, and how it is heard while it turns and saved */
  function turnedBy(owner: ChannelOwner, parameter: LaneName) {
    const channel = channelOf(owner);
    if (parameter === 'volume')
      return {
        value: channel?.gain ?? owner.gain,
        show: (gain: number) => change(owner, { gain }),
        save: (gain: number) => commit(owner, { gain }),
      };
    if (parameter === 'pan')
      return {
        value: laneOfPan(channel?.pan ?? owner.pan),
        show: (value: number) => change(owner, { pan: panOfLane(value) }),
        save: (value: number) => commit(owner, { pan: panOfLane(value) }),
      };
    if (parameter === 'lowCut') {
      const tone = channel?.tone;
      const turned = (cutoff: number): ChannelTone => ({
        ...tone,
        lowCut: { ...DEFAULT_LOW_CUT, ...tone?.lowCut, cutoff },
      });
      return {
        value: tone?.lowCut?.cutoff ?? 0,
        show: (cutoff: number) => change(owner, { tone: turned(cutoff) }),
        save: (cutoff: number) => commitTone(owner, turned(cutoff)),
      };
    }
    const filtered = filterParameter(owner, parameter);
    if (filtered) {
      const filter = { ...(channel?.filter ?? DEFAULT_TRACK_FILTER), enabled: true };
      return {
        value: filter[filtered],
        show: (value: number) => change(owner, { filter: { ...filter, [filtered]: value } }),
        save: (value: number) => commitFilter(owner, { ...filter, [filtered]: value }),
      };
    }
    if (isTrack(owner)) {
      const track = owner;
      const sound = channel?.engine;
      const turned = laneControl(track, parameter);
      if (sound && turned) {
        const { engine, values } = sound;
        const { id } = turned;
        return {
          value: knobPosition(turned, values[id]),
          show: (position: number) =>
            change(track, {
              engine: { engine, values: { ...values, [id]: knobValue(turned, position) } },
            }),
          save: (position: number) =>
            commitPatch(track, turnedPatch(engine, track.patch, id, knobValue(turned, position))),
        };
      }
      if (isControlLane(parameter)) return { value: baseValue(track, parameter) };
      if (parameter !== 'velocity' && sound && soundLanes(track)) {
        const { engine, values } = sound;
        return {
          value: values[parameter],
          show: (value: number) =>
            change(track, { engine: { engine, values: { ...values, [parameter]: value } } }),
          save: (value: number) =>
            commitPatch(track, turnedPatch(engine, track.patch, parameter, value)),
        };
      }
      if (parameter !== 'velocity' && track.presetId === 'acid') {
        const acid = channel?.acid ?? DEFAULT_TB303;
        return {
          value: acid[parameter],
          show: (value: number) => change(track, { acid: { ...acid, [parameter]: value } }),
          save: (value: number) => commitHiisi(track, { ...acid, [parameter]: value }),
        };
      }
    }
    return { value: baseValue(owner, parameter) };
  }

  function automation(track: ChannelOwner) {
    const parameter = shownParameter(track, parameters.get(track.id));
    const points = lanePoints(track, parameter)?.length ?? 0;
    const locked = isLocked(track);
    const on = armed.has(track.id);
    const control = turnedBy(track, parameter);
    const steps = laneSteps(laneControl(track, parameter));
    const isBypassed = bypassed.has(laneKey(track, parameter));
    return (
      <div className="track-automation" role="group" aria-label={track.name + ' automation'}>
        <label>
          Parameter
          <Dropdown
            disabled={locked || touched.size > 0}
            value={parameter}
            options={laneChoices(track, (name) => nameOf(LANE_NAMES, track, name))}
            onChange={(next) => setParameters((previous) => new Map(previous).set(track.id, next))}
          />
        </label>
        <Knob
          key={parameter}
          label={nameOf(KNOB_NAMES, track, parameter)}
          value={control.value}
          step={steps && 1 / steps}
          format={laneFormat(track, parameter)}
          initial={parameter === 'pan' ? 0.5 : parameter === 'lowCut' ? 0 : undefined}
          disabled={locked || (parameter === 'velocity' && !(on && playing))}
          {...lanes.knob(track, parameter, control.show, control.save)}
        />
        <div className="editor-actions">
          <button
            type="button"
            disabled={!points}
            aria-pressed={points > 0 && isBypassed}
            onClick={() => bypass(track, parameter, !isBypassed)}
          >
            Bypass
          </button>
          <button
            type="button"
            disabled={locked || !points}
            onClick={() => commitLane(track, parameter, undefined)}
          >
            Clear lane
          </button>
        </div>
        <small role="status">
          {on
            ? playing
              ? 'Hold and turn the knob to record.'
              : 'Start playback to record.'
            : `${points} ${points === 1 ? 'point' : 'points'} · Turn on Rec to record`}
          {filterParameter(track, parameter) &&
            track.filter?.enabled === false &&
            ' · Filter bypassed'}
          {parameter === 'lowCut' && track.tone?.bypass && ' · Tone bypassed'}
        </small>
      </div>
    );
  }

  const active = mode !== 'stopped';
  const looping = mode === 'playing' && loop && !preview && !launched;
  const playName = live ? 'Play patterns' : 'Play song';
  // The space bar starts what played last, and in Pattern Play only the patterns.
  const spaceLoops = loop && !live;
  const canReturn = live ? patternPlay.active : cursor > 0;
  const stopName = active || live || !cursor ? 'Stop' : 'Back to the start';

  return (
    <div ref={root} className="playback" role="group" aria-label="Playback">
      <div className="transport">
        <div className="button-group" role="group" aria-label="Transport">
          <button
            type="button"
            className="icon-button transport-play"
            aria-label={playName}
            aria-keyshortcuts={spaceLoops ? undefined : 'Space'}
            title={spaceLoops ? playName : `${playName} (Space)`}
            data-on={(mode === 'playing' && !spaceLoops) || undefined}
            disabled={loading || !tracks.length || (live && (active || !patternPlay.active))}
            onClick={() => void play(false)}
          >
            <Icon name="play" />
          </button>
          <button
            type="button"
            className="icon-button transport-loop"
            aria-label="Play loop"
            aria-keyshortcuts={spaceLoops ? 'Space' : undefined}
            title={spaceLoops ? 'Play loop (Space)' : 'Play loop'}
            data-on={looping || undefined}
            disabled={loading || !tracks.length || live}
            onClick={() => void play(true)}
          >
            <Icon name="loop" />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label={mode === 'paused' ? 'Resume' : 'Pause'}
            aria-keyshortcuts={active ? 'Space' : undefined}
            title={mode === 'paused' ? 'Resume (Space)' : 'Pause (Space)'}
            data-on={mode === 'paused' || undefined}
            disabled={loading || !active}
            onClick={() => void pauseOrResume()}
          >
            <Icon name="pause" />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label={stopName}
            title={stopName}
            disabled={!active && !canReturn}
            onClick={() => (active || live ? stop() : seek(0))}
          >
            <Icon name="stop" />
          </button>
        </div>
        <dl className="transport-display" data-running={mode === 'playing' || undefined}>
          <div>
            <dt>{preview ? 'Pattern' : active && loop ? 'Loop' : 'Bar'}</dt>
            <dd>
              <BeatNumber clock={beat} ppq={song.ppq} />
            </dd>
          </div>
          <div>
            <dt>BPM</dt>
            <dd>
              <SyncedTempo bpm={song.bpm} />
            </dd>
          </div>
          <div className="transport-extra">
            <dt>Key</dt>
            <dd>{keyName}</dd>
          </div>
          <div className="transport-extra">
            <dt>Bars</dt>
            <dd>{Number((song.duration / bar).toFixed(2))}</dd>
          </div>
        </dl>
        <SyncMenu />
        <button
          type="button"
          aria-pressed={live}
          title="Launch and mix patterns live, without changing the arrangement"
          disabled={loading || !tracks.length}
          onClick={() => showPatternPlay(!live)}
        >
          Pattern Play
        </button>
        {title}
        {tools}
        {error && <p role="alert">{error}</p>}
        {loading && <p role="status">Loading audio…</p>}
        {savingWav && <p role="status">Saving WAV…</p>}
      </div>
      {wavDialog && <WavDialog source={wavSource(arrangement)} close={() => setWavDialog(false)} />}
      {children({
        audition: (track, pitch, loop) => void audition(track, pitch, loop),
        preview: (pattern) => {
          if (live) return;
          if (!pattern) stop();
          // A running preview moves to the other pattern without a gap.
          else if (preview && active) setPreview(pattern);
          else void play(true, pattern);
        },
        previewing: !!preview && active,
        saveWav: (pattern) => void savePatternWav(pattern),
        savingWav,
        playing: mode === 'playing' && !loading,
        looping,
        playLoop: () => {
          if (!looping && !live) void play(true);
        },
        stop: () => stop(),
        playSong: () => {
          if (!live) void play(false);
        },
        // The marker shows what leaves the master bus, which is behind the clock by its limiter.
        position: () =>
          context.current && !target
            ? transport.current?.tickAt(context.current.currentTime - masterDelay(context.current))
            : undefined,
        heard: (at) =>
          preview || launched || !context.current
            ? undefined
            : transport.current?.tickAt(heardTime(context.current, performance.now(), at)),
        cursor,
        seek,
        audioTracks,
        patternPlay: live && (
          <PatternPlayView
            project={mixedProject}
            play={patternPlay}
            actions={liveActions}
            tick={liveTick}
            running={mode === 'playing' && !loading}
            exit={() => showPatternPlay(false)}
          />
        ),
        patternRec: (track, pattern, create) => (
          <PatternRecControls
            project={project}
            track={track}
            recording={target?.trackId === track.id}
            disabled={loading || track.locked}
            settings={recSettings}
            change={setRecSettings}
            backing={backing}
            back={back}
            toggle={() => void togglePatternRec(track, pattern, create)}
          >
            {midiControls()}
          </PatternRecControls>
        ),
        recordedTick: (patternId) => {
          if (target?.patternId !== patternId) return undefined;
          const tick = liveTick() - target.offset;
          return tick < 0 ? undefined : tick % target.length;
        },
        recordingTrack,
        activateTrack: activate,
        noteControls,
        rack: (
          <InstrumentRack
            project={project}
            channels={channels}
            groups={groups}
            lanes={lanes}
            edit={edit}
            audioPanel={(track) => (
              <AudioPanel track={track} audio={audioTracks} active={recordingTrack === track.id} />
            )}
            samplerPanel={(track, { loops }) => (
              <SamplerPanel
                track={track}
                assets={project.audio}
                audio={audioTracks}
                preview={(loopId, slices) => {
                  const sample = loops?.get(loopId);
                  if (!sample) return;
                  change(track, {
                    loops: new Map(loops).set(loopId, { ...sample, slices }),
                  });
                }}
                commit={(loopId, loop) => commitSampler(track, loopId, loop)}
                toPattern={(loopId, loop) => commitSampler(track, loopId, loop, true)}
                remove={(loopId) => removeLoop(track, loopId)}
                audition={(loopId, pitch) => void audition(track, pitch, loopId)}
              />
            )}
            sounds={{
              preview: change,
              commitMix: commit,
              commitHiisi,
              commitPatch,
              commitDrumLevels,
              commitDrumShapes,
            }}
          />
        ),
        mixer: (
          <Mixer
            project={mixedProject}
            channels={channels}
            groups={groups}
            change={change}
            master={master}
            setMaster={setMaster}
            commit={commit}
            commitMaster={commitMaster}
            commitFilter={commitFilter}
            commitTone={commitTone}
            commitEffects={commitEffects}
            lanes={lanes}
            peak={(place) => transport.current?.peak(place) ?? 0}
            loudness={() => transport.current?.loudness()}
            metering={mode === 'playing' && !loading}
            live={live}
          />
        ),
        armed: (trackId) => armed.has(trackId),
        toggleRecord: (track) => {
          if (armed.has(track.id)) disarm(track);
          else if (activeTrackRef.current === track.id)
            setArmed((previous) => toggled(previous, track.id, true));
        },
        automation,
        lane: (track) => {
          const parameter = shownParameter(track, parameters.get(track.id));
          const control = laneControl(track, parameter);
          return {
            parameter,
            label: controlName(track, parameter) ?? parameter,
            points: lanePositions(control, lanePoints(track, parameter) ?? NO_POINTS),
            base: baseValue(track, parameter),
            bypassed: bypassed.has(laneKey(track, parameter)),
            steps: laneSteps(control),
            format: laneFormat(track, parameter),
            store: (points) => laneValues(control, points),
          };
        },
      })}
    </div>
  );
}
