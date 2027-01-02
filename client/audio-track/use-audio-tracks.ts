import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { audioTicks, audioTrackImports, wholeAudioClip } from '../../shared/audio-clips.js';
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
  roomProblem,
  soundFile,
  wavSeconds,
} from './import.js';
import { importReport, inNameOrder, keepStored, readFiles } from './import-files.js';
import type { ImportProgress } from './import-files.js';
import { emptyTrack } from '../../shared/project-edits.js';
import { FIRST_LOOP, loopPattern, trackLoops } from '../../shared/sampler.js';
import { importLoop as readLoop } from '../sampler/loop-file.js';
import { blockPeaks, peakColumns } from './peaks.js';
import {
  inputDevices,
  inputProblem,
  openInput,
  roundTripLatency,
  startCapture,
} from './recorder.js';
import type { Capture, InputDevice, Recorded } from './recorder.js';
import { browserSounds } from './store.js';
import type { AudioStore } from './store.js';
import { encodeWav } from './wav.js';
import { takeFrameRange } from './take-range.js';
import type { CapturePlace } from '../midi-io/recording.js';

export type WavMode = 'new-take' | 'layer';

interface WavSession {
  trackId: string;
  projectId: string;
  capture: Capture;
  clock: AudioContext;
  firstTime?: number;
  firstPlace?: CapturePlace;
  latency: number;
  mode: WavMode;
  pass: number;
  saved: Promise<void>;
  limit: number;
}

/** What the audio tracks need from playback */
export interface AudioTrackControls {
  /** The clock that plays the song, made on the first use */
  clock: () => AudioContext;
  /** The sample rate of the clock, or undefined before a clock exists */
  rate: () => number | undefined;
  /** The tick that plays at a time of the clock, or undefined while nothing plays */
  capturePlace: (time?: number) => CapturePlace | undefined;
  isActive: (id: string) => boolean;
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
  /**
   * Add a file as a clip of a track, at a tick or where new clips land. Several files get an audio
   * track each, all from the same tick and in one step, and the track takes the first one while it
   * is empty.
   */
  importFiles: (track: ProjectTrack, files: readonly File[], startTick?: number) => Promise<void>;
  /** The file that an import of several is at */
  importing: ImportProgress | undefined;
  /**
   * Load a file as a loop of a slice sampler, in place of the one with the ID or as a new one. A
   * track without patterns also gets a pattern that plays it. Resolves to whether it was loaded.
   */
  importLoop: (track: ProjectTrack, file: File, loopId?: string) => Promise<boolean>;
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
  finish: (startingWav?: boolean) => void;
  advance: () => void;
  mode: WavMode;
  setMode: (mode: WavMode) => void;
  /** The song stopped, so a recording ends with it. */
  transportStopped: () => void;
}

// Decoded sounds by the hash of their file. They outlive the studio page, so going to the project
// list and back keeps them, and an imported project never gets the sound of another one.
const decoded = new Map<string, AudioBuffer>();
const outlines = new Map<string, Float32Array>();
let chosenDevice = '';
/** The project that the decoded sounds were kept for last */
let decodedFor = '';

const decodedBytes = (channels: number, frames: number) => channels * frames * 4;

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
  const [importing, setImporting] = useState<ImportProgress>();
  // An import of several files takes a while, and a second one would share its memory.
  const reading = useRef(false);
  const [problems, setProblems] = useState<ReadonlyMap<string, string>>(new Map());
  const [devices, setDevices] = useState<readonly InputDevice[]>([]);
  const [device, setDevice] = useState(chosenDevice);
  const [recording, setRecording] = useState<string>();
  const [mode, setMode] = useState<WavMode>('new-take');
  const session = useRef<WavSession>(undefined);
  const saving = useRef(false);
  const loading = useRef(new Set<string>());
  // The token is invalidated even if the microphone permission prompt is still open.
  const starting = useRef<symbol>(undefined);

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
    // Undo may bring back any sound of this project. Those of another project only take memory.
    if (decodedFor !== project.projectId) {
      decodedFor = project.projectId;
      const used = new Set((current.current.project.audio ?? []).map(({ file }) => file.sha256));
      for (const key of [...decoded.keys()]) {
        if (used.has(key)) continue;
        decoded.delete(key);
        outlines.delete(key);
      }
    }
  }, [project.projectId]);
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

  /** Read and decode a file, or say why it cannot be a recording. */
  const read = useCallback(async (file: File, others: readonly AudioAsset[] = []) => {
    const problem = audioFileProblem(file);
    if (problem) throw new Error(problem);
    const tooLong = `Recordings can be up to ${MAX_AUDIO_SECONDS / 60} minutes long.`;
    const bytes = await file.arrayBuffer().catch((): never => {
      throw new Error('This file could not be read.');
    });
    if ((wavSeconds(bytes) ?? 0) > MAX_AUDIO_SECONDS) throw new Error(tooLong);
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
    if (buffer.duration > MAX_AUDIO_SECONDS) throw new Error(tooLong);
    const asset = audioAsset(
      editorId('audio'),
      recordingName(file.name),
      await soundFile(bytes),
      buffer,
      bufferChannels(buffer),
    );
    const sounds = new Map(
      [...(current.current.project.audio ?? []), ...others, asset].map(
        ({ file, channels, frames, sampleRate }) => [
          file.sha256,
          { file, decoded: decodedBytes(channels, (frames / sampleRate) * rate) },
        ],
      ),
    );
    const full = roomProblem([...sounds.values()]);
    if (full) throw new Error(full);
    return { asset, buffer, bytes };
  }, []);

  /** The tick where an import starts: the given one, or where the song stands, inside the project */
  const importTick = useCallback((startTick?: number) => {
    const place = startTick ?? current.current.controls.place();
    return place >= 0 && place < current.current.project.durationTicks ? place : 0;
  }, []);

  const importFiles = useCallback(
    async (track: ProjectTrack, files: readonly File[], startTick?: number) => {
      if (!files.length) return;
      if (track.locked) {
        fail(track.id, 'This track is locked.');
        return;
      }
      if (reading.current) {
        fail(track.id, 'Another import is still running.');
        return;
      }
      reading.current = true;
      setBusy(track.id);
      fail(track.id, '');
      const { projectId } = current.current.project;
      // Another project may be open once the files are read, and it must not get them.
      const here = () => mounted.current && current.current.project.projectId === projectId;
      try {
        if (files.length === 1) {
          const { asset, buffer, bytes } = await read(files[0]);
          if (!here()) return;
          await add(track.id, asset, buffer, bytes, importTick(startTick));
          return;
        }
        // The song may play on while the files are read, and all of them start together.
        const tick = importTick(startTick);
        const assets: AudioAsset[] = [];
        const stored = new Map<string, File>();
        const { recordings, failed } = await readFiles(
          inNameOrder(files),
          async (file) => {
            const { asset, buffer, bytes } = await read(file, assets);
            await keep(asset, buffer, bytes);
            assets.push(asset);
            stored.set(asset.file.sha256, file);
            return asset;
          },
          (file, name) => setImporting({ trackId: track.id, file, files: files.length, name }),
          here,
        );
        if (!here()) return;
        const { project, edit } = current.current;
        if (recordings.length) {
          const imports = audioTrackImports(project, track.id, recordings, tick, editorId);
          if (!edit({ type: 'import-audio-tracks', imports }))
            throw new Error('The recordings could not be added to the project.');
          await keepStored(store, stored);
        }
        const cut = recordings.filter(
          (asset) => tick + audioTicks(project, asset, asset.frames) > project.durationTicks,
        ).length;
        fail(track.id, importReport(files.length, failed, cut));
      } catch (error) {
        fail(track.id, error instanceof Error ? error.message : 'The file could not be imported.');
      } finally {
        reading.current = false;
        setBusy(undefined);
        setImporting(undefined);
      }
    },
    [add, fail, importTick, keep, read, store],
  );

  const importLoop = useCallback(
    async (track: ProjectTrack, file: File, loopId = FIRST_LOOP) => {
      if (track.locked) {
        fail(track.id, 'This track is locked.');
        return false;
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
        // The name that the user gave a loop stays when another file takes its place.
        const target = now.tracks.find(({ id }) => id === track.id);
        const name = target && trackLoops(target).get(loopId)?.name;
        const added = edit({
          type: 'set-track-sampler',
          trackId: track.id,
          sampler: { ...loop, ...(name && { name }) },
          loopId,
          audio: asset,
          ...(emptyTrack(now, track) && {
            place: {
              pattern: loopPattern(loop, now, track.id, editorId, loopId),
              startTick: place >= 0 && place < now.durationTicks ? place : 0,
            },
          }),
        });
        if (!added) throw new Error('The loop could not be added to this track.');
        if (notice) fail(track.id, notice);
        return true;
      } catch (error) {
        fail(track.id, error instanceof Error ? error.message : 'The file could not be imported.');
        return false;
      } finally {
        setBusy(undefined);
      }
    },
    [fail, keep],
  );

  const saveTake = useCallback(
    async (active: WavSession, tick: number, maxTicks: number, group: string, take: Recorded) => {
      const here = () => mounted.current && current.current.project.projectId === active.projectId;
      if (!here()) return;
      const { channels, sampleRate } = take;
      const frames = channels[0]?.length ?? 0;
      if (frames === 0 || maxTicks <= 0) return;
      const usedNames = new Set((current.current.project.audio ?? []).map(({ name }) => name));
      let number = 1;
      while (usedNames.has(`Take ${number}`)) number++;
      const buffer = active.clock.createBuffer(channels.length, frames, sampleRate);
      channels.forEach((channel, index) => buffer.copyToChannel(channel, index));
      const bytes = encodeWav(channels, sampleRate);
      const asset = audioAsset(
        editorId('audio'),
        `Take ${number}`,
        await soundFile(bytes, 'wav'),
        buffer,
        channels,
      );
      const soundSizes = new Map(
        [...(current.current.project.audio ?? []), asset].map(({ file, channels, frames }) => [
          file.sha256,
          { file, decoded: decodedBytes(channels, frames) },
        ]),
      );
      const full = roomProblem([...soundSizes.values()]);
      if (full) throw new Error(full);
      const clip = wholeAudioClip(current.current.project, asset, {
        id: editorId('audio-clip'),
        trackId: active.trackId,
        startTick: tick,
      });
      await keep(asset, buffer, bytes);
      if (!here()) return;
      if (
        !current.current.edit({
          type: 'add-audio-clip',
          audio: asset,
          clip: {
            ...clip,
            durationTicks: Math.min(clip.durationTicks, maxTicks),
            takeGroupId: group,
          },
          selectTake: active.mode === 'new-take',
        })
      )
        throw new Error('The take could not be added to this track.');
    },
    [keep],
  );

  const flush = useCallback(
    (active: WavSession, cutoff?: number) => {
      const { firstTime, firstPlace, capture, clock, latency } = active;
      if (firstTime === undefined || !firstPlace) return;
      const available = Math.round(capture.seconds() * clock.sampleRate);
      const endFrame =
        cutoff === undefined
          ? available
          : Math.min(available, Math.round((cutoff - firstTime) * clock.sampleRate));
      const group = firstPlace.loop
        ? `wav-${firstPlace.start}-${firstPlace.end}`
        : `wav-${firstPlace.tick}-${firstPlace.end}`;
      while (true) {
        const { pass } = active;
        const { from, limit } = takeFrameRange({
          firstTime,
          firstBoundary: firstPlace.boundary,
          period: firstPlace.period,
          pass,
          latency,
          sampleRate: clock.sampleRate,
        });
        if (from >= endFrame || (cutoff === undefined && (!firstPlace.loop || limit > endFrame)))
          break;
        const to = Math.min(endFrame, limit);
        if (to <= from) break;
        active.pass++;
        const tick = pass === 0 ? firstPlace.tick : firstPlace.start;
        const take = capture.slice(from, to);
        active.saved = active.saved
          .then(() => saveTake(active, tick, firstPlace.end - tick, group, take))
          .catch((error: unknown) =>
            fail(
              active.trackId,
              error instanceof Error ? error.message : 'The take could not be kept.',
            ),
          );
        if (!firstPlace.loop || to === endFrame) break;
      }
    },
    [saveTake, fail],
  );

  const advance = useCallback(() => {
    const active = session.current;
    if (active) flush(active);
  }, [flush]);

  const finish = useCallback(
    (startingWav = false) => {
      if (!startingWav) starting.current = undefined;
      const active = session.current;
      if (!active) return;
      session.current = undefined;
      const cutoff = active.clock.currentTime;
      window.clearTimeout(active.limit);
      setRecording(undefined);
      saving.current = true;
      setBusy(active.trackId);
      void (async () => {
        try {
          await active.capture.stop();
          flush(active, cutoff);
          await active.saved;
        } catch (error) {
          fail(
            active.trackId,
            error instanceof Error ? error.message : 'The recording could not be kept.',
          );
        } finally {
          saving.current = false;
          setBusy(undefined);
        }
      })();
    },
    [flush, fail],
  );

  const record = useCallback(
    async (track: ProjectTrack) => {
      if (session.current || starting.current || saving.current || track.locked) return;
      const { projectId } = current.current.project;
      const token = Symbol();
      starting.current = token;
      const valid = () =>
        starting.current === token &&
        mounted.current &&
        current.current.project.projectId === projectId &&
        current.current.controls.isActive(track.id);
      fail(track.id, '');
      let stream: MediaStream | undefined;
      try {
        stream = await openInput(chosenDevice);
        if (!valid()) return;
        refreshDevices();
        const { controls } = current.current;
        const clock = controls.clock();
        await clock.resume();
        if (!valid()) return;
        if (!controls.capturePlace()) await controls.play();
        if (!valid()) return;
        if (!controls.capturePlace())
          throw new Error('Playback did not start, so nothing was recorded.');
        const capture = await startCapture(clock, stream);
        const timing = controls.capturePlace();
        if (!valid() || !timing) {
          await capture.stop();
          return;
        }
        const [input] = stream.getAudioTracks();
        const active: WavSession = {
          trackId: track.id,
          projectId,
          capture,
          clock,
          latency: roundTripLatency(clock, input?.getSettings?.() ?? {}),
          mode,
          pass: 0,
          saved: Promise.resolve(),
          limit: window.setTimeout(() => finish(), takeSeconds(clock.sampleRate) * 1000),
        };
        session.current = active;
        stream = undefined; // The capture now owns the input.
        setRecording(track.id);
        void capture.started.then((time) => {
          active.firstTime = time;
          // The transport can be replaced before the worklet sends its first block.
          const span = timing.end - timing.start;
          const relativeCycle = timing.loop
            ? Math.max(-timing.cycle, Math.floor((time - timing.boundary) / timing.period))
            : 0;
          const boundary = timing.boundary + relativeCycle * timing.period;
          const tick = timing.start + Math.floor(((time - boundary) / timing.period) * span);
          active.firstPlace = {
            ...timing,
            boundary,
            cycle: timing.cycle + relativeCycle,
            tick: Math.max(timing.start, Math.min(timing.end - 1, tick)),
          };
        });
      } catch (error) {
        if (valid()) fail(track.id, inputProblem(error));
      } finally {
        for (const item of stream?.getTracks() ?? []) item.stop();
        if (starting.current === token) starting.current = undefined;
      }
    },
    [fail, finish, mode, refreshDevices],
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
      importFiles,
      importing,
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
      advance,
      mode,
      setMode,
      transportStopped: finish,
    }),
    [
      buffers,
      missingIds,
      importFiles,
      importing,
      importLoop,
      busy,
      problems,
      devices,
      device,
      refreshDevices,
      recording,
      record,
      finish,
      advance,
      mode,
    ],
  );
}
