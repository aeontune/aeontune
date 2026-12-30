import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { wholeAudioClip } from '../../shared/audio-clips.js';
import { MAX_SOUND_BYTES } from '../../shared/project.js';
import type { AudioAsset, Project, ProjectTrack } from '../../shared/project.js';
import { editorId } from '../editor-controls.js';
import type { EditProject } from '../editor-controls.js';
import {
  audioAsset,
  audioFileProblem,
  bufferChannels,
  decodeAudio,
  decodeSound,
  DEFAULT_DECODE_RATE,
  MAX_AUDIO_SECONDS,
  recordingName,
  soundFile,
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
import { browserSounds } from './store.js';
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

// Decoded sounds by the hash of their file. They outlive the studio page, so going to the project
// list and back keeps them, and an imported project never gets the sound of another one.
const decoded = new Map<string, AudioBuffer>();
const outlines = new Map<string, Float32Array>();
let chosenDevice = '';

function remember(sha256: string, buffer: AudioBuffer) {
  decoded.set(sha256, buffer);
  outlines.set(sha256, blockPeaks(bufferChannels(buffer)));
}

/** How long a take can be, so that its WAV file stays within the size of a sound */
export function takeSeconds(sampleRate: number) {
  const bytesPerSecond = sampleRate * 2 * 3;
  return Math.min(MAX_AUDIO_SECONDS, Math.floor(MAX_SOUND_BYTES.wav / bytesPerSecond) - 1);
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
  store: AudioStore = browserSounds(),
): AudioTracks {
  const current = useRef({ project, edit, controls });
  current.current = { project, edit, controls };
  // The decoded and the missing sounds of the project, by hash
  const [ready, setReady] = useState<ReadonlyMap<string, AudioBuffer>>(new Map());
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

  /** A sound was decoded, for every recording that plays its file. */
  const found = useCallback((key: string) => {
    setMissing((previous) => {
      if (!previous.has(key)) return previous;
      const next = new Set(previous);
      next.delete(key);
      return next;
    });
    setReady((previous) => new Map(previous).set(key, decoded.get(key)!));
  }, []);

  // Every edit makes a new list of recordings. Playback should notice only when it differs.
  const recordings = (project.audio ?? []).map(({ id, file }) => `${id}:${file.sha256}`).join(' ');
  const hashes = useMemo(
    () =>
      new Map(
        recordings
          .split(' ')
          .filter(Boolean)
          .map((item) => item.split(':') as [string, string]),
      ),
    [recordings],
  );
  const wantedSounds = [...new Set(hashes.values())].join(' ');
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    const wanted = new Map(
      (current.current.project.audio ?? []).map(({ file }) => [file.sha256, file]),
    );
    setReady((previous) => {
      const next = new Map(
        [...wanted.keys()].flatMap((key) => (decoded.has(key) ? [[key, decoded.get(key)!]] : [])),
      );
      return next.size === previous.size && [...next].every(([key, b]) => previous.get(key) === b)
        ? previous
        : next;
    });
    for (const [key, { format }] of wanted) {
      if (decoded.has(key) || loading.current.has(key)) continue;
      loading.current.add(key);
      void (async () => {
        try {
          const stored = await store.get(key);
          if (!stored) throw new Error('missing');
          // Opening a project makes no clock: that waits for the first press of Play. Playback
          // resamples a recording that was decoded at another rate.
          const rate = current.current.controls.rate() ?? DEFAULT_DECODE_RATE;
          remember(key, await decodeSound(stored.bytes, format, rate));
          // The list of recordings may have changed while this one loaded.
          if (
            !mounted.current ||
            !current.current.project.audio?.some(({ file }) => file.sha256 === key)
          )
            return;
          found(key);
        } catch {
          // An import of the same file may have brought the sound in the meantime.
          if (mounted.current && !decoded.has(key))
            setMissing((previous) => new Set(previous).add(key));
        } finally {
          loading.current.delete(key);
        }
      })();
    }
  }, [wantedSounds, store, found]);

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
    async ({ file: { sha256 } }: AudioAsset, buffer: AudioBuffer, bytes: ArrayBuffer) => {
      try {
        await store.put({ sha256, bytes });
      } catch {
        throw new Error('This browser could not store the recording. Its storage may be full.');
      }
      remember(sha256, buffer);
      found(sha256);
    },
    [store, found],
  );

  /** Keep a recording in this browser and put it on a track as one clip. */
  const add = useCallback(
    async (
      trackId: string,
      asset: AudioAsset,
      buffer: AudioBuffer,
      bytes: ArrayBuffer,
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
      await keep(asset, buffer, bytes);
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
          await soundFile(bytes),
          buffer,
          bufferChannels(buffer),
        );
        const place = startTick ?? current.current.controls.place();
        const { durationTicks } = current.current.project;
        await add(track.id, asset, buffer, bytes, place >= 0 && place < durationTicks ? place : 0);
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
        const { asset, buffer, loop, notice, bytes } = await readLoop(file, editorId('audio'), {
          rate,
          bpm: project.tempoMap[0].bpm,
        });
        await keep(asset, buffer, bytes);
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
        const bytes = encodeWav(channels, sampleRate);
        const asset = audioAsset(
          editorId('audio'),
          `Recording ${number}`,
          await soundFile(bytes, 'wav'),
          buffer,
          channels,
        );
        await add(active.trackId, asset, buffer, bytes, active.startTick, offset);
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
          limit: window.setTimeout(() => finish(), takeSeconds(clock.sampleRate) * 1000),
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

  const buffers = useMemo(
    () =>
      new Map(
        [...hashes].flatMap(([id, key]): [string, AudioBuffer][] => {
          const buffer = ready.get(key);
          return buffer ? [[id, buffer]] : [];
        }),
      ),
    [hashes, ready],
  );
  const missingIds = useMemo(
    () => new Set([...hashes].flatMap(([id, key]) => (missing.has(key) ? [id] : []))),
    [hashes, missing],
  );

  return useMemo<AudioTracks>(
    () => ({
      buffers,
      state: (audioId) =>
        buffers.has(audioId) ? 'ready' : missingIds.has(audioId) ? 'missing' : 'loading',
      outline(asset, fromFrame, toFrame, columns) {
        const fine = outlines.get(asset.file.sha256);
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
      missingIds,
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
