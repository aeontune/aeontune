import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
import { AI_SONG_VERSION, parseSongProposal, parseSongRequest } from '../shared/ai-song.js';
import { exportMidi } from '../shared/midi.js';
import { BAR, compose, composeProject, validateSongPlan } from '../shared/music.js';
import type { SongPlan } from '../shared/music.js';
import { createApp } from '../server/app.js';
import type { Config } from '../server/app.js';
import { mockSongProvider } from '../server/mock-song-provider.js';
import type { SongProvider } from '../server/mock-song-provider.js';
import { REFERENCE_BRIEFS } from './fixtures/reference-briefs.js';

const plan: SongPlan = {
  title: 'Test',
  genre: 'Trance',
  bpm: 138,
  root: 2,
  mode: 'minor',
  chordDegrees: [0, 5, 6, 4],
  motifDegrees: [4, 2, 0, 2, 4, 6, 4, 2],
  seed: 1,
  sections: [
    { role: 'intro', bars: 8 },
    { role: 'drop', bars: 8 },
    { role: 'breakdown', bars: 4 },
    { role: 'build', bars: 8 },
    { role: 'drop', bars: 16 },
    { role: 'outro', bars: 8 },
  ],
};
const request = (prompt: string, variation = 0) => ({
  version: AI_SONG_VERSION,
  prompt,
  variation,
});
const ask = async (prompt: string, variation = 0) =>
  parseSongProposal(
    await mockSongProvider(
      parseSongRequest(request(prompt, variation)),
      new AbortController().signal,
    ),
  ).plan;

describe('song plans', () => {
  it('places every section with its own length, label and layers', () => {
    const project = composeProject(plan, 'song');
    expect(
      project.sections.map(({ label, startTick, durationTicks }) => [
        label,
        startTick / BAR,
        durationTicks / BAR,
      ]),
    ).toEqual([
      ['Intro', 0, 8],
      ['Drop 1', 8, 8],
      ['Breakdown', 16, 4],
      ['Build', 20, 8],
      ['Drop 2', 28, 16],
      ['Outro', 44, 8],
    ]);
    expect(project.durationTicks).toBe(52 * BAR);
    expect(project.harmony).toHaveLength(52);
    const song = compose(plan);
    const bars = (id: string) =>
      new Set(
        song.tracks.find((track) => track.id === id)!.notes.map(({ tick }) => (tick / BAR) | 0),
      );
    const between = (start: number, end: number) =>
      Array.from({ length: end - start }, (_, index) => start + index);
    // No kick or bass from the breakdown to the end of the build
    expect([...bars('kick')]).toEqual([...between(0, 16), ...between(28, 52)]);
    expect([...bars('bass')]).toEqual([...between(4, 16), ...between(28, 52)]);
    expect([...bars('hats')]).toEqual([...between(2, 16), ...between(20, 52)]);
    // The melody rests in the intro and outro, and the chords stop four bars before the end.
    expect([...bars('lead')]).toEqual(between(8, 44));
    expect([...bars('chords')]).toEqual(between(4, 48));
    expect(exportMidi(project).length).toBeGreaterThan(1000);
  });

  it('gives the reference songs the same notes as before', () => {
    for (const brief of Object.values(REFERENCE_BRIEFS)) {
      const labels = composeProject(brief, 'song').sections.map(({ label }) => label);
      expect(labels).toEqual(['Intro', 'A', 'Breakdown', 'B / Outro']);
    }
    const counts = compose(REFERENCE_BRIEFS['progressive-house']).tracks.map((track) => [
      track.id,
      track.notes.length,
    ]);
    expect(Object.fromEntries(counts)).toEqual({
      kick: 96,
      hats: 88,
      clap: 44,
      bass: 120,
      chords: 72,
      lead: 128,
    });
  });

  it('refuses plans outside the limits', () => {
    const sections = plan.sections;
    for (const change of [
      { sections: [] },
      { sections: undefined },
      { sections: [null] },
      { sections: [{ role: 'toString', bars: 8 }] },
      { sections: [{ role: 'drop', bars: 5 }] },
      { sections: Array(17).fill(sections[2]) },
      { sections: Array(9).fill({ role: 'drop', bars: 32 }) },
      { bpm: 300 },
      { title: '' },
      { genre: 'Polka' },
      { chordDegrees: [0, 1, 2] },
    ])
      expect(() => validateSongPlan({ ...plan, ...change })).toThrow();
    expect(validateSongPlan({ ...plan, extra: 'x' })).toEqual(plan);
  });
});

describe('mock song provider', () => {
  it('follows the genre, tempo, key and length of the prompt', async () => {
    expect(await ask('Uplifting trance in F# minor at 140 BPM')).toMatchObject({
      genre: 'Trance',
      bpm: 140,
      root: 6,
      mode: 'minor',
    });
    expect(await ask('Melodic techno in B flat major')).toMatchObject({
      genre: 'Melodic House & Techno',
      root: 10,
      mode: 'major',
    });
    expect(await ask('Progressive house, 999 BPM')).toMatchObject({ bpm: 124 });
    const bars = async (prompt: string) =>
      (await ask(prompt)).sections.reduce((sum, section) => sum + section.bars, 0);
    expect(await bars('A short song')).toBeLessThan(await bars('A song'));
    expect(await bars('A song')).toBeLessThan(await bars('A long club song'));
  });

  it('repeats itself for the same request and changes for another version', async () => {
    expect(await ask('Trance')).toEqual(await ask('Trance'));
    const versions = await Promise.all([0, 1, 2, 3].map((variation) => ask('Trance', variation)));
    expect(new Set(versions.map(({ chordDegrees }) => chordDegrees.join())).size).toBe(4);
    for (const version of versions) composeProject(version, 'song');
  });
});

describe('song endpoint', () => {
  let server: Server | undefined;
  afterEach(async () => {
    await new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined)));
    server = undefined;
  });
  async function start(config: Partial<Config>) {
    const app = createApp({ origins: ['http://localhost:4200'], ...config });
    server = await new Promise<Server>((resolve) => {
      const started = app.listen(0, '127.0.0.1', () => resolve(started));
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No test address');
    return `http://127.0.0.1:${address.port}/api/v1/`;
  }
  const post = (url: string, body: unknown) =>
    fetch(url + 'song', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });

  it('stays disabled without the local mock and cannot join hosted sign-in', async () => {
    const url = await start({ apiKey: 'test-key', model: 'test-model' });
    expect((await post(url, request('Trance'))).status).toBe(503);
    expect((await post(url, '{')).status).toBe(503);
    const auth = {} as NonNullable<Config['auth']>;
    expect(() => createApp({ origins: [], auth, mockSong: mockSongProvider })).toThrow(
      'local development only',
    );
  });

  it('returns a checked plan, refuses bad requests and hides failures', async () => {
    const provider = vi.fn<SongProvider>(mockSongProvider);
    const url = await start({ mockSong: provider, mockTimeoutMs: 30 });
    expect(await (await fetch(url + 'capabilities')).json()).toEqual({
      apiVersion: 1,
      ai: false,
      mockSong: true,
    });
    const answer = await post(url, request('Trance'));
    expect(answer.status).toBe(200);
    expect(parseSongProposal(await answer.json()).plan.genre).toBe('Trance');
    provider.mockClear();
    for (const bad of [request(' '), request('a'.repeat(501)), request('x', -1), {}])
      expect((await post(url, bad)).status).toBe(400);
    expect(provider).not.toHaveBeenCalled();
    provider.mockRejectedValue(new Error('secret detail'));
    const failed = await post(url, request('Trance'));
    expect(failed.status).toBe(502);
    expect(await failed.text()).not.toContain('secret');
    provider.mockResolvedValue({ version: 1, summary: 'x', plan: { ...plan, bpm: 900 } });
    expect((await post(url, request('Trance'))).status).toBe(502);
    provider.mockReturnValue(new Promise(() => {}));
    expect((await post(url, request('Trance'))).status).toBe(502);
    expect((await fetch(url + 'compose', { method: 'POST' })).status).toBe(503);
  });
});
