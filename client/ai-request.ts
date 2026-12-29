import type { AiRefusal } from '../server/ai-usage.js';

const REFUSALS: Record<AiRefusal, string> = {
  disabled: 'AI is turned off right now.',
  forbidden: 'Your account does not have access to AI.',
  'too-expensive': 'This request is too large. Choose fewer bars or tracks.',
  'daily-limit': 'You have used all AI versions for today. The limit resets at midnight UTC.',
  'rate-limit': 'Too many versions in a minute. Wait a moment and try again.',
  busy: 'Too many AI requests are running. Try again in a moment.',
  budget: 'The AI budget of this month is used up.',
};

/** The message is for the user. */
export class AiRefused extends Error {}

/** Send one AI request. Its answer is untrusted. */
export async function askAi(path: string, body: unknown, signal: AbortSignal, signedIn: boolean) {
  const failed = new AiRefused('Could not get a proposal. Try again.');
  const response = await fetch(__API_URL__ + path, {
    method: 'POST',
    credentials: signedIn ? 'include' : 'omit',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  }).catch(() => {
    throw failed;
  });
  if (response.status === 401) throw new AiRefused('Your session has ended. Sign in again.');
  const answer: unknown = await response.json().catch(() => {
    throw failed;
  });
  if (response.ok) return answer;
  const reason = (answer as { reason?: unknown } | null)?.reason;
  throw typeof reason === 'string' && Object.hasOwn(REFUSALS, reason)
    ? new AiRefused(REFUSALS[reason as AiRefusal])
    : failed;
}
