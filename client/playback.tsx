import { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { Ref } from 'react';
import type { CompiledArrangement, ProjectTrack } from '../shared/project.js';
import { decodeKit } from './drum-kit.js';
import type { Kit, Samples } from './drum-kit.js';
import { defaultPreset, presets } from './instruments.js';
import type { Preset } from './instruments.js';
import { Transport } from './preview.js';
import type { Channel, Mix } from './preview.js';

export interface PlaybackControls {
  stop: () => void;
  preview: (tick: number) => void;
}

function initialChannel(track: ProjectTrack): Channel {
  const { muted, solo, gain, pan, role, presetId } = track;
  return { muted, solo, gain, pan, preset: defaultPreset(role, presetId) };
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
              <label>
                Sound
                <select
                  value={channel.preset}
                  onChange={(e) => change(index, { preset: e.target.value as Preset })}
                >
                  {Object.entries(presets).map(([id, sound]) => (
                    <option key={id} value={id}>
                      {sound.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        );
      })}
      <p>Mixer changes apply to this listening session.</p>
    </details>
  );
}

export function Playback({
  selected,
  setSelected,
  song,
  tracks,
  controls,
}: {
  selected: Kit;
  setSelected: (kit: Kit) => void;
  song: CompiledArrangement;
  tracks: readonly ProjectTrack[];
  controls: Ref<PlaybackControls>;
}) {
  const context = useRef<AudioContext | null>(null);
  const transport = useRef<Transport | null>(null);
  const generation = useRef(0);
  const [mode, setMode] = useState<'stopped' | 'playing' | 'paused'>('stopped');
  const [loop, setLoop] = useState(false);
  const [bars, setBars] = useState(4);
  const [range, setRange] = useState({ start: 0, end: 0 });
  const [position, setPosition] = useState(0);
  const [cue, setCue] = useState<number>();
  const [error, setError] = useState('');
  const [overrides, setOverrides] = useState(new Map<string, Channel>());
  const [master, setMaster] = useState(0.7);

  const banks = useRef(new Map<Kit, Samples>());
  const [loading, setLoading] = useState(false);

  const bar = song.ppq * 4;
  const channels = useMemo(
    () => tracks.map((track) => overrides.get(track.id) ?? initialChannel(track)),
    [tracks, overrides],
  );
  const samples = banks.current.get(selected);
  const mix: Mix = useMemo(
    () => ({ channels, master, samples: samples ?? new Map() }),
    [channels, master, samples],
  );

  useEffect(() => {
    transport.current?.update(mix, song);
  }, [mix, song, loading]);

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
    setLoop(false);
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
      let buffers = mix.samples;
      if (!samples && song.tracks.some((track) => track.channel === 9)) {
        const decoded = await decodeKit(selected, clock);
        if (request !== generation.current) return;
        banks.current.set(selected, decoded);
        buffers = decoded;
      }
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
        { ...mix, samples: buffers },
        (tick) => setPosition(Math.floor(tick / song.ppq) * song.ppq),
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

  useImperativeHandle(controls, () => ({ stop, preview: (tick) => void play(tick, 4) }));

  function change(index: number, patch: Partial<Channel>) {
    const channel = { ...channels[index], ...patch };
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
      const decoded = banks.current.get(kit) ?? (await decodeKit(kit, audio()));
      if (request !== generation.current) return;
      banks.current.set(kit, decoded);
      setSelected(kit);
    } catch {
      if (request === generation.current) setError('Could not load ' + kit + '. Try again.');
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }

  const first = cue ?? 0;
  const active = mode !== 'stopped';
  const start = active ? range.start : first;
  const end = active ? range.end : rangeEnd(first, bars);
  const barNumber = (tick: number) => Math.floor(tick / bar) + 1;
  const canLoop = end - start >= song.ppq / 4;

  return (
    <div className="playback" role="group" aria-label="Playback">
      <div className={active ? 'transport live-transport' : 'transport'}>
        {!active ? (
          <>
            <button
              type="button"
              className="button-primary"
              disabled={loading || !canLoop}
              onClick={() => void play(first, bars, true)}
            >
              Play loop
            </button>
            <button type="button" disabled={loading} onClick={() => void play(first, 0)}>
              Play
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void play(cue ?? song.sections[1]?.tick ?? 0, 4)}
            >
              Preview 4 bars
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="button-primary"
              disabled={loading}
              onClick={() => void pauseOrResume()}
            >
              {mode === 'paused' ? 'Resume' : 'Pause'}
            </button>
            <button type="button" onClick={() => stop(first)}>
              Stop
            </button>
            <button
              type="button"
              disabled={loading || !canLoop}
              aria-pressed={loop}
              onClick={() => {
                transport.current?.setLoop(!loop);
                setLoop(!loop);
              }}
            >
              Loop
            </button>
          </>
        )}
        <div className="transport-range">
          <strong>
            Bars {barNumber(start)}–{Math.ceil(end / bar)}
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
              if (mode === 'playing')
                void play(tick, loop ? bars : 0, loop && song.duration - tick >= song.ppq / 4);
              else stop(tick);
            }}
          />
        </label>
        <label>
          Loop length
          <select disabled={active} value={bars} onChange={(e) => setBars(Number(e.target.value))}>
            {[1, 2, 4, 8, 16].map((n) => (
              <option key={n} value={n}>
                {n} {n === 1 ? 'bar' : 'bars'}
              </option>
            ))}
            <option value="0">To end</option>
          </select>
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
      <div className="kit-controls" role="group" aria-label="Drum kit">
        <strong>Drum kit</strong>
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
        {loading && <span role="status">Loading audio…</span>}
      </div>
      <Mixer tracks={tracks} channels={channels} change={change} />
    </div>
  );
}
