import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { download } from './download.js';
import {
  heardGroups,
  heardTracks,
  missingRecordings,
  renderWav,
  WavExportError,
} from './wav-export.js';
import type { MixLoudness, StemMode, WavSource } from './wav-export.js';
import { formatLevel } from './level-meter.js';

const STEM_MODES: readonly {
  mode: StemMode;
  label: string;
  hint: string;
  /** Shown in a project with groups */
  groupHint: string;
}[] = [
  {
    mode: 'mixed',
    label: 'As in the mix',
    hint: 'With the filter, the effects, the fader and the pan of the track.',
    groupHint: 'The file of a group is its tracks through its channel, as the mix has it.',
  },
  {
    mode: 'dry',
    label: 'Without effects',
    hint: 'Without the effects of the track. Its filter, automation, fader and pan stay.',
    groupHint: 'The file of a group has neither its own effects nor those of its tracks.',
  },
  {
    mode: 'raw',
    label: 'Raw',
    hint: 'The instrument alone, without automation, filter, effects, fader and pan.',
    groupHint: 'Groups get no files.',
  },
];

/** Saves the open song as a stereo mix or as one file for each track. */
export function WavDialog({ source, close }: { source: WavSource; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [kind, setKind] = useState<'mix' | 'stems'>('mix');
  const [mode, setMode] = useState<StemMode>('mixed');
  // From 0 to 1 while the song renders
  const [progress, setProgress] = useState<number>();
  const [error, setError] = useState('');
  // The stereo mix that was saved last, which stays on show with its loudness
  const [saved, setSaved] = useState<{ file: string; loudness?: MixLoudness }>();
  const job = useRef<AbortController | null>(null);
  const busy = progress !== undefined;

  useEffect(() => {
    dialog.current?.showModal();
    return () => job.current?.abort();
  }, []);

  const { song, channels, groups } = source;
  const heard = heardTracks(song, channels, groups).filter(Boolean).length;
  const heardGroupCount = heardGroups(song, channels, groups).length;
  const all = source.song.tracks.length;
  const missing = missingRecordings(source);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const controller = new AbortController();
    job.current = controller;
    setError('');
    setSaved(undefined);
    setProgress(0);
    try {
      const file = await renderWav(kind === 'mix' ? { kind } : { kind, mode }, source, {
        signal: controller.signal,
        progress: setProgress,
        measure: kind === 'mix',
      });
      if (controller.signal.aborted) return;
      const name = download(file.name, file.extension, file.blob);
      // The dialog of a stereo mix stays open and tells how loud the file is.
      if (kind === 'mix') setSaved({ file: name, loudness: file.loudness });
      else close();
    } catch (failure) {
      if (controller.signal.aborted) return;
      setError(
        failure instanceof WavExportError
          ? failure.message
          : 'Could not save the song as WAV. Try again, or try a shorter song.',
      );
    } finally {
      if (job.current === controller) {
        job.current = null;
        setProgress(undefined);
      }
    }
  }

  function cancel() {
    job.current?.abort();
    job.current = null;
    setProgress(undefined);
  }

  return (
    <dialog
      ref={dialog}
      className="wav-dialog"
      aria-labelledby={heading}
      onCancel={(event) => {
        // Escape ends a save that runs, and closes the dialog only when none does.
        if (!busy) return;
        event.preventDefault();
        cancel();
      }}
      onClose={close}
    >
      <form onSubmit={(event) => void save(event)}>
        <h2 id={heading}>Save WAV</h2>
        <fieldset disabled={busy}>
          <legend>What to save</legend>
          <label>
            <input
              type="radio"
              name="wav-kind"
              checked={kind === 'mix'}
              onChange={() => setKind('mix')}
            />
            <span>
              <strong>Stereo mix</strong>
              <small>One file with the whole song as it plays. 24-bit, 48 kHz.</small>
            </span>
          </label>
          <label>
            <input
              type="radio"
              name="wav-kind"
              checked={kind === 'stems'}
              onChange={() => setKind('stems')}
            />
            <span>
              <strong>Multitrack</strong>
              <small>
                {groups?.length
                  ? 'A ZIP archive with one file for each track without its group, and one for each group after them, all of the same length. 32-bit float, 48 kHz.'
                  : 'A ZIP archive with one file for each track, all of the same length. 32-bit float, 48 kHz.'}
              </small>
            </span>
          </label>
        </fieldset>
        {kind === 'stems' && (
          <fieldset disabled={busy}>
            <legend>{groups?.length ? 'Each track and group' : 'Each track'}</legend>
            {STEM_MODES.map((item) => (
              <label key={item.mode}>
                <input
                  type="radio"
                  name="wav-mode"
                  checked={mode === item.mode}
                  onChange={() => setMode(item.mode)}
                />
                <span>
                  <strong>{item.label}</strong>
                  <small>
                    {item.hint}
                    {!!groups?.length && ` ${item.groupHint}`}
                  </small>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        <p className="wav-dialog-note">
          {heard === all
            ? `All ${all} tracks are saved.`
            : `${heard} of ${all} tracks are saved. Muted tracks, tracks outside the solo, empty tracks and MIDI tracks are left out.`}
          {kind === 'stems' &&
            mode !== 'raw' &&
            heardGroupCount > 0 &&
            ` ${heardGroupCount} ${heardGroupCount === 1 ? 'group is' : 'groups are'} saved as well. For the mix, use the files of the groups and of the tracks outside them.`}
          {missing > 0 &&
            ` ${missing} ${missing === 1 ? 'recording is' : 'recordings are'} not in this browser and will be silent.`}
        </p>
        {busy && (
          <label className="wav-dialog-progress">
            {kind === 'mix' && progress >= 1
              ? 'Measuring the loudness…'
              : `Rendering… ${Math.round(progress * 100)}%`}
            <progress value={progress} />
          </label>
        )}
        {saved && !busy && (
          <div className="wav-dialog-result" role="status">
            <p>
              Saved <strong>{saved.file}</strong>.
            </p>
            {saved.loudness && (
              <dl>
                <div>
                  <dt>Loudness</dt>
                  <dd>{formatLevel(saved.loudness.integrated, 'LUFS')}</dd>
                </div>
                <div>
                  <dt>True peak</dt>
                  <dd>{formatLevel(saved.loudness.truePeak, 'dBTP', 2)}</dd>
                </div>
              </dl>
            )}
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="wav-dialog-actions">
          <button type="submit" disabled={busy || !heard}>
            Save
          </button>
          <button type="button" onClick={busy ? cancel : close}>
            {busy ? 'Cancel' : 'Close'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
