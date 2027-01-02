import { useEffect, useRef, useState } from 'react';
import type { ProjectTrack } from '../../shared/project.js';
import { Dropdown } from '../dropdown.js';
import { RackGroup } from '../rack/rack-group.js';
import { AUDIO_FILE_ACCEPT, MAX_AUDIO_SECONDS } from './import.js';
import { ImportStatus } from './import-status.js';
import type { AudioTracks, WavMode } from './use-audio-tracks.js';

/** The time of a recording that runs, counted on the page for the eye only */
function Elapsed({ read }: { read: () => number }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setSeconds(read()), 200);
    return () => window.clearInterval(timer);
  }, [read]);
  const whole = Math.floor(seconds);
  return (
    <>
      {Math.floor(whole / 60)}:{String(whole % 60).padStart(2, '0')}
    </>
  );
}

/**
 * The panel of an audio track: the input and the Record button, and the import of a file. The
 * input belongs to this computer and is not saved with the project.
 */
export function AudioPanel({
  track,
  audio,
  active,
}: {
  track: ProjectTrack;
  audio: AudioTracks;
  active: boolean;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const recording = audio.recording === track.id;
  const elsewhere = audio.recording !== undefined && !recording;
  const working = audio.busy === track.id;
  const problem = audio.problem(track.id);
  return (
    <div className="rack-panel audio-panel">
      {active && (
        <RackGroup label="Record" columns={3}>
          <label className="rack-option audio-input">
            <Dropdown<string>
              label={`Input of ${track.name}`}
              value={audio.devices.some(({ id }) => id === audio.device) ? audio.device : ''}
              disabled={audio.recording !== undefined}
              options={[
                { value: '', label: 'Default input' },
                ...audio.devices.map(({ id, label }) => ({ value: id, label })),
              ]}
              onChange={audio.chooseDevice}
            />
            <span aria-hidden="true">Input</span>
          </label>
          <div className="rack-option audio-record">
            <button
              type="button"
              aria-pressed={recording}
              data-recording={recording || undefined}
              title={
                recording
                  ? 'End the recording and add it as a clip'
                  : 'Record the input on this track. The song starts if it does not play.'
              }
              disabled={track.locked || elsewhere || working}
              onClick={() => (recording ? audio.finish() : void audio.record(track))}
            >
              <span className="record-dot" aria-hidden="true" />
              {recording ? 'Stop WAV' : 'WAV Rec'}
            </button>
            <span aria-hidden="true">{recording ? <Elapsed read={audio.recorded} /> : 'WAV'}</span>
          </div>
          <label className="rack-option">
            <Dropdown<WavMode>
              label="WAV recording mode"
              value={audio.mode}
              disabled={recording}
              options={[
                { value: 'new-take', label: 'New take' },
                { value: 'layer', label: 'Layer' },
              ]}
              onChange={audio.setMode}
            />
            <span aria-hidden="true">Mode</span>
          </label>
        </RackGroup>
      )}
      <RackGroup label="File" columns={1}>
        <div className="rack-option audio-import">
          <input
            ref={picker}
            type="file"
            hidden
            multiple
            accept={AUDIO_FILE_ACCEPT}
            onChange={(event) => {
              const files = [...(event.currentTarget.files ?? [])];
              event.currentTarget.value = '';
              void audio.importFiles(track, files);
            }}
          />
          <button
            type="button"
            title="Add an MP3 or a WAV file as a clip. Several files get an audio track each."
            disabled={track.locked || working || recording}
            onClick={() => picker.current?.click()}
          >
            Import
          </button>
          <span aria-hidden="true">MP3 or WAV</span>
        </div>
      </RackGroup>
      <div className="rack-notes audio-notes">
        <p role="status" data-problem={problem ? true : undefined}>
          {problem ||
            (recording ? (
              'Recording. Stop here or stop the song to add the clip.'
            ) : working ? (
              <ImportStatus track={track} audio={audio} />
            ) : (
              'Record a take, import files here, or drop them on the track. Several files get a track each.'
            ))}
        </p>
        <p>
          Recordings stay in this browser and are not uploaded. An .aeon file that you export
          contains them. Up to {MAX_AUDIO_SECONDS / 60} minutes for each file, 256 MB as WAV and 64
          MB as MP3.
        </p>
      </div>
    </div>
  );
}
