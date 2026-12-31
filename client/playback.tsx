import {
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { CSSProperties, ReactNode, Ref } from 'react';
import type { DrumShapes } from '../shared/drum-shapes.js';
import type { CompiledArrangement, DrumLevels, Project, ProjectTrack } from '../shared/project.js';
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
  isControlLane,
  ownLanes,
  DEFAULT_MASTER_GAIN,
  DEFAULT_TRACK_FILTER,
} from '../shared/project.js';
import type {
  AutomationParameter,
  AutomationPoint,
  LaneName,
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
import { loadTb303, Tb303Voice } from './tb303-node.js';
import { engineValues } from './engines/engine.js';
import { engineOf, engines } from './engines/registry.js';
import type { InstrumentPatch } from '../shared/instrument-patch.js';
import { FIRST_LOOP, loopName, loopPattern, sliceOfPitch, trackLoops } from '../shared/sampler.js';
import type { SamplerLoop } from '../shared/sampler.js';
import { DEFAULT_TB303 } from '../shared/tb303-settings.js';
import type { Tb303Settings } from '../shared/tb303-settings.js';
import { Transport } from './preview.js';
import { beatClock } from './beat-clock.js';
import type { BeatClock } from './beat-clock.js';
import type { Channel, Mix } from './preview.js';
import { playAsMedia } from './audio-session.js';
import { Icon } from './icons.js';
import { trackColor } from './track-controls.js';
import { Knob } from './knob.js';
import { BackToAutomation, MIX_PARAMETERS } from './automation-lanes.js';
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
import { Fader, formatPan, PanKnob } from './mix-controls.js';
import { InstrumentRack } from './rack/instrument-rack.js';
import { knobPosition, knobValue, turnedPatch } from './rack/patch.js';
import { midiSound, useMidiTracks } from './midi-io/track.js';
import { midiClock, transportSync } from './midi-io/studio.js';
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
  const { muted, solo, gain, pan, presetId } = track;
  const engine = track.channel === 9 ? undefined : engineOf(presetId);
  return {
    ...(engine && { engine: { engine, values: engineValues(engine, track.patch) } }),
    muted,
    solo,
    gain,
    pan,
    preset: defaultPreset(presetId),
    kit: track.channel === 9 ? trackKit(track) : undefined,
    automation: track.automation,
    filter: track.filter,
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
  songKey,
  tracks,
  colorOf,
  channels,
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
}: {
  songKey: Project['key'];
  tracks: readonly ProjectTrack[];
  colorOf: (track: ProjectTrack) => string;
  channels: Channel[];
  change: (index: number, patch: Partial<Channel>) => void;
  master: number;
  setMaster: (value: number) => void;
  commit: (index: number, mix: Partial<TrackMix>) => void;
  commitMaster: (value: number) => void;
  commitFilter: (index: number, filter: TrackFilter) => void;
  commitTone: (index: number, tone: ChannelTone) => void;
  commitEffects: (index: number, effects: readonly ChannelEffect[]) => void;
  lanes: Lanes;
  peak: (track: number | 'master') => number;
  loudness: () => MasterReading | undefined;
  metering: boolean;
}) {
  // The panel below the channels: the tone or the effects of one of them
  const [open, setOpen] = useState<{ track: string; panel: 'tone' | 'effects' }>();
  const panelId = useId();
  const selected = tracks.findIndex((track) => track.id === open?.track);
  const selectedTrack = tracks[selected];
  const panelButton = (track: ProjectTrack, panel: 'tone' | 'effects') => {
    const expanded = open?.track === track.id && open.panel === panel;
    return {
      type: 'button',
      className: 'mixer-effects',
      'aria-expanded': expanded,
      'aria-controls': expanded ? panelId : undefined,
      onClick: () => setOpen(expanded ? undefined : { track: track.id, panel }),
    } as const;
  };
  if (!tracks.length) return null;
  return (
    <div className="channel-mixer">
      <div className="mixer-channels" role="region" aria-label="Mixer channels" tabIndex={0}>
        {tracks.map((track, index) => {
          const channel = channels[index];
          return (
            <div
              key={track.id}
              className="mixer-strip"
              role="group"
              aria-label={track.name}
              style={{ '--track-color': colorOf(track) } as CSSProperties}
            >
              <strong>{track.name}</strong>
              <div className="mixer-pan">
                <PanKnob
                  value={channel.pan}
                  disabled={track.locked}
                  lane={lanes.knob(
                    track,
                    'pan',
                    (value) => change(index, { pan: panOfLane(value) }),
                    (value) => commit(index, { pan: panOfLane(value) }),
                  )}
                />
              </div>
              <Fader
                label="Volume"
                value={channel.gain}
                disabled={track.locked}
                {...lanes.knob(
                  track,
                  'volume',
                  (gain) => change(index, { gain }),
                  (gain) => commit(index, { gain }),
                )}
                meter={<LevelMeter active={metering} read={() => peak(index)} />}
              />
              <div className="mix-switches">
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Mute"
                  title="Mute"
                  data-switch="mute"
                  aria-pressed={channel.muted}
                  onClick={() => commit(index, { muted: !channel.muted })}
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
                  onClick={() => commit(index, { solo: !channel.solo })}
                >
                  S
                </button>
              </div>
              <BackToAutomation track={track} lanes={lanes} parameters={MIX_PARAMETERS} />
              <FilterControls
                track={track}
                filter={channel.filter}
                lanes={lanes}
                preview={(filter) => change(index, { filter })}
                change={(filter) => commitFilter(index, filter)}
              />
              <button {...panelButton(track, 'tone')}>Tone{toneState(track)}</button>
              <button {...panelButton(track, 'effects')}>
                Effects{track.effects?.length ? ` (${track.effects.length})` : ''}
              </button>
            </div>
          );
        })}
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
      {selectedTrack && open?.panel === 'tone' && (
        <ToneControls
          key={selectedTrack.id}
          id={panelId}
          track={selectedTrack}
          tone={channels[selected].tone}
          lanes={lanes}
          preview={(tone) => change(selected, { tone })}
          change={(tone) => commitTone(selected, tone)}
        />
      )}
      {selectedTrack && open?.panel === 'effects' && (
        <EffectControls
          key={selectedTrack.id}
          id={panelId}
          track={selectedTrack}
          tracks={tracks}
          songKey={songKey}
          preview={(effects) => change(selected, { effects })}
          change={(effects) => commitEffects(selected, effects)}
        />
      )}
      <p>
        Mixer changes are part of the project and support Undo. Bypassed automation is for this
        session.
      </p>
    </div>
  );
}

/** A knob that is held while its track records */
interface Gesture {
  samples: (LoopPlace & { value: number })[];
  range: { start: number; end: number };
  /** Set when playback stops before the knob is released */
  end?: LoopPlace;
}

const NO_POINTS: readonly AutomationPoint[] = [];

const laneKey = (track: ProjectTrack, parameter: LaneName) => `${track.id}:${parameter}`;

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
function baseValue(track: ProjectTrack, parameter: LaneName) {
  if (parameter === 'velocity') return 0.5;
  if (parameter === 'volume') return track.gain;
  if (parameter === 'pan') return laneOfPan(track.pan);
  if (parameter === 'lowCut') return track.tone?.lowCut?.cutoff ?? 0;
  const control = laneControl(track, parameter);
  if (control)
    return knobPosition(control, engineValues(engineOf(track.presetId)!, track.patch)[control.id]);
  if (isControlLane(parameter)) return 0;
  if (track.presetId === 'acid') return (track.tb303 ?? DEFAULT_TB303)[parameter];
  const engine = ownLanes(track) && engineOf(track.presetId);
  if (engine) return engineValues(engine, track.patch)[parameter];
  // Only sounds with lanes of their own play the lanes of the other knobs.
  if (parameter !== 'cutoff' && parameter !== 'resonance') return DEFAULT_TB303[parameter];
  return track.filter?.[parameter] ?? (parameter === 'cutoff' ? 1 : 0);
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
function laneFormat(track: ProjectTrack, parameter: LaneName): (value: number) => string {
  const control = laneControl(track, parameter);
  if (control) return (position) => formatPosition(control, position);
  const format = LANE_FORMATS[parameter as AutomationParameter];
  return format ?? ((value) => percent(value) + '%');
}

/** The name of a lane, from a table for the lanes of every track and from the panel for others */
function nameOf(names: Record<AutomationParameter, string>, track: ProjectTrack, lane: LaneName) {
  return controlName(track, lane) ?? names[lane as AutomationParameter];
}

/** The lane that the automation row of a track shows: the chosen one if its sound plays it */
function shownParameter(track: ProjectTrack, chosen: LaneName | undefined) {
  if (chosen && trackLanes(track).includes(chosen)) return chosen;
  return track.kind === 'audio' ? 'volume' : 'cutoff';
}

interface PatternPlace {
  trackId: string;
  patternId: string;
}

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
  /** The instruments of the tracks with their own controls */
  rack: ReactNode;
  /** The recordings of the audio tracks, their import and their recording */
  audioTracks: AudioTracks;
  armed: (trackId: string) => boolean;
  toggleRecord: (track: ProjectTrack) => void;
  automation: (track: ProjectTrack) => ReactNode;
  /** The lane that the automation row of a track shows */
  lane: (track: ProjectTrack) => {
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
  const { tracks } = project;
  useMidiTracks(project.projectId, tracks);
  // The pattern that plays alone in place of the song
  const [preview, setPreview] = useState<PatternPlace>();
  const patternOnly = useMemo(
    () => preview && patternSong(project, preview.trackId, preview.patternId),
    [preview, project],
  );
  const song = patternOnly ?? arrangement;
  const context = useRef<AudioContext | null>(null);
  const transport = useRef<Transport | null>(null);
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
    tickAt: (time) => transport.current?.tickAt(time),
    play: () => play(false),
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
  const channels = useMemo(
    () =>
      tracks.map((track) => {
        const current = {
          ...initialChannel(track),
          loops: samples.get(track.id),
          ...overrides.get(track.id),
        };
        const automation = { ...track.automation };
        for (const parameter of trackLanes(track)) {
          const key = laneKey(track, parameter);
          const value = touched.get(key);
          if (value !== undefined) automation[parameter] = [{ tick: 0, value }];
          else if (bypassed.has(key)) delete automation[parameter];
        }
        return { ...current, automation };
      }),
    [tracks, samples, overrides, touched, bypassed],
  );
  const mix: Mix = useMemo(
    () => ({
      // A pattern is heard on its own: without lanes, which belong to places in the song, and
      // even when its track is muted.
      channels: preview
        ? channels.map((channel) => ({ ...channel, muted: false, solo: false, automation: {} }))
        : channels,
      master,
      kits: banks,
      audio: audioTracks.buffers,
    }),
    [channels, preview, master, banks, audioTracks.buffers],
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
    if (mode === 'stopped' || loading || !transport.current) return;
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
      transport.current.changeLoopRange(start, end, loop);
      setRange({ start, end });
    } catch {
      setError('Too many notes in this playback range.');
    }
  }, [bar, loop, loopBars.start, loopBars.end, mode, loading, song.duration, preview, patternOnly]);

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

  /** Stop, and show the play marker at a tick: where it stood before the song played */
  function stop(tick = cursorTick.current) {
    generation.current++;
    // A take ends with the song and becomes a clip.
    audioTracks.transportStopped();
    if (transport.current) {
      const end = transport.current.place();
      for (const gesture of gestures.current.values()) gesture.end ??= end;
    }
    transport.current?.stop();
    transport.current = null;
    for (const source of auditionSources.current) source.stop();
    auditionSources.current.clear();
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
  async function play(repeat: boolean, pattern?: PatternPlace, begin?: number) {
    if (loading) return;
    const played = pattern ? patternSong(project, pattern.trackId, pattern.patternId) : arrangement;
    if (!played) return;
    const { start, end } = playedRange(repeat, !!pattern, played);
    // The song plays from its marker. A loop that the marker is outside of plays from its start.
    const marker = cursorTick.current;
    const first = !pattern && marker > start && marker < end ? marker : start;
    stop(first);
    setPreview(pattern);
    setLoop(repeat);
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
      await Promise.all([loadTb303(clock), loadEffects(clock).catch(() => undefined)]);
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
      const player = new Transport(
        clock,
        played,
        { start, end, loop: repeat },
        { ...mix, kits: loaded },
        (tick) => {
          beat.set(Math.floor(tick / song.ppq) * song.ppq);
          if (!pattern) playhead(Math.floor(tick / bar) + 1);
        },
        (message) => {
          stop();
          if (message) setError(message);
        },
        first,
        undefined,
        transportSync(clock, begin),
      );
      transport.current = player;
      player.start();
    } catch {
      if (request !== generation.current) return;
      stop();
      setError('Playback unavailable. Check the connection and audio settings, then retry.');
    }
  }

  function seek(tick: number) {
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
    const request = generation.current;
    try {
      const pause = mode === 'playing';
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
        if (loading || !tracks.length) return;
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
        const tick = preview ? undefined : transport.current?.position();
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

  /** Hear a note of a track, for a sampler a slice of one of its loops */
  async function audition(track: ProjectTrack, pitch: number, loop = FIRST_LOOP) {
    playAsMedia();
    auditionContext.current ??= new AudioContext();
    const clock = auditionContext.current;
    const request = generation.current;
    try {
      await clock.resume();
      if (request !== generation.current || clock.state !== 'running') return;
      const channel = channels[tracks.findIndex((item) => item.id === track.id)];
      if (!channel || master === 0 || auditionSources.current.size >= 24) return;
      if (channel.kit) {
        const samples = banks.get(channel.kit) ?? (await decodeKit(channel.kit, clock));
        if (!banks.has(channel.kit))
          setBanks((previous) => new Map(previous).set(channel.kit!, samples));
        const plain = samples.get(pitch);
        if (request !== generation.current || !plain) return;
        const shape = channel.drumShapes?.[drumSound(pitch)];
        const sample = shapeSample(clock, channel.kit, pitch, plain, shape);
        const source = clock.createBufferSource();
        const level = clock.createGain();
        source.buffer = sample.buffer;
        const volume = channel.drumLevels?.[drumSound(pitch)] ?? 1;
        level.gain.value = sample.level * volume * master * 0.75;
        source.connect(level).connect(clock.destination);
        auditionSources.current.add(source);
        source.onended = () => {
          auditionSources.current.delete(source);
          level.disconnect();
        };
        source.start();
        return;
      }
      if (channel.engine) await channel.engine.engine.load(clock).catch(() => undefined);
      else if (channel.preset === 'acid') await loadTb303(clock);
      if (request !== generation.current) return;
      const when = clock.currentTime;
      const sound = channel.engine?.engine.create(clock, channel.engine.values, song.bpm);
      if (sound) {
        const level = clock.createGain();
        level.gain.value = master * 0.6;
        sound.node.connect(level).connect(clock.destination);
        auditionSources.current.add(sound);
        const sample = channel.loops?.get(loop);
        sound.sample?.(sample && new Map([[loop, sample]]));
        // A slice is heard whole, a note of a synth for a moment.
        const slice = sample && sliceOfPitch(sample.slices, pitch);
        const seconds = slice ? Math.min(2, slice.frames / sample.sampleRate) : 0.28;
        sound.add({
          start: when,
          end: when + seconds,
          pitch,
          velocity: 96 / 127,
          ...(loop && { loop }),
        });
        sound.finish(() => {
          auditionSources.current.delete(sound);
          level.disconnect();
        });
        return;
      }
      const tb303 =
        !channel.engine && channel.preset === 'acid'
          ? Tb303Voice.create(clock, channel.acid ?? DEFAULT_TB303)
          : undefined;
      if (tb303) {
        const level = clock.createGain();
        level.gain.value = master * 0.6;
        tb303.node.connect(level).connect(clock.destination);
        auditionSources.current.add(tb303);
        tb303.add({ start: when, end: when + 0.28, pitch, accent: false, slide: false, level: 1 });
        tb303.finish(() => {
          auditionSources.current.delete(tb303);
          level.disconnect();
        });
        return;
      }
      const voice = synthVoice(
        clock,
        channel,
        { pitch, velocity: 96, tick: 0, duration: 1 },
        when,
        0.28,
      );
      const envelope = clock.createGain();
      envelope.gain.setValueAtTime(0.0001, when);
      envelope.gain.linearRampToValueAtTime(voice.level * master * 0.6, when + 0.008);
      envelope.gain.exponentialRampToValueAtTime(0.0001, when + 0.28);
      voice.output.connect(envelope).connect(clock.destination);
      auditionSources.current.add(voice.source);
      voice.source.onended = () => {
        auditionSources.current.delete(voice.source);
        voice.output.disconnect();
        envelope.disconnect();
      };
      voice.source.start(when);
      voice.source.stop(when + 0.28);
    } catch {
      if (request === generation.current) setError('Could not audition this note.');
    }
  }

  function change(index: number, patch: Partial<Channel>) {
    if (
      tracks[index].locked &&
      (patch.preset || patch.acid || patch.filter || patch.tone || patch.engine)
    )
      return;
    const channel = { ...overrides.get(tracks[index].id), ...patch };
    setOverrides(new Map(overrides).set(tracks[index].id, channel));
  }

  /** Drop previews so that the project controls the channel again. */
  function drop(track: ProjectTrack, keys: readonly (keyof Channel)[]) {
    setOverrides((previous) => {
      const rest = { ...previous.get(track.id) };
      for (const key of keys) delete rest[key];
      return new Map(previous).set(track.id, rest);
    });
  }

  /** Save a mixer change and drop its preview so that Undo and Redo control the channel. */
  function commit(index: number, mix: Partial<TrackMix>) {
    const track = tracks[index];
    edit({ type: 'set-track-mix', trackId: track.id, mix });
    drop(track, Object.keys(mix) as (keyof TrackMix)[]);
  }

  function commitTb303(index: number, tb303: Tb303Settings) {
    const track = tracks[index];
    edit({ type: 'set-track-tb303', trackId: track.id, tb303 });
    drop(track, ['acid']);
  }

  function commitPatch(index: number, patch: InstrumentPatch) {
    const track = tracks[index];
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

  function commitFilter(index: number, filter: TrackFilter) {
    const track = tracks[index];
    edit({ type: 'set-track-filter', trackId: track.id, filter });
    drop(track, ['filter']);
  }

  function commitTone(index: number, tone: ChannelTone) {
    const track = tracks[index];
    edit({ type: 'set-track-tone', trackId: track.id, tone });
    drop(track, ['tone']);
  }

  function commitDrumLevels(index: number, levels: DrumLevels) {
    const track = tracks[index];
    edit({ type: 'set-drum-levels', trackId: track.id, levels });
    drop(track, ['drumLevels']);
  }

  function commitDrumShapes(index: number, shapes: DrumShapes) {
    const track = tracks[index];
    edit({ type: 'set-drum-shapes', trackId: track.id, shapes });
    drop(track, ['drumShapes']);
  }

  function commitEffects(index: number, effects: readonly ChannelEffect[]) {
    const track = tracks[index];
    edit({ type: 'set-track-effects', trackId: track.id, effects });
    drop(track, ['effects']);
  }

  /** The filter that a recording switches on so that its lane is heard */
  function recordingFilter(track: ProjectTrack, parameter: LaneName) {
    const filtered = parameter === 'cutoff' || parameter === 'resonance';
    if (!filtered || ownLanes(track) || track.filter?.enabled) return undefined;
    return { ...(track.filter ?? DEFAULT_TRACK_FILTER), enabled: true };
  }

  function commitMaster(gain: number) {
    edit({ type: 'set-master-gain', gain });
    setMaster(undefined);
  }

  // Lanes follow the song, so they neither move nor record while a pattern plays alone.
  const playing = mode === 'playing' && !loading && !preview;

  function bypass(track: ProjectTrack, parameter: LaneName, on: boolean) {
    setBypassed((previous) => toggled(previous, laneKey(track, parameter), on));
  }

  function turn(track: ProjectTrack, parameter: LaneName, value: number) {
    const key = laneKey(track, parameter);
    let gesture = gestures.current.get(key);
    const player = transport.current;
    if (!gesture && armed.has(track.id) && playing && player) {
      gesture = { samples: [], range };
      gestures.current.set(key, gesture);
      // The row of the track shows what is recorded, also from the mixer or an instrument.
      setParameters((previous) => new Map(previous).set(track.id, parameter));
      const filter = recordingFilter(track, parameter);
      if (filter) change(tracks.indexOf(track), { filter });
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

  /** Write a recorded gesture to the lane as one edit. */
  function record(track: ProjectTrack, parameter: LaneName) {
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
    if (!end || track.locked) return true;
    const control = laneControl(track, parameter);
    const points = lanePositions(control, track.automation?.[parameter] ?? NO_POINTS);
    const lane = control?.options
      ? recordSteps(points, gesture.samples, { grid: song.ppq / 4, end: gesture.range.end })
      : recordAutomation(points, gesture.samples, end, {
          range: gesture.range,
          duration: song.duration,
          base: baseValue(track, parameter),
          ramp: song.ppq / 8,
        });
    edit({
      type: 'set-track-automation',
      trackId: track.id,
      automation: { ...track.automation, [parameter]: laneValues(control, lane) },
      filter: recordingFilter(track, parameter),
    });
    bypass(track, parameter, false);
    return true;
  }

  const lanes: Lanes = {
    state(track, parameter) {
      if (armed.has(track.id) && !track.locked) return 'armed';
      if (!track.automation?.[parameter]?.length) return undefined;
      return bypassed.has(laneKey(track, parameter)) ? 'bypassed' : 'automated';
    },
    bypass,
    knob(track, parameter, show, save) {
      const control = laneControl(track, parameter);
      const points = lanePositions(control, track.automation?.[parameter] ?? NO_POINTS);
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
  function turnedBy(track: ProjectTrack, parameter: LaneName) {
    const index = tracks.indexOf(track);
    const channel = channels[index];
    if (parameter === 'volume')
      return {
        value: channel?.gain ?? track.gain,
        show: (gain: number) => change(index, { gain }),
        save: (gain: number) => commit(index, { gain }),
      };
    if (parameter === 'pan')
      return {
        value: laneOfPan(channel?.pan ?? track.pan),
        show: (value: number) => change(index, { pan: panOfLane(value) }),
        save: (value: number) => commit(index, { pan: panOfLane(value) }),
      };
    if (parameter === 'lowCut') {
      const tone = channel?.tone;
      const turned = (cutoff: number): ChannelTone => ({
        ...tone,
        lowCut: { ...DEFAULT_LOW_CUT, ...tone?.lowCut, cutoff },
      });
      return {
        value: tone?.lowCut?.cutoff ?? 0,
        show: (cutoff: number) => change(index, { tone: turned(cutoff) }),
        save: (cutoff: number) => commitTone(index, turned(cutoff)),
      };
    }
    const sound = channel?.engine;
    const turned = laneControl(track, parameter);
    if (sound && turned) {
      const { engine, values } = sound;
      const { id } = turned;
      return {
        value: knobPosition(turned, values[id]),
        show: (position: number) =>
          change(index, {
            engine: { engine, values: { ...values, [id]: knobValue(turned, position) } },
          }),
        save: (position: number) =>
          commitPatch(index, turnedPatch(engine, track.patch, id, knobValue(turned, position))),
      };
    }
    if (isControlLane(parameter)) return { value: baseValue(track, parameter) };
    if (parameter !== 'velocity' && sound && ownLanes(track)) {
      const { engine, values } = sound;
      return {
        value: values[parameter],
        show: (value: number) =>
          change(index, { engine: { engine, values: { ...values, [parameter]: value } } }),
        save: (value: number) =>
          commitPatch(index, turnedPatch(engine, track.patch, parameter, value)),
      };
    }
    if (parameter !== 'velocity' && track.presetId === 'acid') {
      const acid = channel?.acid ?? DEFAULT_TB303;
      return {
        value: acid[parameter],
        show: (value: number) => change(index, { acid: { ...acid, [parameter]: value } }),
        save: (value: number) => commitTb303(index, { ...acid, [parameter]: value }),
      };
    }
    if (parameter === 'cutoff' || parameter === 'resonance') {
      const filter = { ...(channel?.filter ?? DEFAULT_TRACK_FILTER), enabled: true };
      return {
        value: filter[parameter],
        show: (value: number) => change(index, { filter: { ...filter, [parameter]: value } }),
        save: (value: number) => commitFilter(index, { ...filter, [parameter]: value }),
      };
    }
    return { value: baseValue(track, parameter) };
  }

  function automation(track: ProjectTrack) {
    const parameter = shownParameter(track, parameters.get(track.id));
    const points = track.automation?.[parameter]?.length ?? 0;
    const on = armed.has(track.id);
    const control = turnedBy(track, parameter);
    const steps = laneSteps(laneControl(track, parameter));
    const isBypassed = bypassed.has(laneKey(track, parameter));
    return (
      <div className="track-automation" role="group" aria-label={track.name + ' automation'}>
        <label>
          Parameter
          <Dropdown
            disabled={track.locked || touched.size > 0}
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
          disabled={track.locked || (parameter === 'velocity' && !(on && playing))}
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
            disabled={track.locked || !points}
            onClick={() =>
              edit({
                type: 'set-track-automation',
                trackId: track.id,
                automation: { ...track.automation, [parameter]: undefined },
              })
            }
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
          {(parameter === 'cutoff' || parameter === 'resonance') &&
            !ownLanes(track) &&
            track.filter?.enabled === false &&
            ' · Filter bypassed'}
          {parameter === 'lowCut' && track.tone?.bypass && ' · Tone bypassed'}
        </small>
      </div>
    );
  }

  const active = mode !== 'stopped';
  const looping = mode === 'playing' && loop && !preview;

  return (
    <div ref={root} className="playback" role="group" aria-label="Playback">
      <div className="transport">
        <div className="button-group" role="group" aria-label="Transport">
          <button
            type="button"
            className="icon-button transport-play"
            aria-label="Play song"
            aria-keyshortcuts={loop ? undefined : 'Space'}
            title={loop ? 'Play song' : 'Play song (Space)'}
            data-on={(mode === 'playing' && !loop) || undefined}
            disabled={loading || !tracks.length}
            onClick={() => void play(false)}
          >
            <Icon name="play" />
          </button>
          <button
            type="button"
            className="icon-button transport-loop"
            aria-label="Play loop"
            aria-keyshortcuts={loop ? 'Space' : undefined}
            title={loop ? 'Play loop (Space)' : 'Play loop'}
            data-on={looping || undefined}
            disabled={loading || !tracks.length}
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
            aria-label={active || !cursor ? 'Stop' : 'Back to the start'}
            title={active || !cursor ? 'Stop' : 'Back to the start'}
            disabled={!active && !cursor}
            onClick={() => (active ? stop() : seek(0))}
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
          if (!looping) void play(true);
        },
        stop: () => stop(),
        playSong: () => void play(false),
        // The marker shows what leaves the master bus, which is behind the clock by its limiter.
        position: () =>
          context.current
            ? transport.current?.tickAt(context.current.currentTime - masterDelay(context.current))
            : undefined,
        heard: (at) =>
          preview || !context.current
            ? undefined
            : transport.current?.tickAt(heardTime(context.current, performance.now(), at)),
        cursor,
        seek,
        audioTracks,
        rack: (
          <InstrumentRack
            project={project}
            channels={channels}
            lanes={lanes}
            edit={edit}
            audioPanel={(track) => <AudioPanel track={track} audio={audioTracks} />}
            samplerPanel={(track, { loops }) => (
              <SamplerPanel
                track={track}
                assets={project.audio}
                audio={audioTracks}
                preview={(loopId, slices) => {
                  const sample = loops?.get(loopId);
                  if (!sample) return;
                  change(tracks.indexOf(track), {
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
              preview: (track, patch) => change(tracks.indexOf(track), patch),
              commitMix: (track, mix) => commit(tracks.indexOf(track), mix),
              commitTb303: (track, settings) => commitTb303(tracks.indexOf(track), settings),
              commitPatch: (track, patch) => commitPatch(tracks.indexOf(track), patch),
              commitDrumLevels: (track, levels) => commitDrumLevels(tracks.indexOf(track), levels),
              commitDrumShapes: (track, shapes) => commitDrumShapes(tracks.indexOf(track), shapes),
            }}
          />
        ),
        mixer: (
          <Mixer
            songKey={project.key}
            tracks={tracks}
            colorOf={(track) => trackColor(project, track)}
            channels={channels}
            change={change}
            master={master}
            setMaster={setMaster}
            commit={commit}
            commitMaster={commitMaster}
            commitFilter={commitFilter}
            commitTone={commitTone}
            commitEffects={commitEffects}
            lanes={lanes}
            peak={(track) => transport.current?.peak(track) ?? 0}
            loudness={() => transport.current?.loudness()}
            metering={mode === 'playing' && !loading}
          />
        ),
        armed: (trackId) => armed.has(trackId),
        toggleRecord: (track) =>
          setArmed((previous) => toggled(previous, track.id, !previous.has(track.id))),
        automation,
        lane: (track) => {
          const parameter = shownParameter(track, parameters.get(track.id));
          const control = laneControl(track, parameter);
          return {
            parameter,
            label: controlName(track, parameter) ?? parameter,
            points: lanePositions(control, track.automation?.[parameter] ?? NO_POINTS),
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
