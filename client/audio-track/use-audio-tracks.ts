import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { wholeAudioClip } from '../../shared/audio-clips.js';
import type { AudioAsset, Project, ProjectTrack } from '../../shared/project.js';
import { editorId } from '../editor-controls.js';
import type { EditProject } from '../editor-controls.js';
import {
  audioAsset,
  audioFileProblem,
  bufferChannels,
  decodeAudio,
  DEFAULT_DECODE_RATE,
  MAX_AUDIO_SECONDS,
  recordingName,
} from './import.js';
import { emptyTrack } from '../../shared/project-edits.js';
import { loopPattern } from '../../shared/sampler.js';
import { importLoop as readLoop } from '../sampler/loop-file.js';
import { blockPeaks, peakColumns } from './peaks.js';
import {
  inputDevices,
  inputProblem,
  openInput,
  roundTripLatency,
  startCapture,
} from './recorder.js';
import type { Capture, InputDevice } from './recorder.js';
import { createAudioStore } from './store.js';
import type { AudioStore } from './store.js';
import { encodeWav } from './wav.js';

/** What the audio tracks need from playback */
export interface AudioTrackControls {
  /** The clock that plays the song, made on the first use */
  clock: () => AudioContext;
  /** The sample rate of the clock, or undefined before a clock exists */
  rate: () => number | undefined;
  /** The tick that plays at a time of the clock, or undefined while nothing plays */
  tickAt: (time: number) => number | undefined;
  /** Start the song where it would start, and resolve when it plays or could not */
  play: () => Promise<void>;
  /** Where a new clip lands while nothing says otherwise: a tick */
  place: () => number;
}

export type AudioState = 'ready' | 'loading' | 'missing';

/** The audio tracks of the open project: their recordings, import and recording */
export interface AudioTracks {
  /** The decoded recordings, for playback */
  buffers: ReadonlyMap<string, AudioBuffer>;
  /** Whether the sound of a recording is at hand in this browser */
  state: (audioId: string) => AudioState;
  /** Peaks from 0 to 1 of a stretch of a recording, one for each column of a drawing */
  outline: (asset: AudioAsset, fromFrame: number, toFrame: number, columns: number) => number[];
  /** Add a file as a clip of a track, at a tick or where new clips land */
  importFile: (track: ProjectTrack, file: File, startTick?: number) => Promise<void>;
  /**
   * Load a file as the loop of a slice sampler. A track without patterns also gets a pattern that
   * plays it.
   */
  importLoop: (track: ProjectTrack, file: File) => Promise<void>;
  /** The track that an import or the end of a recording works on */
  busy: string | undefined;
  /** What went wrong last, by track */
  problem: (trackId: string) => string;
  devices: readonly InputDevice[];
  /** The chosen input, or '' for the default input of the system */
  device: string;
  chooseDevice: (id: string) => void;
  /** Ask the browser again for its inputs, for after a device is plugged in */
  refreshDevices: () => void;
  /** The track that records now */
  recording: string | undefined;
  /** Seconds recorded so far */
  recorded: () => number;
  /** Start recording on a track, which starts the song if it does not play */
  record: (track: ProjectTrack) => Promise<void>;
  /** End the recording and add it as a clip */
  finish: () => void;
  /** The song stopped, so a recording ends with it. */
  transportStopped: () => void;
}

// Decoded recordings outlive the studio page, so going to the project list and back keeps them.
const decoded = new Map<string, AudioBuffer>();
const outlines = new Map<string, Float32Array>();
let chosenDevice = '';

function remember(id: string, buffer: AudioBuffer) {
  decoded.set(id, buffer);
  outlines.set(id, blockPeaks(bufferChannels(buffer)));
}

/** Forget what is decoded. For tests. */
export function forgetDecodedAudio() {
  decoded.clear();
  outlines.clear();
}

export function useAudioTracks(
  project: Project,
  edit: EditProject,
  controls: AudioTrackControls,
  store: AudioStore = defaultStore(),
): AudioTracks {
  const current = useRef({ project, edit, controls });
  current.current = { project, edit, controls };
  const [buffers, setBuffers] = useState<ReadonlyMap<string, AudioBuffer>>(new Map());
  const [missing, setMissing] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<string>();
  const [problems, setProblems] = useState<ReadonlyMap<string, string>>(new Map());
  const [devices, setDevices] = useState<readonly InputDevice[]>([]);
  const [device, setDevice] = useState(chosenDevice);
  const [recording, setRecording] = useState<string>();
  const session = useRef<{
    trackId: string;
    capture: Capture;
    startTick?: number;
    latency: number;
    limit: number;
  }>(undefined);
  const loading = useRef(new Set<string>());
  // Between the press on Record and the answer of the browser about the input
  const starting = useRef(false);

  const fail = useCallback((trackId: string, message: string) => {
    setProblems((previous) => new Map(previous).set(trackId, message));
  }, []);

  const ids = (project.audio ?? []).map(({ id }) => id).join(' ');
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    const wanted = ids ? ids.split(' ') : [];
    setBuffers((previous) => {
      const next = new Map(
        wanted.flatMap((id) => (decoded.has(id) ? [[id, decoded.get(id)!]] : [])),
      );
      return next.size === previous.size && [...next].every(([id, b]) => previous.get(id) === b)
        ? previous
        : next;
    });
    for (const id of wanted) {
      if (decoded.has(id) || loading.current.has(id)) continue;
      loading.current.add(id);
      void (async () => {
        try {
          const stored = await store.get(id);
          if (!stored) throw new Error('missing');
          // Opening a project makes no clock: that waits for the first press of Play. Playback
          // resamples a recording that was decoded at another rate.
          const rate = current.current.controls.rate() ?? DEFAULT_DECODE_RATE;
          remember(id, await decodeAudio(stored.bytes, rate));
          // The list of recordings may have changed while this one loaded.
          if (!mounted.current || !current.current.project.audio?.some((item) => item.id === id))
            return;
          setMissing((previous) => {
            if (!previous.has(id)) return previous;
            const next = new Set(previous);
            next.delete(id);
            return next;
          });
          setBuffers((previous) => new Map(previous).set(id, decoded.get(id)!));
        } catch {
          if (mounted.current) setMissing((previous) => new Set(previous).add(id));
        } finally {
          loading.current.delete(id);
        }
      })();
    }
  }, [ids, store]);

  const refreshDevices = useCallback(() => {
    void inputDevices()
      .then(setDevices)
      .catch(() => setDevices([]));
  }, []);
  useEffect(() => {
    refreshDevices();
    const media = navigator.mediaDevices;
    media?.addEventListener?.('devicechange', refreshDevices);
    return () => media?.removeEventListener?.('devicechange', refreshDevices);
  }, [refreshDevices]);

  /** Keep the sound of a recording in this browser. */
  const keep = useCallback(
    async (asset: AudioAsset, buffer: AudioBuffer, file: { bytes: ArrayBuffer; type: string }) => {
      try {
        await store.put({ id: asset.id, name: asset.name, ...file });
      } catch {
        throw new Error('This browser could not store the recording. Its storage may be full.');
      }
      remember(asset.id, buffer);
      setBuffers((previous) => new Map(previous).set(asset.id, buffer));
    },
    [store],
  );

  /** Keep a recording in this browser and put it on a track as one clip. */
  const add = useCallback(
    async (
      trackId: string,
      asset: AudioAsset,
      buffer: AudioBuffer,
      file: { bytes: ArrayBuffer; type: string },
      startTick: number,
      offsetFrames = 0,
    ) => {
      const { project, edit } = current.current;
      // Fails before anything is stored where the clip has no place.
      const clip = wholeAudioClip(
        project,
        asset,
        { id: editorId('audio-clip'), trackId, startTick },
        offsetFrames,
      );
      await keep(asset, buffer, file);
      if (!edit({ type: 'add-audio-clip', clip, audio: asset }))
        throw new Error('The clip could not be added to this track.');
    },
    [keep],
  );

  const importFile = useCallback(
    async (track: ProjectTrack, file: File, startTick?: number) => {
      const problem = audioFileProblem(file);
      if (problem || track.locked) {
        fail(track.id, problem ?? 'This track is locked.');
        return;
      }
      setBusy(track.id);
      fail(track.id, '');
      try {
        const bytes = await file.arrayBuffer();
        let rate = DEFAULT_DECODE_RATE;
        try {
          rate = current.current.controls.clock().sampleRate;
        } catch {
          // Decoded at the default rate.
        }
        let buffer: AudioBuffer;
        try {
          buffer = await decodeAudio(bytes, rate);
        } catch {
          throw new Error('This file could not be read as MP3 or WAV audio.');
        }
        if (!buffer.length) throw new Error('This file has no sound.');
        if (buffer.duration > MAX_AUDIO_SECONDS)
          throw new Error(`Recordings can be up to ${MAX_AUDIO_SECONDS / 60} minutes long.`);
        const asset = audioAsset(
          editorId('audio'),
          recordingName(file.name),
          buffer,
          bufferChannels(buffer),
        );
        const place = startTick ?? current.current.controls.place();
        const { durationTicks } = current.current.project;
        await add(
          track.id,
          asset,
          buffer,
          { bytes, type: file.type },
          place >= 0 && place < durationTicks ? place : 0,
        );
      } catch (error) {
        fail(track.id, error instanceof Error ? error.message : 'The file could not be imported.');
      } finally {
        setBusy(undefined);
      }
    },
    [add, fail],
  );

  const importLoop = useCallback(
    async (track: ProjectTrack, file: File) => {
      if (track.locked) {
        fail(track.id, 'This track is locked.');
        return;
      }
      setBusy(track.id);
      fail(track.id, '');
      try {
        const { project, controls } = current.current;
        let rate = DEFAULT_DECODE_RATE;
        try {
          rate = controls.clock().sampleRate;
        } catch {
          // Decoded at the default rate.
        }
        const { asset, buffer, loop, notice, ...sound } = await readLoop(file, editorId('audio'), {
          rate,
          bpm: project.tempoMap[0].bpm,
        });
        await keep(asset, buffer, sound.file);
        // The project may have changed while the file was read.
        const { project: now, edit, controls: at } = current.current;
        const bar = now.ppq * 4;
        const place = Math.floor(at.place() / bar) * bar;
        const added = edit({
          type: 'set-track-sampler',
          trackId: track.id,
          sampler: loop,
          audio: asset,
          ...(emptyTrack(now, track) && {
            place: {
              pattern: loopPattern(loop, now, track.id, editorId),
              startTick: place >= 0 && place < now.durationTicks ? place : 0,
            },
          }),
        });
        if (!added) throw new Error('The loop could not be added to this track.');
        if (notice) fail(track.id, notice);
      } catch (error) {
        fail(track.id, error instanceof Error ? error.message : 'The file could not be imported.');
      } finally {
        setBusy(undefined);
      }
    },
    [fail, keep],
  );

  const finish = useCallback(() => {
    const active = session.current;
    if (!active) return;
    session.current = undefined;
    window.clearTimeout(active.limit);
    setRecording(undefined);
    setBusy(active.trackId);
    void (async () => {
      try {
        const { channels, sampleRate } = await active.capture.stop();
        const frames = channels[0]?.length ?? 0;
        const offset = Math.round(active.latency * sampleRate);
        if (active.startTick === undefined || frames - offset < sampleRate * 0.05)
          throw new Error('Nothing was recorded.');
        const { project, controls } = current.current;
        const taken = new Set((project.audio ?? []).map(({ name }) => name));
        let number = 1;
        while (taken.has(`Recording ${number}`)) number++;
        const buffer = controls.clock().createBuffer(channels.length, frames, sampleRate);
        channels.forEach((channel, index) => buffer.copyToChannel(channel, index));
        const asset = audioAsset(editorId('audio'), `Recording ${number}`, buffer, channels);
        await add(
          active.trackId,
          asset,
          buffer,
          { bytes: encodeWav(channels, sampleRate), type: 'audio/wav' },
          active.startTick,
          offset,
        );
      } catch (error) {
        fail(
          active.trackId,
          error instanceof Error ? error.message : 'The recording could not be kept.',
        );
      } finally {
        setBusy(undefined);
      }
    })();
  }, [add, fail]);

  const record = useCallback(
    async (track: ProjectTrack) => {
      if (session.current || starting.current || track.locked) return;
      starting.current = true;
      fail(track.id, '');
      let stream: MediaStream | undefined;
      try {
        stream = await openInput(chosenDevice);
        refreshDevices();
        const { controls } = current.current;
        const clock = controls.clock();
        await clock.resume();
        if (controls.tickAt(clock.currentTime) === undefined) await controls.play();
        if (current.current.controls.tickAt(clock.currentTime) === undefined)
          throw new Error('Playback did not start, so nothing was recorded.');
        const capture = await startCapture(clock, stream);
        const [input] = stream.getAudioTracks();
        const active = {
          trackId: track.id,
          capture,
          startTick: undefined as number | undefined,
          latency: roundTripLatency(clock, input?.getSettings?.() ?? {}),
          limit: window.setTimeout(() => finish(), MAX_AUDIO_SECONDS * 1000),
        };
        session.current = active;
        setRecording(track.id);
        void capture.started.then((time) => {
          // The clip lands on the tick that played when the first sample arrived.
          active.startTick = current.current.controls.tickAt(time);
        });
      } catch (error) {
        for (const item of stream?.getTracks() ?? []) item.stop();
        fail(track.id, inputProblem(error));
      } finally {
        starting.current = false;
      }
    },
    [fail, finish, refreshDevices],
  );

  // Leaving the studio closes the input without keeping the take.
  useEffect(
    () => () => {
      const active = session.current;
      session.current = undefined;
      if (active) {
        window.clearTimeout(active.limit);
        void active.capture.stop().catch(() => undefined);
      }
    },
    [],
  );

  return useMemo<AudioTracks>(
    () => ({
      buffers,
      state: (audioId) =>
        buffers.has(audioId) ? 'ready' : missing.has(audioId) ? 'missing' : 'loading',
      outline(asset, fromFrame, toFrame, columns) {
        const fine = outlines.get(asset.id);
        if (fine) {
          // The decoded recording may have another rate than the one that the project names.
          const scale = fine.length / asset.frames;
          return peakColumns(fine, fromFrame * scale, toFrame * scale, columns);
        }
        const scale = asset.peaks.length / asset.frames;
        return peakColumns(asset.peaks, fromFrame * scale, toFrame * scale, columns).map(
          (peak) => peak / 255,
        );
      },
      importFile,
      importLoop,
      busy,
      problem: (trackId) => problems.get(trackId) ?? '',
      devices,
      device,
      chooseDevice(id) {
        chosenDevice = id;
        setDevice(id);
      },
      refreshDevices,
      recording,
      recorded: () => session.current?.capture.seconds() ?? 0,
      record,
      finish,
      transportStopped: finish,
    }),
    [
      buffers,
      missing,
      importFile,
      importLoop,
      busy,
      problems,
      devices,
      device,
      refreshDevices,
      recording,
      record,
      finish,
    ],
  );
}

let shared: AudioStore | undefined;
function defaultStore() {
  shared ??= createAudioStore();
  return shared;
}
