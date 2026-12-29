import { describe, expect, it, vi } from 'vitest';
import { mockEditProvider } from '../server/mock-edit-provider.js';
import type { EditRequest } from '../shared/ai-edit.js';
import { composeProject } from '../shared/music.js';
import { REFERENCE_BRIEFS } from '../test/fixtures/reference-briefs.js';
import { askVersions } from './ai-versions.js';

const project = composeProject(REFERENCE_BRIEFS.trance, 'versions');
const BAR = project.ppq * 4;
const question = {
  scope: { startTick: 8 * BAR, durationTicks: 4 * BAR, trackIds: ['bass'], chords: false },
  prompt: 'A busier bass line',
};
const mock = (request: EditRequest) => mockEditProvider(request, new AbortController().signal);

describe('versions of an AI edit', () => {
  it('gives different versions of the same revision and leaves the project alone', async () => {
    const before = JSON.stringify(project);
    const versions = await askVersions(project, question, [0, 1, 2], [], mock);
    expect(versions.map(({ variation }) => variation)).toEqual([0, 1, 2]);
    expect(new Set(versions.map(({ plan }) => JSON.stringify(plan.change))).size).toBe(3);
    for (const { plan, project: next } of versions) {
      expect(plan.expectedRevision).toBe(project.revisionId);
      expect(next.revisionId).toBe(project.revisionId + 1);
    }
    expect(JSON.stringify(project)).toBe(before);
  });

  it('leaves out versions that are the same as another one', async () => {
    const same = (request: EditRequest) => mock({ ...request, variation: 0 });
    const versions = await askVersions(project, question, [0, 1, 2], [], same);
    expect(versions.map(({ variation }) => variation)).toEqual([0]);
    expect(await askVersions(project, question, [3], versions, same)).toEqual([]);
  });

  it('keeps the versions that worked and fails only when none did', async () => {
    const send = vi.fn((request: EditRequest) =>
      request.variation === 1 ? Promise.reject(new Error('No answer')) : mock(request),
    );
    const versions = await askVersions(project, question, [0, 1, 2], [], send);
    expect(send).toHaveBeenCalledTimes(3);
    expect(versions.map(({ variation }) => variation)).toEqual([0, 2]);
    await expect(askVersions(project, question, [1], versions, send)).rejects.toThrow('No answer');
  });

  it('refuses a version that breaks the rules without dropping the others', async () => {
    const versions = await askVersions(project, question, [0, 1], [], async (request) => {
      const answer = await mock(request);
      return request.variation ? answer : { ...(answer as object), revisionId: 99 };
    });
    expect(versions.map(({ variation }) => variation)).toEqual([1]);
  });
});
