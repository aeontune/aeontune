import { createEditRequest, parseEditProposal, planEdit } from '../shared/ai-edit.js';
import type { EditRequest, EditScope, PlannedEdit } from '../shared/ai-edit.js';
import { applyProjectEdit } from '../shared/project-edits.js';
import type { Project } from '../shared/project.js';

/** Versions that one request asks for at once */
export const FIRST_VERSIONS = 3;
/** Versions to choose from at the same time */
export const MAX_VERSIONS = 6;

/** A proposal that is not part of the project yet */
export interface Proposal {
  /** Number of the version, from 0. It stays the same when others are added. */
  readonly variation: number;
  readonly plan: PlannedEdit;
  /** The project as it would be after accepting */
  readonly project: Project;
}

export interface Question {
  readonly scope: EditScope;
  readonly prompt: string;
}

/**
 * Ask for versions of one edit at the same time. All start from the same revision, so any one of
 * them can be accepted. Versions that change the project in the same way as an earlier one are left
 * out. A version that fails does not take the others with it.
 */
export async function askVersions(
  project: Project,
  { scope, prompt }: Question,
  variations: readonly number[],
  known: readonly Proposal[],
  send: (request: EditRequest) => Promise<unknown>,
): Promise<Proposal[]> {
  const answers = await Promise.allSettled(
    variations.map(async (variation): Promise<Proposal> => {
      const request = createEditRequest(project, scope, prompt, variation);
      const plan = planEdit(project, scope, parseEditProposal(await send(request), request));
      const { change, expectedRevision } = plan;
      return {
        variation,
        plan,
        project: applyProjectEdit(project, { ...change, expectedRevision }),
      };
    }),
  );
  const seen = new Set(known.map(({ plan }) => JSON.stringify(plan.change)));
  const fresh = answers.flatMap((answer) => {
    if (answer.status === 'rejected') return [];
    const key = JSON.stringify(answer.value.plan.change);
    if (seen.has(key)) return [];
    seen.add(key);
    return [answer.value];
  });
  const failure = answers.find((answer) => answer.status === 'rejected');
  if (!fresh.length && failure) throw failure.reason;
  return fresh;
}
