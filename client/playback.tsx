import { useEffect, useId, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { ReactNode, Ref } from 'react';
import type { CompiledArrangement, ProjectTrack } from '../shared/project.js';
import { AUTOMATION_PARAMETERS, DEFAULT_MASTER_GAIN } from '../shared/project.js';
import type { AutomationParameter } from '../shared/project.js';
import { automationValue, mergeAutomation } from '../shared/automation.js';
import type { TrackMix } from '../shared/project-edits.js';
import type { EditProject } from './editor-controls.js';
import { decodeKit } from './drum-kit.js';
import type { Kit, Samples } from './drum-kit.js';
import { defaultArpeggio } from '../shared/articulation.js';
import type { Arpeggio } from '../shared/articulation.js';
import { defaultPreset, presets, synthVoice } from './instruments.js';
import { loadTb303, Tb303Voice } from './tb303-node.js';
import { DEFAULT_TB303 } from '../shared/tb303-settings.js';
import type { Tb303Settings } from '../shared/tb303-settings.js';
import { Transport } from './preview.js';
import type { Channel, Mix } from './preview.js';
import { playAsMedia } from './audio-session.js';
import { CommitSlider } from './commit-slider.js';
import { Knob } from './knob.js';
import { FilterControls } from './filter-controls.js';
import { EffectControls } from './effect-controls.js';
import { formatDecibels, LevelMeter } from './level-meter.js';

export interface PlaybackControls {
  stop: () => void;
}

function initialChannel(track: ProjectTrack): Channel {
  const { muted, solo, gain, pan, role, presetId } = track;
  const kit = presetId === 'tr-808' ? 'TR-808' : presetId === 'tr-909' ? 'TR-909' : undefined;
  return {
    muted,
    solo,
    gain,
    pan,
    preset: defaultPreset(role, presetId),
    kit,
    automation: track.automation,
    filter: track.filter,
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

function Tb303Controls({
  track,
  settings,
  change,
  commit,
}: {
  track: ProjectTrack;
  settings: Tb303Settings;
  change: (settings: Tb303Settings) => void;
  commit: (settings: Tb303Settings) => void;
}) {
  const automated = (['cutoff', 'resonance'] as const).filter(
    (name) => track.automation?.[name]?.length,
  );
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
        {tb303Knobs.map(([key, label, min]) => (
          <Knob
            key={key}
            label={label}
            min={min}
            value={settings[key]}
            text={String(Math.round(settings[key] * 100))}
            initial={DEFAULT_TB303[key]}
            disabled={track.locked}
            change={(value) => change({ ...settings, [key]: value })}
            commit={(value) => commit({ ...settings, [key]: value })}
          />
        ))}
      </div>
      <p>
        {automated.length
          ? `The ${automated.join(' and ')} automation of this track overrides the knob.`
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
        text={arp.gate + '%'}
        initial={defaultArpeggio.gate / 100}
        disabled={locked}
        change={(gate) => change({ arp: { ...arp, gate: Math.round(gate * 100) } })}
      />
      <p>Hold notes or chords to arpeggiate them. MIDI exports the original notes.</p>
    </fieldset>
  );
}

function Mixer({
  tracks,
  channels,
  change,
  master,
  setMaster,
  commit,
  commitMaster,
  commitTb303,
  edit,
  peak,
  metering,
}: {
  tracks: readonly ProjectTrack[];
  channels: Channel[];
  change: (index: number, patch: Partial<Channel>) => void;
  master: number;
  setMaster: (value: number) => void;
  commit: (index: number, mix: Partial<TrackMix>) => void;
  commitMaster: (value: number) => void;
  commitTb303: (index: number, settings: Tb303Settings) => void;
  edit: EditProject;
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
            <div key={track.id} className="mixer-strip" role="group" aria-label={track.name}>
              <strong>{track.name}</strong>
              <div className="mixer-pan">
                <Knob
                  label="Pan"
                  min={-1}
                  value={channel.pan}
                  text={
                    channel.pan === 0
                      ? 'Center'
                      : (channel.pan < 0 ? 'L' : 'R') + Math.round(Math.abs(channel.pan) * 100)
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
                  aria-pressed={channel.muted}
                  onClick={() => commit(index, { muted: !channel.muted })}
                >
                  Mute
                </button>
                <button
                  type="button"
                  aria-pressed={channel.solo}
                  onClick={() => commit(index, { solo: !channel.solo })}
                >
                  Solo
                </button>
              </div>
              <FilterControls
                track={track}
                change={(filter) => edit({ type: 'set-track-filter', trackId: track.id, filter })}
              />
              <button
                type="button"
                aria-expanded={effectTrack === track.id}
                aria-controls={effectTrack === track.id ? effectsId : undefined}
                onClick={() => selectEffectTrack(effectTrack === track.id ? undefined : track.id)}
              >
                Effects{track.effects?.length ? ` (${track.effects.length})` : ''}
              </button>
              {track.channel !== 9 && (channel.preset === 'acid' || channel.preset === 'arp') && (
                <details>
                  <summary>Sound settings</summary>
                  {channel.preset === 'acid' ? (
                    <Tb303Controls
                      track={track}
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
          change={(effects) =>
            edit({ type: 'set-track-effects', trackId: selectedTrack.id, effects })
          }
        />
      )}
      <p>
        Mixer changes are part of the project and support Undo. Bright arp settings are for this
        session.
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

interface AutomationTake {
  armed: boolean;
  parameter: AutomationParameter;
  points: ReadonlyMap<number, number>;
  value: number;
}

export interface TimelineAudio {
  audition: (track: ProjectTrack, pitch: number) => void;
  drumKit: ReactNode;
  mixer: ReactNode;
  armed: (trackId: string) => boolean;
  toggleRecord: (track: ProjectTrack) => void;
  automation: (track: ProjectTrack) => ReactNode;
}

export function Playback({
  selected,
  setSelected,
  song,
  tracks,
  masterGain = DEFAULT_MASTER_GAIN,
  controls,
  edit,
  loopBars,
  playhead,
  children,
}: {
  selected: Kit;
  setSelected: (kit: Kit) => void;
  song: CompiledArrangement;
  tracks: readonly ProjectTrack[];
  masterGain?: number;
  controls: Ref<PlaybackControls>;
  edit: EditProject;
  loopBars: { start: number; end: number };
  playhead: (bar: number) => void;
  children: (audio: TimelineAudio) => ReactNode;
}) {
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
  const [takes, setTakes] = useState(new Map<string, AutomationTake>());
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
        const take = takes.get(track.id);
        if (take?.points.size) {
          const { parameter, points } = take;
          return {
            ...current,
            automation: {
              ...track.automation,
              [parameter]: mergeAutomation(track.automation?.[parameter] ?? [], points),
            },
          };
        }
        return current;
      }),
    [tracks, overrides, takes],
  );
  const samples = banks.get(selected);
  const mix: Mix = useMemo(
    () => ({ channels, master, samples: samples ?? new Map(), kits: banks }),
    [channels, master, samples, banks],
  );

  useEffect(() => {
    transport.current?.update(mix, song);
  }, [mix, song, loading]);

  useEffect(() => {
    if (mode === 'stopped' || loading || !transport.current) return;
    const start = loop ? (loopBars.start - 1) * bar : 0;
    const end = loop ? Math.min(loopBars.end * bar, song.duration) : song.duration;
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
  }, [bar, loop, loopBars.start, loopBars.end, mode, loading, song.duration]);

  function audio() {
    playAsMedia();
    context.current ??= new AudioContext();
    return context.current;
  }

  function stop(tick = 0) {
    generation.current++;
    transport.current?.stop();
    transport.current = null;
    for (const source of auditionSources.current) source.stop();
    auditionSources.current.clear();
    setLoading(false);
    setMode('stopped');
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

  async function play(repeat: boolean) {
    if (loading) return;
    const start = repeat ? (loopBars.start - 1) * bar : 0;
    const end = repeat ? Math.min(loopBars.end * bar, song.duration) : song.duration;
    stop(start);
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
      if (request !== generation.current) return;
      const loaded = new Map(banks);
      if (repeat || song.tracks.some((track) => track.channel === 9)) {
        const needed = (['TR-808', 'TR-909'] as const).filter((kit) => !loaded.has(kit));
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
        song,
        { start, end, loop: repeat },
        { ...mix, samples: loaded.get(selected) ?? mix.samples, kits: loaded },
        (tick) => {
          setPosition(Math.floor(tick / song.ppq) * song.ppq);
          playhead(Math.floor(tick / bar) + 1);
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
      if (channel.preset === 'acid') await loadTb303(clock);
      if (request !== generation.current) return;
      const when = clock.currentTime;
      const tb303 =
        channel.preset === 'acid'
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
    if (tracks[index].locked && (patch.preset || patch.acid || patch.arp)) return;
    const channel = { ...overrides.get(tracks[index].id), ...patch };
    setOverrides(new Map(overrides).set(tracks[index].id, channel));
  }

  /** Save a mixer change and drop its preview so that Undo and Redo control the channel. */
  function commit(index: number, mix: Partial<TrackMix>) {
    const track = tracks[index];
    edit({ type: 'set-track-mix', trackId: track.id, mix });
    setOverrides((previous) => {
      const rest = { ...previous.get(track.id) };
      for (const key of Object.keys(mix) as (keyof TrackMix)[]) delete rest[key];
      return new Map(previous).set(track.id, rest);
    });
  }

  function commitTb303(index: number, tb303: Tb303Settings) {
    const track = tracks[index];
    edit({ type: 'set-track-tb303', trackId: track.id, tb303 });
    setOverrides((previous) => {
      const rest = { ...previous.get(track.id) };
      delete rest.acid;
      return new Map(previous).set(track.id, rest);
    });
  }

  function commitMaster(gain: number) {
    edit({ type: 'set-master-gain', gain });
    setMaster(undefined);
  }

  async function selectKit(kit: Kit) {
    if (loading || selected === kit) return;
    setError('');
    if (!transport.current) {
      setSelected(kit);
      return;
    }
    const request = generation.current;
    try {
      setLoading(true);
      const decoded = banks.get(kit) ?? (await decodeKit(kit, audio()));
      if (request !== generation.current) return;
      setBanks(new Map(banks).set(kit, decoded));
      setSelected(kit);
    } catch {
      if (request === generation.current) setError('Could not load ' + kit + '. Try again.');
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }

  function discardRecording(track: ProjectTrack) {
    setTakes((previous) => {
      const next = new Map(previous);
      next.delete(track.id);
      return next;
    });
  }

  function toggleRecord(track: ProjectTrack) {
    if (track.locked) return;
    const parameter = parameters.get(track.id) ?? 'cutoff';
    const fallback =
      parameter === 'velocity'
        ? 0.5
        : track.presetId === 'acid'
          ? (track.tb303 ?? DEFAULT_TB303)[parameter]
          : (track.filter?.[parameter] ?? (parameter === 'cutoff' ? 1 : 0));
    const value = automationValue(
      track.automation?.[parameter] ?? [],
      transport.current?.position() ?? 0,
      fallback,
    );
    setTakes((previous) => {
      const next = new Map(previous);
      const take = next.get(track.id);
      if (take?.armed && take.points.size === 0) next.delete(track.id);
      else
        next.set(
          track.id,
          take
            ? { ...take, armed: !take.armed }
            : { armed: true, parameter, points: new Map(), value },
        );
      return next;
    });
  }

  function saveRecording(track: ProjectTrack, take: AutomationTake) {
    if (track.locked) return;
    if (
      !take.points.size ||
      edit({
        type: 'set-track-automation',
        trackId: track.id,
        automation: {
          ...track.automation,
          [take.parameter]: mergeAutomation(track.automation?.[take.parameter] ?? [], take.points),
        },
      })
    )
      discardRecording(track);
  }

  function recordValue(track: ProjectTrack, value: number) {
    if (track.locked || mode !== 'playing' || loading || !transport.current) return;
    const tick = Math.min(song.duration - 1, transport.current.position());
    setTakes((previous) => {
      const take = previous.get(track.id);
      if (!take?.armed || (!take.points.has(tick) && take.points.size >= 4096)) return previous;
      return new Map(previous).set(track.id, {
        ...take,
        value,
        points: new Map(take.points).set(tick, value),
      });
    });
  }

  function automation(track: ProjectTrack) {
    const take = takes.get(track.id);
    const parameter = take?.parameter ?? parameters.get(track.id) ?? 'cutoff';
    return (
      <div className="track-automation" role="group" aria-label={track.name + ' automation'}>
        <label>
          Parameter
          <select
            disabled={!!take || track.locked}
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
        {take ? (
          <>
            <Knob
              label={'Record ' + parameter}
              value={take.value}
              text={Math.round(take.value * 100) + '%'}
              disabled={!take.armed || track.locked || mode !== 'playing' || loading}
              change={(value) => recordValue(track, value)}
            />
            <div className="editor-actions">
              <button
                type="button"
                disabled={track.locked || !take.points.size}
                onClick={() => saveRecording(track, take)}
              >
                Save recording
              </button>
              <button type="button" onClick={() => discardRecording(track)}>
                Discard recording
              </button>
            </div>
            <small role="status">
              {take.points.size} points recorded
              {take.armed && mode !== 'playing' && ' · Start playback to record'}
              {parameter !== 'velocity' &&
                track.presetId !== 'acid' &&
                track.filter?.enabled === false &&
                ' · Filter bypassed'}
            </small>
          </>
        ) : (
          <>
            <button
              type="button"
              disabled={track.locked || !track.automation?.[parameter]?.length}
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
            <small>
              {track.automation?.[parameter]?.length ?? 0} points · Arm Record to capture changes
            </small>
          </>
        )}
      </div>
    );
  }

  const active = mode !== 'stopped';
  const barNumber = (tick: number) => Math.floor(tick / bar) + 1;

  return (
    <div className="playback" role="group" aria-label="Playback">
      <div className={active ? 'transport live-transport' : 'transport'}>
        <button
          type="button"
          className="button-primary"
          disabled={loading || !tracks.length}
          onClick={() => void play(false)}
        >
          Play song
        </button>
        <button type="button" disabled={loading || !tracks.length} onClick={() => void play(true)}>
          Play loop
        </button>
        {active && (
          <button type="button" disabled={loading} onClick={() => void pauseOrResume()}>
            {mode === 'paused' ? 'Resume' : 'Pause'}
          </button>
        )}
        <button type="button" disabled={!active} onClick={() => stop()}>
          Stop
        </button>
        {active && (
          <div className="transport-range">
            <strong>
              {loop ? 'Loop' : 'Song'} · {barNumber(range.start)}–{Math.ceil(range.end / bar)}
            </strong>
            <span>
              {barNumber(position)} · {(Math.floor(position / song.ppq) % 4) + 1}
            </span>
          </div>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {loading && <p role="status">Loading audio…</p>}
      {children({
        audition: (track, pitch) => void audition(track, pitch),
        drumKit: (
          <label className="project-drum-kit">
            Project kit
            <select
              value={selected}
              disabled={loading}
              onChange={(event) => void selectKit(event.target.value as Kit)}
            >
              <option>TR-808</option>
              <option>TR-909</option>
            </select>
          </label>
        ),
        mixer: (
          <Mixer
            tracks={tracks}
            channels={channels}
            change={change}
            master={master}
            setMaster={setMaster}
            commit={commit}
            commitMaster={commitMaster}
            commitTb303={commitTb303}
            edit={edit}
            peak={(track) => transport.current?.peak(track) ?? 0}
            metering={mode === 'playing' && !loading}
          />
        ),
        armed: (trackId) => takes.get(trackId)?.armed === true,
        toggleRecord,
        automation,
      })}
    </div>
  );
}
