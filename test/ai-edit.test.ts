import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
import {
  AI_EDIT_VERSION,
  createEditRequest,
  parseEditProposal,
  parseEditRequest,
  planEdit,
} from '../shared/ai-edit.js';
import type { EditProposal } from '../shared/ai-edit.js';
import { composeProject, GENRES } from '../shared/music.js';
import { applyProjectEdit } from '../shared/project-edits.js';
import type { Project } from '../shared/project.js';
import { composeRandomAcid } from '../shared/random-acid.js';
import { createApp } from '../server/app.js';
import type { Config } from '../server/app.js';
import { mockEditProvider } from '../server/mock-edit-provider.js';
import type { EditProvider } from '../server/mock-edit-provider.js';
import { REFERENCE_BRIEFS } from './fixtures/reference-briefs.js';

const BAR = 1920;
const project = composeProject(REFERENCE_BRIEFS['progressive-house'], 'secret-project-id');
const range = (trackId: string, bar = 8, bars = 4) => ({
  trackId,
  startTick: bar * BAR,
  durationTicks: bars * BAR,
});
const ask = async (source: Project, target: ReturnType<typeof range>, prompt: string) => {
  const request = createEditRequest(source, target, prompt);
  const answer = await mockEditProvider(request, new AbortController().signal);
  return planEdit(source, target, parseEditProposal(answer, request));
};
const proposal = (notes: unknown[], extra = {}) => ({
  version: AI_EDIT_VERSION,
  revisionId: 0,
  summary: 'Test',
  notes,
  ...extra,
});
const valid = { startTick: 0, durationTicks: 120, pitch: 60, velocity: 90 };

describe('AI edit contract', () => {
  it('sends only the musical context of the chosen bars', () => {
    const request = createEditRequest(project, range('bass'), ' Make it roll ');
    expect(request).toMatchObject({ prompt: 'Make it roll', part: 'poly', bars: 4 });
    expect(request.chords).toHaveLength(4);
    expect(request.chords[0]).toMatchObject({ startTick: 0, durationTicks: BAR, root: 5 });
    expect(request.replaced.length).toBeGreaterThan(0);
    expect(request.kept).toEqual([]);
    const sent = JSON.stringify(request);
    for (const text of ['secret-project-id', 'Afterglow', 'Bass', 'pattern-', 'note-'])
      expect(sent).not.toContain(text);
    expect(parseEditRequest(JSON.parse(sent))).toEqual(request);
  });

  it('refuses requests outside the limits', () => {
    const request = createEditRequest(project, range('bass'), 'Go');
    for (const change of [
      { version: 2 },
      { prompt: ' ' },
      { prompt: 'a'.repeat(501) },
      { bars: 17 },
      { bars: 0 },
      { part: 'vocals' },
      { bpm: Number.NaN },
      { kept: [[0, 1, 200, 90]] },
      { replaced: Array(1025).fill([0, 1, 60, 90]) },
      { chords: [{ startTick: 0, durationTicks: 99999, root: 0, quality: 'major' }] },
    ])
      expect(() => parseEditRequest({ ...request, ...change })).toThrow();
    const locked = {
      ...project,
      tracks: project.tracks.map((track) => ({ ...track, locked: true })),
    };
    expect(() => createEditRequest(locked, range('bass'), 'Go')).toThrow('locked');
  });

  it('refuses a whole proposal for one bad value and drops unknown fields', () => {
    const request = createEditRequest(project, range('bass'), 'Go');
    for (const bad of [
      null,
      proposal([valid], { version: 2 }),
      proposal([valid], { revisionId: 1 }),
      proposal([valid], { summary: '' }),
      proposal([valid, { ...valid, pitch: 128 }]),
      proposal([{ ...valid, startTick: 1.5 }]),
      proposal([{ ...valid, startTick: 4 * BAR }]),
      proposal([{ ...valid, durationTicks: 4 * BAR + 1 }]),
      proposal([{ ...valid, slide: 'yes' }]),
      proposal(Array(1025).fill(valid)),
    ])
      expect(() => parseEditProposal(bad, request)).toThrow();
    const checked = parseEditProposal(
      proposal([{ ...valid, id: 'x', locked: true, origin: 'user' }], { trackId: 'kick' }),
      request,
    );
    expect(checked).toEqual(proposal([valid]));
  });

  it('leaves out notes that would cover protected ones and says how many', () => {
    const own = {
      ...project,
      patterns: project.patterns.map((pattern) =>
        pattern.id === 'pattern-lead-section-2'
          ? {
              ...pattern,
              notes: pattern.notes.map((note, index) =>
                index ? note : { ...note, origin: 'user' as const },
              ),
            }
          : pattern,
      ),
    };
    const target = range('lead');
    const kept = createEditRequest(own, target, 'Go').kept;
    expect(kept).toHaveLength(1);
    const [[startTick, durationTicks, pitch]] = kept;
    const plan = planEdit(
      own,
      target,
      proposal([
        { ...valid, startTick, durationTicks, pitch },
        { ...valid, startTick: 480 },
        { ...valid, startTick: 500 },
      ]) as EditProposal,
    );
    expect(plan).toMatchObject({ added: 1, kept: 1, skipped: 2, removed: 31 });
    const after = applyProjectEdit(own, { ...plan.change, expectedRevision: 0 });
    expect(createEditRequest(after, target, 'Go').kept).toEqual(kept);
    expect(() => planEdit({ ...own, revisionId: 3 }, target, proposal([]) as EditProposal)).toThrow(
      'revision conflict',
    );
  });
});

describe('mock provider', () => {
  it('gives usable, repeatable proposals for every reference song and track', async () => {
    expect(Object.values(REFERENCE_BRIEFS).map(({ genre }) => genre)).toEqual([...GENRES]);
    const songs = [
      ...Object.values(REFERENCE_BRIEFS).map((brief) => composeProject(brief, 'song')),
      composeRandomAcid({ title: 'Acid', bpm: 128, seed: 7 }, 'acid'),
    ];
    for (const song of songs) {
      for (const track of song.tracks) {
        for (const prompt of ['Something new', 'Sparse and lower', 'Busier and higher']) {
          const plan = await ask(song, range(track.id), prompt);
          expect(plan.added).toBeGreaterThan(0);
          expect(plan).toEqual(await ask(song, range(track.id), prompt));
          applyProjectEdit(song, { ...plan.change, expectedRevision: song.revisionId });
        }
      }
    }
  });

  it('gives other notes when the user asks for another version', async () => {
    const answers = [0, 1, 2].flatMap((variation) =>
      ['bass', 'chords', 'lead', 'hats'].map(async (track) => {
        const request = createEditRequest(project, range(track), 'Busier', variation);
        const answer = await mockEditProvider(request, new AbortController().signal);
        return parseEditProposal(answer, request).notes;
      }),
    );
    const notes = (await Promise.all(answers)).map((item) => JSON.stringify(item));
    expect(new Set(notes).size).toBe(notes.length);
  });

  it('repeats equal bars as one pattern on a pattern track', async () => {
    const song = composeRandomAcid({ title: 'Acid', bpm: 128, seed: 7 }, 'acid');
    const drums = song.tracks[0];
    const plan = await ask(song, range(drums.id, 8, 8), 'Something new');
    const after = applyProjectEdit(song, {
      ...plan.change,
      expectedRevision: song.revisionId,
    });
    expect(after.patterns.length - song.patterns.length).toBe(2);
  });

  it('keeps the bass on chord tones from E1 up', async () => {
    const { change } = await ask(project, range('bass'), 'Rolling');
    const chords = createEditRequest(project, range('bass'), 'x').chords;
    for (const note of change.notes) {
      expect(note.pitch).toBeGreaterThanOrEqual(28);
      const chord = chords.find(({ startTick }) => note.startTick < startTick + BAR)!;
      expect([0, 6, 7]).toContain((((note.pitch - chord.root) % 12) + 12) % 12);
    }
  });
});

describe('edit endpoint', () => {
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
  const post = (url: string, body: string) =>
    fetch(url + 'edit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
  const request = createEditRequest(project, range('bass'), 'Rolling');

  it('stays disabled without the local mock, even with provider settings', async () => {
    const url = await start({ apiKey: 'test-key', model: 'test-model' });
    expect(await (await fetch(url + 'capabilities')).json()).toEqual({ apiVersion: 1, ai: false });
    expect((await post(url, JSON.stringify(request))).status).toBe(503);
    expect((await post(url, '{')).status).toBe(503);
  });

  it('cannot be combined with hosted sign-in', () => {
    const auth = {} as NonNullable<Config['auth']>;
    expect(() => createApp({ origins: [], auth, mockEdit: mockEditProvider })).toThrow(
      'local development only',
    );
  });

  it('returns a checked proposal from the mock and still reports live AI as off', async () => {
    const url = await start({ mockEdit: mockEditProvider });
    expect(await (await fetch(url + 'capabilities')).json()).toEqual({
      apiVersion: 1,
      ai: false,
      mockEdit: true,
    });
    const response = await post(url, JSON.stringify(request));
    expect(response.status).toBe(200);
    expect(parseEditProposal(await response.json(), request).notes.length).toBeGreaterThan(0);
    expect((await fetch(url + 'compose', { method: 'POST' })).status).toBe(503);
  });

  it('checks requests first and hides provider failures', async () => {
    const provider = vi.fn<EditProvider>(() => Promise.reject(new Error('secret detail')));
    const url = await start({ mockEdit: provider, editTimeoutMs: 30 });
    expect((await post(url, JSON.stringify({ ...request, bars: 99 }))).status).toBe(400);
    expect((await post(url, JSON.stringify({ prompt: 'a'.repeat(70_000) }))).status).toBe(413);
    expect(provider).not.toHaveBeenCalled();
    const failed = await post(url, JSON.stringify(request));
    expect(failed.status).toBe(502);
    expect(await failed.text()).not.toContain('secret');
    provider.mockResolvedValue(proposal([{ ...valid, pitch: 500 }]));
    expect((await post(url, JSON.stringify(request))).status).toBe(502);
    provider.mockReturnValue(new Promise(() => {}));
    expect((await post(url, JSON.stringify(request))).status).toBe(502);
  });
});
