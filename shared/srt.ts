import type { Project } from './project.js';
import {
  MAX_LINE_LENGTH,
  MAX_LYRIC_LINES,
  namedSections,
  readRow,
  settleLines,
} from './song-lyrics.js';
import type { LyricLine, NamedSection } from './song-lyrics.js';

/**
 * SubRip (.srt) files, which time each line in seconds of a recording. The song counts from bar 1,
 * and `offset` is the time in the recording where bar 1 starts. It is negative when the recording
 * starts after bar 1.
 */

export interface SrtCue {
  /** The number in the file, or the place of the cue where it has none */
  readonly number: number;
  /** Seconds of the recording */
  readonly start: number;
  readonly end: number;
  readonly rows: readonly string[];
}

export interface SrtProblem {
  readonly cue: number;
  readonly problem: string;
}

const CLOCK = String.raw`(?:(\d{1,3}):)?(\d{1,2}):(\d{1,2})(?:[,.](\d{1,3}))?`;
const TIMES = new RegExp(String.raw`^\s*${CLOCK}\s*-->\s*${CLOCK}(?:\s.*)?$`);
const NUMBER = /^\s*\d{1,9}\s*$/;

function seconds([hours = '0', minutes, secs, fraction = '0']: (string | undefined)[]) {
  if (Number(minutes) > 59 || Number(secs) > 59) return undefined;
  return Number(hours) * 3600 + Number(minutes) * 60 + Number(secs) + Number(`0.${fraction}`);
}

/** Formatting that players apply and lyrics do not have */
const plain = (row: string) => row.replace(/<\/?[a-z][^<>]*>/gi, '').replace(/\{\\[^{}]*\}/g, '');

/** Read the cues of an SRT file. Every cue that cannot be read is a problem with its number. */
export function readSrt(text: string): { cues: SrtCue[]; problems: SrtProblem[] } {
  const blocks: string[][] = [[]];
  for (const row of text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
    const block = blocks.at(-1)!;
    if (!row.trim()) {
      if (block.length) blocks.push([]);
    } else if (row.includes('-->') && block.some((other) => other.includes('-->'))) {
      // A file that leaves out the empty row between two cues
      const number = NUMBER.test(block.at(-1)!) ? [block.pop()!] : [];
      blocks.push([...number, row]);
    } else block.push(row);
  }
  const cues: { number: number; start: number; end: number; rows: string[] }[] = [];
  const problems: SrtProblem[] = [];
  let place = 0;
  /** The rows of the cue before, where text after an empty row still belongs */
  let rows: string[] = [];
  for (const block of blocks) {
    if (!block.length || (!place && /^WEBVTT/.test(block[0]))) continue;
    const at = block.findIndex((row) => row.includes('-->'));
    const numbered = NUMBER.test(block[0]);
    if (at < 0 && !numbered && place) {
      rows.push(...block);
      continue;
    }
    place++;
    const number = numbered ? Number(block[0]) : place;
    rows = block.slice(at + 1);
    const times = at < 0 ? null : TIMES.exec(block[at]);
    const start = times && seconds(times.slice(1, 5));
    const end = times && seconds(times.slice(5, 9));
    if (at < 0) problems.push({ cue: number, problem: 'has no time' });
    else if (typeof start !== 'number' || typeof end !== 'number')
      problems.push({ cue: number, problem: 'has a time that cannot be read' });
    else if (end <= start) problems.push({ cue: number, problem: 'ends before it starts' });
    else cues.push({ number, start, end, rows });
  }
  return { cues, problems };
}

type Timed = Pick<Project, 'ppq' | 'tempoMap' | 'durationTicks'>;

const ticksPerSecond = ({ ppq, tempoMap }: Pick<Project, 'ppq' | 'tempoMap'>) =>
  (tempoMap[0].bpm * ppq) / 60;

export interface SrtLyrics {
  readonly lines: LyricLine[];
  readonly sections: NamedSection[];
  /** Cues that cannot become lines. With any of them, nothing should be imported. */
  readonly problems: SrtProblem[];
  /** Lines that were made shorter, because the next one starts before they end or at an edge */
  readonly shortened: number;
  /** Cues without words */
  readonly empty: number;
}

/** The cues of a file as lines of the song */
export function srtLyrics(
  project: Timed,
  cues: readonly SrtCue[],
  offset: number,
  newId: (prefix: string) => string,
): SrtLyrics {
  const rate = ticksPerSecond(project);
  const tickOf = (time: number) => Math.round((time - offset) * rate);
  const problems: SrtProblem[] = [];
  const lines: LyricLine[] = [];
  const names: { label: string; tick: number }[] = [];
  let empty = 0;
  let shortened = 0;
  let last: LyricLine | undefined;
  for (const cue of [...cues].sort((a, b) => a.start - b.start)) {
    const problem = (text: string) => problems.push({ cue: cue.number, problem: text });
    const rows = cue.rows.flatMap((row) => readRow(plain(row)) ?? []);
    if (!rows.length) {
      empty++;
      continue;
    }
    const start = tickOf(cue.start);
    const end = Math.max(start + 1, tickOf(cue.end));
    if (end <= 0) {
      problem('is before bar 1');
      continue;
    }
    if (start >= project.durationTicks) {
      problem('starts after the end of the project');
      continue;
    }
    for (const { text } of rows.filter(({ heading }) => heading))
      names.push({ label: text, tick: start });
    const text = rows
      .filter(({ heading }) => !heading)
      .map((row) => row.text)
      .join(' ');
    if (!text) continue;
    if (text.length > MAX_LINE_LENGTH) {
      problem(`is longer than ${MAX_LINE_LENGTH} characters`);
      continue;
    }
    const startTick = Math.max(0, start);
    if (last?.startTick === startTick) {
      problem('starts at the same time as another cue');
      continue;
    }
    if (lines.length === MAX_LYRIC_LINES) {
      problem(`is past the ${MAX_LYRIC_LINES} lines that a song can have`);
      break;
    }
    const cut = Math.min(end, project.durationTicks);
    if (startTick !== start || cut !== end) shortened++;
    last = { id: newId('lyric'), text, startTick, durationTicks: cut - startTick };
    lines.push(last);
  }
  const settled = settleLines(lines);
  shortened += settled.filter((line, index) => line !== lines[index]).length;
  return {
    lines: settled,
    sections: namedSections(project, names, () => newId('section')),
    problems,
    shortened,
    empty,
  };
}

function clock(time: number) {
  const milliseconds = Math.round(time * 1000);
  const part = (size: number, base: number, digits = 2) =>
    String(Math.floor(milliseconds / size) % base).padStart(digits, '0');
  return `${part(3_600_000, 1000)}:${part(60_000, 60)}:${part(1000, 60)},${part(1, 1000, 3)}`;
}

/**
 * The lines of the song as an SRT file for a recording. A line that is over before the recording
 * starts has no time in it, and `left` counts those.
 */
export function writeSrt(
  { lyrics = [], ...project }: Pick<Project, 'ppq' | 'tempoMap' | 'lyrics'>,
  offset: number,
): { text: string; left: number } {
  const rate = ticksPerSecond(project);
  const cues = lyrics
    .map(({ text, startTick, durationTicks }) => ({
      text,
      start: Math.max(0, startTick / rate + offset),
      end: (startTick + durationTicks) / rate + offset,
    }))
    .filter(({ end }) => end > 0);
  return {
    text: cues
      .map(
        ({ text, start, end }, index) =>
          `${index + 1}\n${clock(start)} --> ${clock(end)}\n${text}\n`,
      )
      .join('\n'),
    left: lyrics.length - cues.length,
  };
}

/**
 * Where bar 1 is in the first recording on the timeline, in seconds. It is the offset of an SRT
 * file that was made for that recording.
 */
export function recordingOffset(
  project: Pick<Project, 'ppq' | 'tempoMap' | 'audio' | 'audioClips'>,
): { name: string; offset: number } | undefined {
  const [clip] = [...(project.audioClips ?? [])].sort((a, b) => a.startTick - b.startTick);
  const asset = clip && project.audio?.find(({ id }) => id === clip.audioId);
  if (!asset) return undefined;
  const offset = clip.offsetFrames / asset.sampleRate - clip.startTick / ticksPerSecond(project);
  return { name: asset.name, offset: Math.round(offset * 1000) / 1000 };
}

/** The text of a file in UTF-8, or in the Windows code page that older subtitle tools write */
export function decodeSrt(bytes: Uint8Array<ArrayBuffer>) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}
