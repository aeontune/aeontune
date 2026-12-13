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
    transport.current?.update(mix);
  }, [mix, mode]);

  function audio() {
    context.current ??= new AudioContext();
    return context.current;
  }

  function stop(tick = 0) {
    generation.current++;
    transport.current?.stop();
    transport.current = null;
    setLoading(false);
    setMode('stopped');
    setPosition(tick);
    setCue(undefined);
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
      void context.current?.close();
    };
  }, []);

  async function play(start: number, excerpt: boolean) {
    if (loading) return;
    stop(start);
    setError('');
    const request = generation.current;
    try {
      const clock = audio();
      setLoading(true);
      setMode('playing');
      await clock.resume();
      if (request !== generation.current) return;
      let buffers = mix.samples;
      if (!samples && song.tracks.some((track) => track.channel === 9 && track.notes.length)) {
        const decoded = await decodeKit(selected, clock);
        if (request !== generation.current) return;
        banks.current.set(selected, decoded);
        buffers = decoded;
      }
      setLoading(false);
      const end = excerpt ? Math.min(start + 4 * bar, song.duration) : song.duration;
      const player = new Transport(
        clock,
        song,
        { start, end, loop },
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

  useImperativeHandle(controls, () => ({ stop, preview: (tick) => void play(tick, true) }));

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

  return (
    <div className="playback" role="group" aria-label="Playback">
      <div className="transport">
        {mode === 'stopped' ? (
          <>
            <button
              type="button"
              className="button-primary"
              disabled={loading}
              onClick={() => void play(position, false)}
            >
              Play
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void play(cue ?? song.sections[1]?.tick ?? 0, true)}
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
            <button type="button" onClick={() => stop()}>
              Stop
            </button>
          </>
        )}
        <button
          type="button"
          disabled={loading || mode !== 'stopped'}
          aria-pressed={loop}
          onClick={() => setLoop(!loop)}
        >
          Loop
        </button>
        <label>
          Bar {Math.floor(position / bar) + 1} · Beat {(Math.floor(position / song.ppq) % 4) + 1}
          <input
            aria-label="Playback bar"
            disabled={loading}
            type="range"
            min="1"
            max={Math.ceil(song.duration / bar)}
            value={Math.floor(position / bar) + 1}
            onChange={(event) => {
              const tick = (event.target.valueAsNumber - 1) * bar;
              if (mode === 'playing') void play(tick, false);
              else {
                stop(tick);
                setCue(tick);
              }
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
