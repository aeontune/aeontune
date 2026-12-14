import { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { Ref } from 'react';
import type { CompiledArrangement, ProjectTrack } from '../shared/project.js';
import { AUTOMATION_PARAMETERS } from '../shared/project.js';
import type { AutomationParameter } from '../shared/project.js';
import { automationValue, mergeAutomation } from '../shared/automation.js';
import type { EditProject } from './editor-controls.js';
import { decodeKit } from './drum-kit.js';
import type { Kit, Samples } from './drum-kit.js';
import { defaultArpeggio } from '../shared/articulation.js';
import type { Arpeggio } from '../shared/articulation.js';
import { defaultAcid, defaultPreset, presets } from './instruments.js';
import { Transport } from './preview.js';
import type { Channel, Mix } from './preview.js';

export interface PlaybackControls {
  stop: () => void;
  preview: (tick: number) => void;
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
  };
}

const acidControls = [
  ['cutoff', 'Cutoff', 80, 2400, 10, ' Hz'],
  ['resonance', 'Resonance', 0, 18, 1, ' dB'],
  ['decay', 'Decay', 30, 800, 10, ' ms'],
  ['accent', 'Accent', 0, 100, 1, '%'],
  ['slide', 'Slide', 0, 200, 5, ' ms'],
] as const;

function SoundControls({
  channel,
  locked,
  change,
}: {
  channel: Channel;
  locked: boolean;
  change: (patch: Partial<Channel>) => void;
}) {
  const { preset, acid = defaultAcid, arp = defaultArpeggio } = channel;
  if (preset !== 'acid' && preset !== 'arp') return null;
  return (
    <fieldset className="sound-controls" disabled={locked}>
      <legend>{presets[preset].label}</legend>
      {preset === 'acid' ? (
        <>
          {acidControls.map(([key, label, min, max, step, unit]) => (
            <label key={key}>
              {label} · {acid[key]}
              {unit}
              <input
                type="range"
                min={min}
                max={max}
                step={step}
                value={acid[key]}
                onChange={(e) => change({ acid: { ...acid, [key]: e.target.valueAsNumber } })}
              />
            </label>
          ))}
          <p>Overlap bass notes for slides. Velocity above 80 adds accent.</p>
        </>
      ) : (
        <>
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
              onChange={(e) =>
                change({ arp: { ...arp, division: e.target.value === '8' ? 8 : 16 } })
              }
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
          <label>
            Gate · {arp.gate}%
            <input
              type="range"
              min="10"
              max="100"
              step="5"
              value={arp.gate}
              onChange={(e) => change({ arp: { ...arp, gate: e.target.valueAsNumber } })}
            />
          </label>
          <p>Hold notes or chords to arpeggiate them. MIDI exports the original notes.</p>
        </>
      )}
    </fieldset>
  );
}

function Mixer({
  tracks,
  channels,
  change,
}: {
  tracks: readonly ProjectTrack[];
  channels: Channel[];
  change: (index: number, patch: Partial<Channel>) => void;
}) {
  return (
    <details className="mixer">
      <summary>Mixer</summary>
      {tracks.map((track, index) => {
        const channel = channels[index];
        return (
          <div key={track.id} className="mixer-strip" role="group" aria-label={track.name}>
            <strong>{track.name}</strong>
            <div className="mix-switches">
              <button
                type="button"
                aria-pressed={channel.muted}
                onClick={() => change(index, { muted: !channel.muted })}
              >
                Mute
              </button>
              <button
                type="button"
                aria-pressed={channel.solo}
                onClick={() => change(index, { solo: !channel.solo })}
              >
                Solo
              </button>
            </div>
            <label>
              Volume · {Math.round(channel.gain * 100)}%
              <input
                type="range"
                min="0"
                max="1"
                step="0.01"
                value={channel.gain}
                onChange={(e) => change(index, { gain: e.target.valueAsNumber })}
              />
            </label>
            <label>
              Pan ·{' '}
              {channel.pan === 0
                ? 'Center'
                : (channel.pan < 0 ? 'L' : 'R') + Math.round(Math.abs(channel.pan) * 100)}
              <input
                type="range"
                min="-1"
                max="1"
                step="0.01"
                value={channel.pan}
                onChange={(e) => change(index, { pan: e.target.valueAsNumber })}
              />
            </label>
            {track.channel !== 9 && (
              <SoundControls
                channel={channel}
                locked={track.locked}
                change={(patch) => change(index, patch)}
              />
            )}
          </div>
        );
      })}
      <p>Mixer changes apply to this listening session. MIDI exports the original notes.</p>
    </details>
  );
}

export function Playback({
  selected,
  setSelected,
  song,
  tracks,
  controls,
  edit,
  loopBars,
  playhead,
}: {
  selected: Kit;
  setSelected: (kit: Kit) => void;
  song: CompiledArrangement;
  tracks: readonly ProjectTrack[];
  controls: Ref<PlaybackControls>;
  edit: EditProject;
  loopBars: { start: number; end: number };
  playhead: (bar: number) => void;
}) {
  const context = useRef<AudioContext | null>(null);
  const transport = useRef<Transport | null>(null);
  const generation = useRef(0);
  const [mode, setMode] = useState<'stopped' | 'playing' | 'paused'>('stopped');
  const [loop, setLoop] = useState(false);
  const [range, setRange] = useState({ start: 0, end: 0 });
  const [position, setPosition] = useState(0);
  const [cue, setCue] = useState<number>();
  const [error, setError] = useState('');
  const [overrides, setOverrides] = useState(new Map<string, Partial<Channel>>());
  const [automationTarget, setAutomationTarget] = useState('');
  const [parameter, setParameter] = useState<AutomationParameter>('cutoff');
  const [recording, setRecording] = useState<{
    trackId: string;
    parameter: AutomationParameter;
    points: ReadonlyMap<number, number>;
    value: number;
  }>();
  const armed =
    tracks.find((track) => track.id === (recording?.trackId ?? automationTarget)) ?? tracks[0];
  const [master, setMaster] = useState(0.7);

  const [banks, setBanks] = useState<ReadonlyMap<Kit, Samples>>(new Map());
  const [loading, setLoading] = useState(false);

  const bar = song.ppq * 4;
  const channels = useMemo(
    () =>
      tracks.map((track) => {
        const current = { ...initialChannel(track), ...overrides.get(track.id) };
        if (recording?.trackId === track.id && recording.points.size) {
          const { parameter, points } = recording;
          current.automation = {
            ...track.automation,
            [parameter]: mergeAutomation(track.automation?.[parameter] ?? [], points),
          };
        }
        return current;
      }),
    [tracks, overrides, recording],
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
    if (!loop || mode === 'stopped' || loading || !transport.current) return;
    const start = (loopBars.start - 1) * bar;
    const end = Math.min(loopBars.end * bar, song.duration);
    try {
      transport.current.changeLoopRange(start, end);
      setRange({ start, end });
    } catch {
      setError('Too many notes in this loop. Choose a shorter range.');
    }
  }, [bar, loop, loopBars.start, loopBars.end, mode, loading, song.duration]);

  function audio() {
    context.current ??= new AudioContext();
    return context.current;
  }

  function stop(tick = cue ?? 0) {
    generation.current++;
    transport.current?.stop();
    transport.current = null;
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
    };
  }, []);

  function rangeEnd(start: number, length: number) {
    return length ? Math.min(start + length * bar, song.duration) : song.duration;
  }

  async function play(start: number, length: number, repeat = false) {
    if (loading) return;
    stop(start);
    const end = rangeEnd(start, length);
    setRange({ start, end });
    setError('');
    const request = generation.current;
    try {
      const clock = audio();
      setLoading(true);
      setMode('playing');
      await clock.resume();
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

  useImperativeHandle(controls, () => ({
    stop,
    preview: (tick) => {
      setLoop(false);
      void play(tick, 4);
    },
  }));

  function change(index: number, patch: Partial<Channel>) {
    if (tracks[index].locked && (patch.preset || patch.acid || patch.arp)) return;
    const channel = { ...overrides.get(tracks[index].id), ...patch };
    setOverrides(new Map(overrides).set(tracks[index].id, channel));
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

  function saveRecording() {
    if (!recording || !armed || armed.id !== recording.trackId || armed.locked) return;
    if (
      !recording.points.size ||
      edit({
        type: 'set-track-automation',
        trackId: armed.id,
        automation: {
          ...armed.automation,
          [recording.parameter]: mergeAutomation(
            armed.automation?.[recording.parameter] ?? [],
            recording.points,
          ),
        },
      })
    )
      setRecording(undefined);
  }
  function recordValue(value: number) {
    if (
      !recording ||
      !armed ||
      armed.id !== recording.trackId ||
      armed.locked ||
      mode !== 'playing' ||
      !transport.current
    )
      return;
    const tick = Math.min(song.duration - 1, transport.current.position());
    if (!recording.points.has(tick) && recording.points.size >= 4096) return;
    setRecording({ ...recording, value, points: new Map(recording.points).set(tick, value) });
  }

  const first = cue ?? 0;
  const active = mode !== 'stopped';
  const start = active ? range.start : first;
  const loopStart = (loopBars.start - 1) * bar;
  const loopLength = loopBars.end - loopBars.start + 1;
  const end = active ? range.end : loop ? rangeEnd(loopStart, loopLength) : song.duration;
  const barNumber = (tick: number) => Math.floor(tick / bar) + 1;

  return (
    <div className="playback" role="group" aria-label="Playback">
      <div className={active ? 'transport live-transport' : 'transport'}>
        <button
          type="button"
          className="button-primary"
          disabled={loading || !tracks.length}
          onClick={() =>
            active
              ? void pauseOrResume()
              : void play(loop ? loopStart : first, loop ? loopLength : 0, loop)
          }
        >
          {mode === 'stopped' ? 'Play' : mode === 'paused' ? 'Resume' : 'Pause'}
        </button>
        <button type="button" disabled={!active} onClick={() => stop(loop ? loopStart : first)}>
          Stop
        </button>
        <button
          type="button"
          disabled={loading}
          aria-pressed={loop}
          onClick={() => {
            if (active) transport.current?.setLoop(!loop);
            setLoop(!loop);
          }}
        >
          Loop
        </button>
        {!active && tracks.length > 0 && (
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              setLoop(false);
              void play(cue ?? song.sections[1]?.tick ?? 0, 4);
            }}
          >
            Preview 4 bars
          </button>
        )}
        <div className="transport-range">
          <strong>
            Bars {barNumber(!active && loop ? loopStart : start)}–{Math.ceil(end / bar)}
          </strong>
          {active && (
            <span>
              {barNumber(position)} · {(Math.floor(position / song.ppq) % 4) + 1}
            </span>
          )}
        </div>
      </div>
      <div className="transport transport-settings">
        <label>
          {active ? 'Bar' : 'Start bar'} {barNumber(position)}
          <input
            aria-label="Playback bar"
            disabled={loading}
            type="range"
            min="1"
            max={Math.ceil(song.duration / bar)}
            value={barNumber(position)}
            onChange={(event) => {
              const tick = (event.target.valueAsNumber - 1) * bar;
              setCue(tick);
              setLoop(false);
              if (mode === 'playing') void play(tick, 0);
              else stop(tick);
            }}
          />
        </label>
        <label>
          Master · {Math.round(master * 100)}%
          <input
            aria-label="Master volume"
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={master}
            onChange={(event) => {
              setMaster(event.target.valueAsNumber);
            }}
          />
        </label>
      </div>
      {error && <p role="alert">{error}</p>}
      {loading && <p role="status">Loading audio…</p>}
      <div className="studio-audio-tools">
        <details className="editor-panel">
          <summary>Drum kit</summary>
          <div className="kit-controls" role="group" aria-label="Drum kit">
            {(['TR-808', 'TR-909'] as const).map((kit) => (
              <button
                type="button"
                key={kit}
                aria-pressed={selected === kit}
                disabled={loading}
                onClick={() => void selectKit(kit)}
              >
                {kit}
              </button>
            ))}
          </div>
        </details>
        <Mixer tracks={tracks} channels={channels} change={change} />
        {armed && (
          <details className="editor-panel automation-controls">
            <summary>Track automation</summary>
            <div className="fields">
              <label>
                Automation track
                <select
                  disabled={!!recording}
                  value={armed.id}
                  onChange={(event) => setAutomationTarget(event.target.value)}
                >
                  {tracks.map((track) => (
                    <option key={track.id} value={track.id}>
                      {track.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Parameter
                <select
                  disabled={!!recording}
                  value={parameter}
                  onChange={(event) => setParameter(event.target.value as AutomationParameter)}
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
            </div>
            {recording ? (
              <>
                <label>
                  Record {parameter} · {Math.round(recording.value * 100)}%
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    disabled={
                      mode !== 'playing' ||
                      loading ||
                      armed.locked ||
                      armed.id !== recording.trackId
                    }
                    value={recording.value}
                    onChange={(event) => recordValue(event.target.valueAsNumber)}
                  />
                </label>
                <div className="editor-actions">
                  <button
                    type="button"
                    disabled={armed.locked || armed.id !== recording.trackId}
                    onClick={saveRecording}
                  >
                    Save recording
                  </button>
                  <button type="button" onClick={() => setRecording(undefined)}>
                    Discard recording
                  </button>
                </div>
                <p role="status">{recording.points.size} points recorded</p>
              </>
            ) : (
              <>
                <div className="editor-actions">
                  <button
                    type="button"
                    disabled={mode !== 'playing' || loading || armed.locked}
                    onClick={() => {
                      const points = armed.automation?.[parameter] ?? [];
                      const value = automationValue(
                        points,
                        transport.current?.position() ?? 0,
                        parameter === 'cutoff' ? 1 : parameter === 'velocity' ? 0.5 : 0,
                      );
                      setRecording({ trackId: armed.id, parameter, points: new Map(), value });
                    }}
                  >
                    Record automation
                  </button>
                  <button
                    type="button"
                    disabled={armed.locked || !armed.automation?.[parameter]?.length}
                    onClick={() =>
                      edit({
                        type: 'set-track-automation',
                        trackId: armed.id,
                        automation: { ...armed.automation, [parameter]: undefined },
                      })
                    }
                  >
                    Clear lane
                  </button>
                </div>
                <p>
                  {armed.automation?.[parameter]?.length ?? 0} points. Start playback to record.
                </p>
              </>
            )}
          </details>
        )}
      </div>
    </div>
  );
}
