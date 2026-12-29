import type { Pool } from 'pg';

export type AiOperation = 'edit' | 'song';

export const AI_REFUSALS = [
  /** AI is switched off */
  'disabled',
  /** The user has no permission to use the service key */
  'forbidden',
  /** One request may not cost this much */
  'too-expensive',
  /** The user has used the requests of this UTC day */
  'daily-limit',
  /** The user asked too often within a minute */
  'rate-limit',
  /** Too many requests are running */
  'busy',
  /** The rest of the monthly budget does not cover this request */
  'budget',
] as const;
export type AiRefusal = (typeof AI_REFUSALS)[number];

export type AiClaim =
  { readonly outcome: 'claimed'; readonly id: string } | { readonly outcome: AiRefusal };

/** Requests and costs of the current UTC month. Money is in millionths of a US dollar. */
export interface AiUsageReport {
  readonly enabled: boolean;
  /** Null if the limits are missing. All requests are then refused. */
  readonly limits: {
    readonly userDailyRequests: number;
    readonly userMinuteRequests: number;
    readonly monthlyCostMicros: number;
  } | null;
  readonly monthRequests: number;
  readonly monthCostMicros: number;
  readonly todayRequests: number;
  readonly running: number;
  /** At most 50 accounts, the highest cost first */
  readonly accounts: readonly {
    readonly email: string;
    readonly todayRequests: number;
    readonly monthRequests: number;
    readonly monthCostMicros: number;
  }[];
}

/** Claim before each provider call, and settle after it. An error means that the call must not run. */
export interface AiUsageStore {
  /**
   * Check the permission and every limit, and reserve the highest possible cost.
   * After `maxSeconds` the request no longer counts as running, even if it was never settled.
   */
  claim(
    subject: string,
    operation: AiOperation,
    maxCostMicros: number,
    maxSeconds: number,
  ): Promise<AiClaim>;
  /** Record the cost once. Without a known cost, the whole reservation counts as spent. */
  settle(id: string, costMicros?: number): Promise<boolean>;
  /** Refuse all new requests. Only the database owner can turn AI on again. */
  stop(actor: string): Promise<'stopped' | 'forbidden'>;
  /** Read the usage. Only an active administrator gets an answer. */
  report(actor: string): Promise<AiUsageReport | undefined>;
}

/** Money is in whole millionths of a US dollar. */
function checkMicros(value: number) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid AI cost');
  return value;
}

export class PostgresAiUsageStore implements AiUsageStore {
  constructor(private readonly pool: Pool) {}

  async claim(
    subject: string,
    operation: AiOperation,
    maxCostMicros: number,
    maxSeconds: number,
  ): Promise<AiClaim> {
    const { rows } = await this.pool.query<{ outcome: string; id: string | null }>(
      'SELECT outcome, claim_id AS id FROM public.claim_ai_usage($1, $2, $3, $4)',
      [subject, operation, checkMicros(maxCostMicros), maxSeconds],
    );
    const row = rows[0];
    if (row?.outcome === 'claimed' && row.id) return { outcome: 'claimed', id: row.id };
    const refusal = AI_REFUSALS.find((item) => item === row?.outcome);
    if (!refusal) throw new Error('Unexpected AI usage answer');
    return { outcome: refusal };
  }

  async settle(id: string, costMicros?: number) {
    const { rows } = await this.pool.query<{ settled: boolean }>(
      'SELECT public.settle_ai_usage($1, $2) AS settled',
      [id, costMicros === undefined ? null : checkMicros(costMicros)],
    );
    return rows[0].settled;
  }

  async stop(actor: string) {
    const { rows } = await this.pool.query<{ result: 'stopped' | 'forbidden' }>(
      'SELECT public.stop_ai($1) AS result',
      [actor],
    );
    return rows[0].result;
  }

  async report(actor: string) {
    const { rows } = await this.pool.query<{ report: AiUsageReport | null }>(
      'SELECT public.ai_usage_report($1) AS report',
      [actor],
    );
    return rows[0].report ?? undefined;
  }
}
