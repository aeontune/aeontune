import { beforeEach, describe, expect, it, vi } from 'vitest';
import { composeProject, DEFAULT_BRIEF } from '../shared/music.js';
import { compileProject } from '../shared/project.js';
import { decodeKit } from './drum-kit.js';
import { engineOf } from './engines/registry.js';
import { Transport } from './preview.js';
import { SongPreview } from './song-preview.js';
import type { SongPreviewState } from './song-preview.js';

vi.mock('./hiisi-node.js', () => ({ loadHiisi: vi.fn(async () => {}) }));
vi.mock('./drum-kit.js', async (original) => ({
  ...(await original<typeof import('./drum-kit.js')>()),
  decodeKit: vi.fn(async () => new Map()),
}));
vi.mock('./preview.js', () => ({
  Transport: vi.fn(function (this: object) {
    Object.assign(this, { start: vi.fn(), stop: vi.fn() });
  }),
}));

const clock = {
  state: 'running',
  onstatechange: null as (() => void) | null,
  resume: vi.fn(async () => {}),
  close: vi.fn(async () => {}),
};
const project = composeProject(DEFAULT_BRIEF, 'proposal');
const players = vi.mocked(Transport);

describe('hearing a song before it becomes a project', () => {
  let states: SongPreviewState[];
  let preview: SongPreview;

  beforeEach(() => {
    vi.clearAllMocks();
    clock.state = 'running';
    vi.stubGlobal(
      'AudioContext',
      vi.fn(function () {
        return clock;
      }),
    );
    states = [];
    preview = new SongPreview((state) => states.push(state));
    return () => vi.unstubAllGlobals();
  });

  it('plays from the chosen section to the end of the song and loads a drum machine once', async () => {
    const start = project.sections[1].startTick;
    await preview.play(project, start);
    const song = compileProject(project);
    const [, played, range, mix, progress] = players.mock.calls[0];
    expect(played).toEqual(song);
    expect(range).toEqual({ start, end: song.duration, loop: false });
    expect(mix.channels).toHaveLength(project.tracks.length);
    progress(start + 5);
    expect(states).toEqual([
      { mode: 'loading', tick: start },
      { mode: 'playing', tick: start + 5 },
    ]);
    const decoded = vi.mocked(decodeKit).mock.calls.length;
    expect(decoded).toBeGreaterThan(0);

    await preview.play(project);
    expect(players.mock.instances[0].stop).toHaveBeenCalled();
    expect(decodeKit).toHaveBeenCalledTimes(decoded);
  });

  it('loads the synth engines of the song and plays without one that fails', async () => {
    const used = [...new Set(project.tracks.flatMap((track) => engineOf(track.presetId) ?? []))];
    expect(used.length).toBeGreaterThan(0);
    const loads = used.map((engine, index) =>
      vi
        .spyOn(engine, 'load')
        .mockImplementation(() => (index ? Promise.resolve() : Promise.reject(new Error('Off')))),
    );
    await preview.play(project);
    for (const load of loads) expect(load).toHaveBeenCalledWith(clock);
    const [, , , mix] = players.mock.calls[0];
    expect(mix.channels.filter(({ engine }) => engine)).toHaveLength(3);
    expect(states.at(-1)?.mode).toBe('loading');
    for (const load of loads) load.mockRestore();
  });

  it('stays silent when it is stopped while the sounds load', async () => {
    const loading = preview.play(project);
    preview.stop();
    await loading;
    expect(players).not.toHaveBeenCalled();
    expect(states.at(-1)).toEqual({ mode: 'stopped', error: undefined });
  });

  it('stops at the end, when audio is taken away and when the proposal goes', async () => {
    await preview.play(project);
    players.mock.calls[0][5]();
    expect(states.at(-1)?.mode).toBe('stopped');

    await preview.play(project);
    clock.state = 'interrupted';
    clock.onstatechange?.();
    expect(states.at(-1)?.mode).toBe('stopped');

    clock.state = 'running';
    await preview.play(project);
    const count = states.length;
    preview.dispose();
    expect(players.mock.instances[2].stop).toHaveBeenCalled();
    expect(clock.close).toHaveBeenCalledOnce();
    expect(states).toHaveLength(count);
  });

  it('reports sounds that do not load and can try again', async () => {
    vi.mocked(decodeKit).mockRejectedValueOnce(new Error('Sample unavailable'));
    await preview.play(project);
    expect(states.at(-1)).toMatchObject({ mode: 'stopped', error: expect.any(String) });
    await preview.play(project);
    expect(players).toHaveBeenCalledOnce();
  });
});
