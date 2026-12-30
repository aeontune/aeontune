import { useMemo, useRef, useState } from 'react';
import type { Project } from '../../shared/project.js';
import { decodeSrt, readSrt, recordingOffset, srtLyrics, writeSrt } from '../../shared/srt.js';
import type { SrtProblem } from '../../shared/srt.js';
import { download } from '../download.js';
import { barPosition, editorId } from '../editor-controls.js';
import type { EditProject } from '../editor-controls.js';

/** More than any song. A larger file is something else. */
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const SHOWN_PROBLEMS = 6;

function problemText(problems: readonly SrtProblem[]) {
  const shown = problems
    .slice(0, SHOWN_PROBLEMS)
    .map(({ cue, problem }) => `Cue ${cue} ${problem}.`);
  const more = problems.length - shown.length;
  return shown.join(' ') + (more > 0 ? ` ${more} more cues have a problem.` : '');
}

const lineCount = (count: number) => `${count} ${count === 1 ? 'line' : 'lines'}`;

/**
 * Import and export of an SRT file. Its times are seconds of a recording, so both take the time
 * in the recording where bar 1 starts. The import shows where the lines land before it replaces
 * anything, and a file with a bad cue is not imported at all.
 */
export function SrtForm({
  project,
  edit,
  close,
}: {
  project: Project;
  edit: EditProject;
  close: (status: string) => void;
}) {
  const [recording] = useState(() => recordingOffset(project));
  const [offset, setOffset] = useState(recording?.offset ?? 0);
  const [file, setFile] = useState<{ name: string; text: string }>();
  const [message, setMessage] = useState('');
  const [withSections, setWithSections] = useState(!project.sections.length);
  const picker = useRef<HTMLInputElement>(null);
  const known = Number.isFinite(offset);

  const read = useMemo(() => file && readSrt(file.text), [file]);
  const result = useMemo(
    () => read && known && srtLyrics(project, read.cues, offset, editorId),
    [read, known, project, offset],
  );
  const problems = result && read ? [...read.problems, ...result.problems] : [];
  const lines = result ? result.lines : [];
  const existing = project.lyrics?.length ?? 0;

  async function choose(chosen: File) {
    setMessage('');
    setFile(undefined);
    if (chosen.size > MAX_FILE_BYTES) {
      setMessage('The file is too large for lyrics. Choose an .srt file.');
      return;
    }
    try {
      setFile({ name: chosen.name, text: decodeSrt(new Uint8Array(await chosen.arrayBuffer())) });
    } catch {
      setMessage('Could not read the file.');
    }
  }

  function write() {
    const { text, left } = writeSrt(project, offset);
    download(project.title, '.srt', new Blob([text], { type: 'application/x-subrip' }));
    close(
      left
        ? `Exported without ${lineCount(left)} that end before the recording starts.`
        : `Exported ${lineCount(existing)}.`,
    );
  }

  return (
    <div className="lyrics-form" role="group" aria-label="SRT file">
      <div className="lyrics-offset">
        <label>
          Bar 1 in the recording (seconds)
          <input
            type="number"
            step="any"
            value={known ? offset : ''}
            onChange={(event) => setOffset(event.target.valueAsNumber)}
          />
        </label>
        <small>
          {recording && offset === recording.offset
            ? `From the first clip on the timeline, “${recording.name}”.`
            : 'The time in the recording where bar 1 starts. Negative when it starts after bar 1.'}
        </small>
      </div>
      {file && (
        <div role="status">
          {!known ? (
            <p>Write the time of bar 1 first.</p>
          ) : problems.length ? (
            <p data-problem>
              {file.name} is not imported. {problemText(problems)}
            </p>
          ) : !lines.length ? (
            <p data-problem>{file.name} has no lines of lyrics.</p>
          ) : (
            result && (
              <p>
                {file.name}: {lineCount(lines.length)}. The first, “{lines[0].text}”, starts at bar{' '}
                {barPosition(lines[0].startTick, project.ppq)}, and the last at bar{' '}
                {barPosition(lines.at(-1)!.startTick, project.ppq)}.
                {result.shortened > 0 &&
                  ` ${lineCount(result.shortened)} shortened to fit the song or the next line.`}
                {result.empty > 0 && ` ${result.empty} cues without words are left out.`}
                {existing > 0 &&
                  ` They replace the ${lineCount(existing)} of the song. Undo brings those back.`}
              </p>
            )
          )}
        </div>
      )}
      {result && result.sections.length > 0 && (
        <SectionsChoice
          count={result.sections.length}
          checked={withSections}
          change={setWithSections}
        />
      )}
      {message && <p role="alert">{message}</p>}
      <div className="editor-actions">
        <input
          ref={picker}
          type="file"
          hidden
          accept=".srt"
          onChange={(event) => {
            const [chosen] = event.currentTarget.files ?? [];
            event.currentTarget.value = '';
            if (chosen) void choose(chosen);
          }}
        />
        <button type="button" onClick={() => picker.current?.click()}>
          {file ? 'Choose another file' : 'Choose an .srt file'}
        </button>
        {file && (
          <button
            type="button"
            className="button-primary"
            disabled={!result || problems.length > 0 || !lines.length}
            onClick={() => {
              if (!result) return;
              const done = edit({
                type: 'edit-lyrics',
                change: { type: 'replace', lines },
                ...(withSections && { sections: result.sections }),
              });
              if (done) close(`Imported ${lineCount(lines.length)}.`);
            }}
          >
            Import {lines.length > 0 && !problems.length && lineCount(lines.length)}
          </button>
        )}
        {!file && (
          <button type="button" disabled={!existing || !known} onClick={write}>
            Export .srt
          </button>
        )}
        <button type="button" onClick={() => close('')}>
          Close
        </button>
      </div>
    </div>
  );
}

/** Whether the names in square brackets become sections of the song */
export function SectionsChoice({
  count,
  checked,
  change,
}: {
  count: number;
  checked: boolean;
  change: (checked: boolean) => void;
}) {
  return (
    <label className="lyrics-check">
      <input type="checkbox" checked={checked} onChange={(event) => change(event.target.checked)} />
      Add sections from the {count} {count === 1 ? 'name' : 'names'} in square brackets
    </label>
  );
}
