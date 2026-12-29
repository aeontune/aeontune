import { useEffect, useId, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode, Ref } from 'react';
import type { CompiledArrangement, DrumLevels, Project, ProjectTrack } from '../shared/project.js';
import type { ChannelEffect } from '../shared/channel-effects.js';
import { patternSong } from '../shared/pattern-workflow.js';
import {
  AUTOMATION_PARAMETERS,
  DEFAULT_MASTER_GAIN,
  DEFAULT_TRACK_FILTER,
} from '../shared/project.js';
import type { AutomationParameter, AutomationPoint, TrackFilter } from '../shared/project.js';
import { automationValue, recordAutomation } from '../shared/automation.js';
import type { LoopPlace } from '../shared/automation.js';
import type { TrackMix } from '../shared/project-edits.js';
import type { EditProject } from './editor-controls.js';
import { decodeKit, drumSound, KITS, trackKit } from './drum-kit.js';
import type { Kit, Samples } from './drum-kit.js';
import { defaultArpeggio } from '../shared/articulation.js';
import type { Arpeggio } from '../shared/articulation.js';
import { defaultPreset, presets, synthVoice } from './instruments.js';
import { loadTb303, Tb303Voice } from './tb303-node.js';
import { engineProgram, engineValues } from './engines/engine.js';
import { engineOf, engines } from './engines/registry.js';
import type { InstrumentPatch } from '../shared/instrument-patch.js';
import { DEFAULT_TB303 } from '../shared/tb303-settings.js';
import type { Tb303Settings } from '../shared/tb303-settings.js';
import { Transport } from './preview.js';
import type { Channel, Mix } from './preview.js';
import { playAsMedia } from './audio-session.js';
import { Icon } from './icons.js';
import { trackColor } from './track-controls.js';
import { CommitSlider } from './commit-slider.js';
import { Knob } from './knob.js';
import { BackToAutomation, hasFilterLanes, TAKE_OVER_HINT } from './automation-lanes.js';
import type { Lanes } from './automation-lanes.js';
import { DrumLevelControls } from './drum-levels.js';
import { FilterControls } from './filter-controls.js';
import { EffectControls } from './effect-controls.js';
import { formatDecibels, LevelMeter } from './level-meter.js';

export interface PlaybackControls {
  stop: () => void;
}

function initialChannel(track: ProjectTrack): Channel {
  const { muted, solo, gain, pan, role, presetId } = track;
  const engine = track.channel === 9 ? undefined : engineOf(presetId);
  return {
    ...(engine && { engine: { engine, values: engineValues(engine, track.patch) } }),
    muted,
    solo,
    gain,
    pan,
    preset: defaultPreset(role, presetId),
    kit: track.channel === 9 ? trackKit(track) : undefined,
    automation: track.automation,
    filter: track.filter,
    drumLevels: track.drumLevels,
    effects: track.effects,
    acid: track.tb303,
  };
}

const tb303Knobs = [
  ['tuning', 'Tuning', -1],
  ['cutoff', 'Cutoff', 0],
  ['resonance', 'Resonance', 0],
  ['envMod', 'Env mod', 0],
  ['decay', 'Decay', 0],
  ['accent', 'Accent', 0],
] as const;

const percent = (value: number) => String(Math.round(value * 100));

function Tb303Controls({
  track,
  lanes,
  settings,
  change,
  commit,
}: {
  track: ProjectTrack;
  lanes: Lanes;
  settings: Tb303Settings;
  change: (settings: Tb303Settings) => void;
  commit: (settings: Tb303Settings) => void;
}) {
  return (
    <fieldset className="sound-controls" disabled={track.locked}>
      <legend>{presets.acid.label}</legend>
      <label>
        Waveform
        <select
          value={settings.wave}
          onChange={(event) =>
            commit({ ...settings, wave: event.target.value === 'square' ? 'square' : 'saw' })
          }
        >
          <option value="saw">Saw</option>
          <option value="square">Square</option>
        </select>
      </label>
      <div className="knobs">
        {tb303Knobs.map(([key, label, min]) => {
          const preview = (value: number) => change({ ...settings, [key]: value });
          const save = (value: number) => commit({ ...settings, [key]: value });
          return (
            <Knob
              key={key}
              label={label}
              min={min}
              value={settings[key]}
              format={percent}
              initial={DEFAULT_TB303[key]}
              disabled={track.locked}
              {...(key === 'cutoff' || key === 'resonance'
                ? lanes.knob(track, key, preview, save)
                : { change: preview, commit: save })}
            />
          );
        })}
      </div>
      <BackToAutomation track={track} lanes={lanes} />
      <p>
        {hasFilterLanes(track, lanes)
          ? TAKE_OVER_HINT
          : 'Use Accent and Slide on notes. Consecutive accents open the filter further.'}
      </p>
    </fieldset>
  );
}

function ArpeggioControls({
  channel,
  locked,
  change,
}: {
  channel: Channel;
  locked: boolean;
  change: (patch: Partial<Channel>) => void;
}) {
  const { arp = defaultArpeggio } = channel;
  return (
    <fieldset className="sound-controls" disabled={locked}>
      <legend>{presets.arp.label}</legend>
      <label>
        Direction
        <select
          value={arp.direction}
          onChange={(e) =>
            change({ arp: { ...arp, direction: e.target.value as Arpeggio['direction'] } })
          }
        >
          <option value="up">Up</option>
          <option value="down">Down</option>
          <option value="up-down">Up / down</option>
        </select>
      </label>
      <label>
        Rate
        <select
          value={arp.division}
          onChange={(e) => change({ arp: { ...arp, division: e.target.value === '8' ? 8 : 16 } })}
        >
          <option value="8">1/8</option>
          <option value="16">1/16</option>
        </select>
      </label>
      <label>
        Octaves
        <select
          value={arp.octaves}
          onChange={(e) => change({ arp: { ...arp, octaves: Number(e.target.value) } })}
        >
          {[1, 2, 3].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </label>
      <Knob
        label="Gate"
        min={0.1}
        step={0.05}
        value={arp.gate / 100}
        format={(value) => percent(value) + '%'}
        initial={defaultArpeggio.gate / 100}
        disabled={locked}
        change={(gate) => change({ arp: { ...arp, gate: Math.round(gate * 100) } })}
      />
      <p>Hold notes or chords to arpeggiate them. MIDI exports the original notes.</p>
    </fieldset>
  );
}

function Mixer({
  project,
  tracks,
  colorOf,
  channels,
  change,
  master,
  setMaster,
  commit,
  commitMaster,
  commitTb303,
  commitPatch,
  commitFilter,
  commitDrumLevels,
  commitEffects,
  lanes,
  peak,
  metering,
}: {
  project: Project;
  tracks: readonly ProjectTrack[];
  colorOf: (track: ProjectTrack) => string;
  channels: Channel[];
  change: (index: number, patch: Partial<Channel>) => void;
  master: number;
  setMaster: (value: number) => void;
  commit: (index: number, mix: Partial<TrackMix>) => void;
  commitMaster: (value: number) => void;
  commitTb303: (index: number, settings: Tb303Settings) => void;
  commitPatch: (index: number, patch: InstrumentPatch) => void;
  commitFilter: (index: number, filter: TrackFilter) => void;
  commitDrumLevels: (index: number, levels: DrumLevels) => void;
  commitEffects: (index: number, effects: readonly ChannelEffect[]) => void;
  lanes: Lanes;
  peak: (track: number | 'master') => number;
  metering: boolean;
}) {
  const [effectTrack, selectEffectTrack] = useState<string>();
  const effectsId = useId();
  const selectedTrack = tracks.find((track) => track.id === effectTrack);
  if (!tracks.length) return null;
  const order = tracks
    .map((track, index) => ({ track, index }))
    .sort((a, b) => Number(b.track.channel === 9) - Number(a.track.channel === 9));
  return (
    <div className="channel-mixer">
      <div className="mixer-channels" role="region" aria-label="Mixer channels" tabIndex={0}>
        {order.map(({ track, index }) => {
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
                <Knob
                  label="Pan"
                  min={-1}
                  value={channel.pan}
                  format={(pan) =>
                    pan === 0 ? 'Center' : (pan < 0 ? 'L' : 'R') + percent(Math.abs(pan))
                  }
                  initial={0}
                  disabled={track.locked}
                  change={(pan) => change(index, { pan })}
                  commit={(pan) => commit(index, { pan })}
                />
              </div>
              <Fader
                label="Volume"
                value={channel.gain}
                disabled={track.locked}
                change={(gain) => change(index, { gain })}
                commit={(gain) => commit(index, { gain })}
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
              <FilterControls
                track={track}
                filter={channel.filter}
                lanes={lanes}
                preview={(filter) => change(index, { filter })}
                change={(filter) => commitFilter(index, filter)}
              />
              {track.channel === 9 && (
                <DrumLevelControls
                  project={project}
                  track={track}
                  levels={channel.drumLevels}
                  preview={(drumLevels) => change(index, { drumLevels })}
                  change={(levels) => commitDrumLevels(index, levels)}
                />
              )}
              <button
                type="button"
                className="mixer-effects"
                aria-expanded={effectTrack === track.id}
                aria-controls={effectTrack === track.id ? effectsId : undefined}
                onClick={() => selectEffectTrack(effectTrack === track.id ? undefined : track.id)}
              >
                Effects{track.effects?.length ? ` (${track.effects.length})` : ''}
              </button>
              {channel.engine && (
                <select
                  aria-label={`Program of ${track.name}`}
                  disabled={track.locked}
                  value={engineProgram(channel.engine.engine, track.patch)?.id}
                  onChange={(event) =>
                    commitPatch(index, { program: event.target.value, values: {} })
                  }
                >
                  {channel.engine.engine.programs.map(({ id, name, category }) => (
                    <option key={id} value={id}>
                      {category} · {name}
                    </option>
                  ))}
                </select>
              )}
              {!channel.engine &&
                track.channel !== 9 &&
                (channel.preset === 'acid' || channel.preset === 'arp') && (
                  <details>
                    <summary>Sound settings</summary>
                    {channel.preset === 'acid' ? (
                      <Tb303Controls
                        track={track}
                        lanes={lanes}
                        settings={channel.acid ?? DEFAULT_TB303}
                        change={(acid) => change(index, { acid })}
                        commit={(acid) => commitTb303(index, acid)}
                      />
                    ) : (
                      <ArpeggioControls
                        channel={channel}
                        locked={track.locked}
                        change={(patch) => change(index, patch)}
                      />
                    )}
                  </details>
                )}
            </div>
          );
        })}
        <div className="mixer-strip mixer-master" role="group" aria-label="Master">
          <strong>Master</strong>
          <Fader
            label="Master volume"
            value={master}
            change={setMaster}
            commit={commitMaster}
            meter={<LevelMeter active={metering} read={() => peak('master')} />}
          />
        </div>
      </div>
      {selectedTrack && (
        <EffectControls
          key={selectedTrack.id}
          id={effectsId}
          track={selectedTrack}
          preview={(effects) => change(tracks.indexOf(selectedTrack), { effects })}
          change={(effects) => commitEffects(tracks.indexOf(selectedTrack), effects)}
        />
      )}
      <p>
        Mixer changes are part of the project and support Undo. Bright arp settings and bypassed
        automation are for this session.
      </p>
    </div>
  );
}

function Fader({
  label,
  value,
  disabled,
  change,
  commit,
  meter,
}: {
  label: string;
  value: number;
  disabled?: boolean;
  change: (n: number) => void;
  commit: (n: number) => void;
  meter: ReactNode;
}) {
  return (
    <label className="mixer-fader">
      <CommitSlider
        min={0}
        value={value}
        disabled={disabled}
        label={label}
        valueText={formatDecibels(value)}
        change={change}
        commit={commit}
      />
      {meter}
      <span className="mixer-level">{formatDecibels(value)}</span>
    </label>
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

const laneKey = (track: ProjectTrack, parameter: AutomationParameter) => `${track.id}:${parameter}`;

function toggled(set: ReadonlySet<string>, key: string, on: boolean) {
  const next = new Set(set);
  if (on) next.add(key);
  else next.delete(key);
  return next;
}

function baseValue(track: ProjectTrack, parameter: AutomationParameter) {
  if (parameter === 'velocity') return 0.5;
  if (track.presetId === 'acid') return (track.tb303 ?? DEFAULT_TB303)[parameter];
  return track.filter?.[parameter] ?? (parameter === 'cutoff' ? 1 : 0);
}

interface PatternPlace {
  trackId: string;
  patternId: string;
}

export interface TimelineAudio {
  /** Play one pattern alone in a loop, or stop with undefined */
  preview: (pattern: PatternPlace | undefined) => void;
  previewing: boolean;
  playing: boolean;
  /** The tick that plays, in the song or in the previewed pattern */
  position: () => number | undefined;
  audition: (track: ProjectTrack, pitch: number) => void;
  mixer: ReactNode;
  armed: (trackId: string) => boolean;
  toggleRecord: (track: ProjectTrack) => void;
  automation: (track: ProjectTrack) => ReactNode;
  /** The lane that the automation row of a track shows */
  lane: (track: ProjectTrack) => {
    parameter: AutomationParameter;
    points: readonly AutomationPoint[];
    base: number;
    bypassed: boolean;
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
  const [position, setPosition] = useState(0);
  const auditionContext = useRef<AudioContext | null>(null);
  const auditionSources = useRef(new Set<{ stop: () => void }>());
  const [error, setError] = useState('');
  const [overrides, setOverrides] = useState(new Map<string, Partial<Channel>>());
  const [parameters, setParameters] = useState(new Map<string, AutomationParameter>());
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

  const bar = song.ppq * 4;
  const channels = useMemo(
    () =>
      tracks.map((track) => {
        const current = { ...initialChannel(track), ...overrides.get(track.id) };
        const automation = { ...track.automation };
        for (const parameter of AUTOMATION_PARAMETERS) {
          const key = laneKey(track, parameter);
          const value = touched.get(key);
          if (value !== undefined) automation[parameter] = [{ tick: 0, value }];
          else if (bypassed.has(key)) delete automation[parameter];
        }
        return { ...current, automation };
      }),
    [tracks, overrides, touched, bypassed],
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
    }),
    [channels, preview, master, banks],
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

  function stop(tick = 0) {
    generation.current++;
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
    setPosition(tick);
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
      if (context.current) context.current.onstatechange = null;
      void context.current?.close();
      void auditionContext.current?.close();
    };
  }, []);

  async function play(repeat: boolean, pattern?: PatternPlace) {
    if (loading) return;
    const played = pattern ? patternSong(project, pattern.trackId, pattern.patternId) : arrangement;
    if (!played) return;
    const { start, end } = playedRange(repeat, !!pattern, played);
    stop(start);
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
      await loadTb303(clock);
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
          setPosition(Math.floor(tick / song.ppq) * song.ppq);
          if (!pattern) playhead(Math.floor(tick / bar) + 1);
        },
        (message) => {
          stop();
          if (message) setError(message);
        },
      );
      transport.current = player;
      player.start();
    } catch {
      if (request !== generation.current) return;
      stop();
      setError('Playback unavailable. Check the connection and audio settings, then retry.');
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

  useImperativeHandle(controls, () => ({ stop }));

  async function audition(track: ProjectTrack, pitch: number) {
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
        const sample = samples.get(pitch);
        if (request !== generation.current || !sample) return;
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
        sound.add({ start: when, end: when + 0.28, pitch, velocity: 96 / 127 });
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
      (patch.preset || patch.acid || patch.arp || patch.filter || patch.engine)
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

  function commitFilter(index: number, filter: TrackFilter) {
    const track = tracks[index];
    edit({ type: 'set-track-filter', trackId: track.id, filter });
    drop(track, ['filter']);
  }

  function commitDrumLevels(index: number, levels: DrumLevels) {
    const track = tracks[index];
    edit({ type: 'set-drum-levels', trackId: track.id, levels });
    drop(track, ['drumLevels']);
  }

  function commitEffects(index: number, effects: readonly ChannelEffect[]) {
    const track = tracks[index];
    edit({ type: 'set-track-effects', trackId: track.id, effects });
    drop(track, ['effects']);
  }

  /** The filter that a recording switches on so that its lane is heard */
  function recordingFilter(track: ProjectTrack, parameter: AutomationParameter) {
    if (parameter === 'velocity' || track.presetId === 'acid' || track.filter?.enabled)
      return undefined;
    return { ...(track.filter ?? DEFAULT_TRACK_FILTER), enabled: true };
  }

  function commitMaster(gain: number) {
    edit({ type: 'set-master-gain', gain });
    setMaster(undefined);
  }

  // Lanes follow the song, so they neither move nor record while a pattern plays alone.
  const playing = mode === 'playing' && !loading && !preview;

  function bypass(track: ProjectTrack, parameter: AutomationParameter, on: boolean) {
    setBypassed((previous) => toggled(previous, laneKey(track, parameter), on));
  }

  function turn(track: ProjectTrack, parameter: AutomationParameter, value: number) {
    const key = laneKey(track, parameter);
    let gesture = gestures.current.get(key);
    const player = transport.current;
    if (!gesture && armed.has(track.id) && playing && player) {
      gesture = { samples: [], range };
      gestures.current.set(key, gesture);
      const filter = recordingFilter(track, parameter);
      if (filter) change(tracks.indexOf(track), { filter });
    }
    if (!gesture) return false;
    if (player && !gesture.end) {
      gesture.samples.push({ ...player.place(), value });
      setTouched((previous) => new Map(previous).set(key, value));
    }
    return true;
  }

  /** Write a recorded gesture to the lane as one edit. */
  function record(track: ProjectTrack, parameter: AutomationParameter) {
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
    const lane = recordAutomation(track.automation?.[parameter] ?? [], gesture.samples, end, {
      range: gesture.range,
      duration: song.duration,
      base: baseValue(track, parameter),
      ramp: song.ppq / 8,
    });
    edit({
      type: 'set-track-automation',
      trackId: track.id,
      automation: { ...track.automation, [parameter]: lane },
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
    knob(track, parameter, preview, save) {
      const points = track.automation?.[parameter] ?? [];
      const followed = points.length > 0 && !bypassed.has(laneKey(track, parameter));
      return {
        automation: lanes.state(track, parameter),
        follow: followed
          ? () =>
              automationValue(points, (!preview && transport.current?.position()) || position, 0)
          : undefined,
        moving: followed && playing,
        change(value) {
          if (turn(track, parameter, value) || !preview) return;
          if (followed) bypass(track, parameter, true);
          preview(value);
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

  function automation(track: ProjectTrack) {
    const parameter = parameters.get(track.id) ?? 'cutoff';
    const points = track.automation?.[parameter]?.length ?? 0;
    const on = armed.has(track.id);
    const index = tracks.indexOf(track);
    const acid = channels[index]?.acid ?? DEFAULT_TB303;
    const filter = { ...(channels[index]?.filter ?? DEFAULT_TRACK_FILTER), enabled: true };
    const settings = track.presetId === 'acid' ? acid : filter;
    const isBypassed = bypassed.has(laneKey(track, parameter));
    return (
      <div className="track-automation" role="group" aria-label={track.name + ' automation'}>
        <label>
          Parameter
          <select
            disabled={track.locked || touched.size > 0}
            value={parameter}
            onChange={(event) => {
              const next = event.target.value as AutomationParameter;
              setParameters((previous) => new Map(previous).set(track.id, next));
            }}
          >
            {AUTOMATION_PARAMETERS.map((name) => (
              <option key={name} value={name}>
                {name === 'cutoff'
                  ? 'Filter cutoff'
                  : name === 'resonance'
                    ? 'Filter resonance'
                    : 'Velocity scale'}
              </option>
            ))}
          </select>
        </label>
        <Knob
          key={parameter}
          label={parameter[0].toUpperCase() + parameter.slice(1)}
          value={parameter === 'velocity' ? baseValue(track, parameter) : settings[parameter]}
          format={(value) => percent(value) + '%'}
          disabled={track.locked || (parameter === 'velocity' && !(on && playing))}
          {...(parameter === 'velocity'
            ? lanes.knob(track, parameter)
            : track.presetId === 'acid'
              ? lanes.knob(
                  track,
                  parameter,
                  (value) => change(index, { acid: { ...acid, [parameter]: value } }),
                  (value) => commitTb303(index, { ...acid, [parameter]: value }),
                )
              : lanes.knob(
                  track,
                  parameter,
                  (value) => change(index, { filter: { ...filter, [parameter]: value } }),
                  (value) => commitFilter(index, { ...filter, [parameter]: value }),
                ))}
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
          {parameter !== 'velocity' &&
            track.presetId !== 'acid' &&
            track.filter?.enabled === false &&
            ' · Filter bypassed'}
        </small>
      </div>
    );
  }

  const active = mode !== 'stopped';
  const barNumber = (tick: number) => Math.floor(tick / bar) + 1;

  return (
    <div className="playback" role="group" aria-label="Playback">
      <div className="transport">
        <div className="button-group" role="group" aria-label="Transport">
          <button
            type="button"
            className="icon-button transport-play"
            aria-label="Play song"
            title="Play song"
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
            title="Play loop"
            data-on={(mode === 'playing' && loop && !preview) || undefined}
            disabled={loading || !tracks.length}
            onClick={() => void play(true)}
          >
            <Icon name="loop" />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label={mode === 'paused' ? 'Resume' : 'Pause'}
            title={mode === 'paused' ? 'Resume' : 'Pause'}
            data-on={mode === 'paused' || undefined}
            disabled={loading || !active}
            onClick={() => void pauseOrResume()}
          >
            <Icon name="pause" />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label="Stop"
            title="Stop"
            disabled={!active}
            onClick={() => stop()}
          >
            <Icon name="stop" />
          </button>
        </div>
        <dl className="transport-display">
          <div>
            <dt>{preview ? 'Pattern' : active && loop ? 'Loop' : 'Bar'}</dt>
            <dd>
              {barNumber(position)}.{(Math.floor(position / song.ppq) % 4) + 1}
            </dd>
          </div>
          <div>
            <dt>BPM</dt>
            <dd>{song.bpm}</dd>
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
        {title}
        {tools}
        {error && <p role="alert">{error}</p>}
        {loading && <p role="status">Loading audio…</p>}
      </div>
      {children({
        audition: (track, pitch) => void audition(track, pitch),
        preview: (pattern) => {
          if (!pattern) stop();
          // A running preview moves to the other pattern without a gap.
          else if (preview && active) setPreview(pattern);
          else void play(true, pattern);
        },
        previewing: !!preview && active,
        playing: mode === 'playing' && !loading,
        position: () => transport.current?.position(),
        mixer: (
          <Mixer
            project={project}
            tracks={tracks}
            colorOf={(track) => trackColor(project, track)}
            channels={channels}
            change={change}
            master={master}
            setMaster={setMaster}
            commit={commit}
            commitMaster={commitMaster}
            commitTb303={commitTb303}
            commitPatch={commitPatch}
            commitFilter={commitFilter}
            commitDrumLevels={commitDrumLevels}
            commitEffects={commitEffects}
            lanes={lanes}
            peak={(track) => transport.current?.peak(track) ?? 0}
            metering={mode === 'playing' && !loading}
          />
        ),
        armed: (trackId) => armed.has(trackId),
        toggleRecord: (track) =>
          setArmed((previous) => toggled(previous, track.id, !previous.has(track.id))),
        automation,
        lane: (track) => {
          const parameter = parameters.get(track.id) ?? 'cutoff';
          return {
            parameter,
            points: track.automation?.[parameter] ?? NO_POINTS,
            base: baseValue(track, parameter),
            bypassed: bypassed.has(laneKey(track, parameter)),
          };
        },
      })}
    </div>
  );
}
