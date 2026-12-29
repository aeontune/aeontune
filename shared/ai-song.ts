import { validateSongPlan } from './music.js';
import type { SongPlan } from './music.js';
import { MAX_PROMPT_LENGTH } from './ai-edit.js';

export const AI_SONG_VERSION = 1;

/** All that a provider gets to know about a new song */
export interface SongRequest {
  readonly version: typeof AI_SONG_VERSION;
  readonly prompt: string;
  /** Counts from 0 when the user asks for another version of the same prompt */
  readonly variation: number;
}

/** A plan, not notes. Our own generator writes the notes, so every plan gives a valid song. */
export interface SongProposal {
  readonly version: typeof AI_SONG_VERSION;
  readonly summary: string;
  readonly plan: SongPlan;
}

const record = (value: unknown) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid data');
  return value as Record<string, unknown>;
};

/** Check a request from a browser and return only its known fields. */
export function parseSongRequest(value: unknown): SongRequest {
  const { version, prompt, variation } = record(value);
  if (
    version !== AI_SONG_VERSION ||
    typeof prompt !== 'string' ||
    !prompt.trim() ||
    prompt.length > MAX_PROMPT_LENGTH ||
    typeof variation !== 'number' ||
    !Number.isInteger(variation) ||
    variation < 0 ||
    variation > 1000
  )
    throw new Error('Invalid song request');
  return { version, prompt: prompt.trim(), variation };
}

/** Check the answer of a provider. One bad value refuses the whole plan. */
export function parseSongProposal(value: unknown): SongProposal {
  const { version, summary, plan } = record(value);
  if (
    version !== AI_SONG_VERSION ||
    typeof summary !== 'string' ||
    !summary.trim() ||
    summary.length > 300
  )
    throw new Error('Invalid song proposal');
  return { version, summary: summary.trim(), plan: validateSongPlan(plan) };
}
