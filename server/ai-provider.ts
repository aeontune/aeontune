import type { AiOperation } from './ai-usage.js';

/** Highest number of tokens that a provider may write for one answer */
export const MAX_OUTPUT_TOKENS: Record<AiOperation, number> = { edit: 16_000, song: 1_200 };

/** Prices of one million tokens, in millionths of a US dollar */
export interface ModelPrice {
  input: number;
  output: number;
}

export interface AiTokens {
  input: number;
  output: number;
}

export interface AiAnswer {
  /** Untrusted data. The route checks it. */
  proposal: unknown;
  /** Left out if the provider did not report them. The whole reservation then counts as spent. */
  tokens?: AiTokens;
}

export interface AiProvider<Request> {
  price: ModelPrice;
  /** At least as many tokens as the provider will charge for reading this request */
  maxInputTokens(request: Request): number;
  /** The provider must pass `maxOutputTokens` on as a hard limit. */
  ask(
    request: Request,
    options: { signal: AbortSignal; maxOutputTokens: number },
  ): Promise<AiAnswer>;
}

/** Make a provider of a local generator that costs nothing. */
export function freeProvider<Request>(
  generate: (request: Request, signal: AbortSignal) => Promise<unknown>,
): AiProvider<Request> {
  return {
    price: { input: 0, output: 0 },
    maxInputTokens: () => 0,
    ask: async (request, { signal }) => ({ proposal: await generate(request, signal) }),
  };
}

/** Cost in millionths of a US dollar, rounded up */
export function costMicros(price: ModelPrice, tokens: AiTokens) {
  const values = [price.input, price.output, tokens.input, tokens.output];
  const cost = Math.ceil((tokens.input * price.input + tokens.output * price.output) / 1_000_000);
  if (values.some((value) => !Number.isFinite(value) || value < 0) || !Number.isSafeInteger(cost))
    throw new Error('Invalid AI cost');
  return cost;
}
