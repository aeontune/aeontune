import { describe, expect, it } from 'vitest';
import { composeProject, DEFAULT_BRIEF } from './music.js';
import { validateProject } from './project.js';
import type { Project } from './project.js';
import { decodeSrt, readSrt, recordingOffset, srtLyrics, writeSrt } from './srt.js';

/** 120 BPM, so that a second is 960 ticks and a bar two seconds */
const song: Project = {
  ...composeProject(DEFAULT_BRIEF, 'song'),
  tempoMap: [{ startTick: 0, bpm: 120 }],
};
let count = 0;
const newId = (prefix: string) => `${prefix}-${count++}`;
const FILE = [
  '1',
  '00:00:03,500 --> 00:00:05,000',
  'Tin moon over the harbour',
  '',
  '2',
  '00:00:05,000 --> 00:00:08,250',
  '<i>Slow</i> water,',
  '{\\an8}cold light',
  '',
].join('\r\n');
const lyrics = (file: string, offset = 0) => {
  const { cues, problems } = readSrt(file);
  const result = srtLyrics(song, cues, offset, newId);
  return { ...result, problems: [...problems, ...result.problems] };
};
const places = (file: string, offset?: number) =>
  lyrics(file, offset).lines.map(({ text, startTick, durationTicks }) => [
    text,
    startTick,
    durationTicks,
  ]);

describe('SRT import', () => {
  it('puts the lines at the seconds after bar 1', () => {
    expect(places(FILE, 1.5)).toEqual([
      ['Tin moon over the harbour', 1920, 1440],
      ['Slow water, cold light', 3360, 3120],
    ]);
    expect(places(FILE, -1)[0][1]).toBe(4320);
    expect(validateProject({ ...song, lyrics: lyrics(FILE).lines }).lyrics).toHaveLength(2);
  });

  it('reads files with loose formatting', () => {
    const loose =
      '\uFEFF\n00:01.5 --> 00:02 X1:10\nOne\n7\n0:00:02.000-->0:00:03.000\nTwo\n\n\n00:03,0 --> 00:04,0\nThree\n\nmore';
    expect(places(loose)).toEqual([
      ['One', 1440, 480],
      ['Two', 1920, 960],
      ['Three more', 2880, 960],
    ]);
    expect(places('WEBVTT\n\n00:01.000 --> 00:02.000\nOne')).toEqual([['One', 960, 960]]);
  });

  it('names every bad cue by its number', () => {
    const file = `1\n00:00:01,000 --> 00:00:02,000\nFine

2\n00:00:03,000 --> 00:00:02,000\nBackwards

3\nNo time

4\n00:00:xx,000 --> 00:00:05,000\nUnreadable

5\n00:00:71,000 --> 00:01:15,000\nWrong clock

6\n00:00:06,000 --> 00:00:07,000\n${'x'.repeat(201)}

7\n00:00:01,000 --> 00:00:01,500\nTogether

8\n09:00:01,000 --> 09:00:01,500\nLate`;
    expect(lyrics(file).problems.map(({ cue, problem }) => `${cue} ${problem}`)).toEqual([
      '2 ends before it starts',
      '3 has no time',
      '4 has a time that cannot be read',
      '5 has a time that cannot be read',
      '7 starts at the same time as another cue',
      '6 is longer than 200 characters',
      '8 starts after the end of the project',
    ]);
    expect(lyrics(FILE, 6).problems).toEqual([{ cue: 1, problem: 'is before bar 1' }]);
  });

  it('shortens lines that overlap or cross an edge, and counts them', () => {
    const file =
      '1\n00:00:00,000 --> 00:00:02,000\nA\n\n2\n00:00:01,500 --> 00:00:03,000\nB\n\n3\n00:00:04,000 --> 00:00:05,000\n\n';
    const result = lyrics(file, 1);
    expect(result.lines.map(({ startTick, durationTicks }) => [startTick, durationTicks])).toEqual([
      [0, 480],
      [480, 1440],
    ]);
    expect(result).toMatchObject({ shortened: 2, empty: 1, problems: [] });
  });

  it('takes names in square brackets as sections', () => {
    const file =
      '1\n00:00:00,100 --> 00:00:01,000\n[Verse 1]\nFirst\n\n2\n00:00:03,900 --> 00:00:04,000\n[Chorus]\n';
    const { lines, sections } = lyrics(file);
    expect(lines.map(({ text }) => text)).toEqual(['First']);
    expect(sections.map(({ label, role, startTick }) => [label, role, startTick])).toEqual([
      ['Verse 1', 'verse', 0],
      ['Chorus', 'chorus', 3840],
    ]);
  });

  it('reads UTF-8 and the older Windows code page', () => {
    expect(decodeSrt(new TextEncoder().encode('Yö'))).toBe('Yö');
    expect(decodeSrt(new Uint8Array([0x59, 0xf6]))).toBe('Yö');
  });
});

describe('SRT export', () => {
  it('writes a file that comes back as the same lines', () => {
    const { lines } = lyrics(FILE, 1.5);
    const { text, left } = writeSrt({ ...song, lyrics: lines }, 1.5);
    expect(left).toBe(0);
    expect(text).toBe(
      '1\n00:00:03,500 --> 00:00:05,000\nTin moon over the harbour\n\n' +
        '2\n00:00:05,000 --> 00:00:08,250\nSlow water, cold light\n',
    );
    expect(places(text, 1.5)).toEqual(places(FILE, 1.5));
  });

  it('comes back within a tick at a tempo that does not divide', () => {
    const odd = { ...song, tempoMap: [{ startTick: 0, bpm: 127.3 }] as const };
    const lines = [{ id: 'a', text: 'A', startTick: 12_345, durationTicks: 679 }];
    const { cues } = readSrt(writeSrt({ ...odd, lyrics: lines }, 0.123).text);
    const [back] = srtLyrics(odd, cues, 0.123, newId).lines;
    expect(Math.abs(back.startTick - 12_345)).toBeLessThanOrEqual(1);
    expect(Math.abs(back.durationTicks - 679)).toBeLessThanOrEqual(2);
  });

  it('leaves out lines that end before the recording starts', () => {
    const lines = [
      { id: 'a', text: 'A', startTick: 0, durationTicks: 960 },
      { id: 'b', text: 'B', startTick: 960, durationTicks: 1920 },
    ];
    expect(writeSrt({ ...song, lyrics: lines }, -2)).toEqual({
      text: '1\n00:00:00,000 --> 00:00:01,000\nB\n',
      left: 1,
    });
    expect(writeSrt(song, 0)).toEqual({ text: '', left: 0 });
  });
});

it('finds bar 1 in the first recording on the timeline', () => {
  const asset = { id: 'take', name: 'Vocal', sampleRate: 48_000 };
  const clip = { trackId: 't', audioId: 'take', durationTicks: 960 };
  const project = {
    ...song,
    audio: [asset],
    audioClips: [
      { ...clip, id: 'late', startTick: 9600, offsetFrames: 0 },
      { ...clip, id: 'first', startTick: 1920, offsetFrames: 168_000 },
    ],
  } as unknown as Project;
  expect(recordingOffset(project)).toEqual({ name: 'Vocal', offset: 1.5 });
  expect(recordingOffset(song)).toBeUndefined();
});
