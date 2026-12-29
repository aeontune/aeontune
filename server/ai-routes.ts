import express, { Router } from 'express';
import type { ErrorRequestHandler, RequestHandler, Response } from 'express';
import { parseEditProposal, parseEditRequest } from '../shared/ai-edit.js';
import type { EditRequest } from '../shared/ai-edit.js';
import { parseSongProposal, parseSongRequest } from '../shared/ai-song.js';
import type { SongRequest } from '../shared/ai-song.js';
import { costMicros, MAX_OUTPUT_TOKENS } from './ai-provider.js';
import type { AiAnswer, AiProvider } from './ai-provider.js';
import type { AiOperation, AiRefusal, AiUsageStore } from './ai-usage.js';
import type { AccessStore } from './access.js';
import { sessionIdentity } from './auth.js';
import type { AuthConfig } from './auth.js';

export interface AiConfig {
  auth?: AuthConfig;
  /** Providers without network calls, for local development and the test service only */
  mockEdit?: AiProvider<EditRequest>;
  mockSong?: AiProvider<SongRequest>;
  mockTimeoutMs?: number;
}

interface AiRoute<Request, Proposal> {
  operation: AiOperation;
  provider?: AiProvider<Request>;
  disabled: string;
  bodyLimit: string;
  parseRequest: (value: unknown) => Request;
  parseProposal: (value: unknown, request: Request) => Proposal;
}

type HostedAi = AuthConfig & { access: AccessStore; usage: AiUsageStore };

const REFUSALS: Record<AiRefusal, { status: number; error: string }> = {
  disabled: { status: 503, error: 'AI is turned off' },
  forbidden: { status: 403, error: 'AI beta access required' },
  'too-expensive': { status: 503, error: 'This request could cost too much' },
  'daily-limit': { status: 429, error: 'Daily AI limit reached' },
  'rate-limit': { status: 429, error: 'Too many AI requests in a minute' },
  busy: { status: 429, error: 'Too many AI requests are running' },
  budget: { status: 503, error: 'The monthly AI budget is used up' },
};

function retryAfter(reason: AiRefusal) {
  if (reason === 'rate-limit') return 60;
  if (reason === 'busy') return 5;
  // Days are counted in UTC.
  if (reason === 'daily-limit') return 86_400 - Math.floor((Date.now() / 1000) % 86_400);
  return undefined;
}

function refuse(res: Response, reason: AiRefusal) {
  const { status, error } = REFUSALS[reason];
  const seconds = retryAfter(reason);
  if (seconds) res.set('Retry-After', String(seconds));
  res.status(status).json({ error, reason });
}

/** A hosted service may offer AI only with accounts, permissions and limits. */
function hostedAi({ auth, mockEdit, mockSong }: AiConfig): HostedAi | undefined {
  if (!auth || (!mockEdit && !mockSong)) return undefined;
  const { access, usage } = auth;
  // Only the test service serves previews, so production cannot offer the mock provider.
  if (!auth.frontendPath || !access || !usage)
    throw new Error(
      'The mock AI provider is for local development and the test service with AI limits only.',
    );
  return { ...auth, access, usage };
}

/** Refuse before the body is read. The later claim checks the permission again. */
function permission(hosted: HostedAi): RequestHandler {
  return async (req, res, next) => {
    if (req.get('Origin') !== hosted.frontendOrigin) {
      res.status(403).json({ error: 'Invalid request origin' });
      return;
    }
    const identity = await sessionIdentity(req, hosted);
    if (!identity) {
      res.status(401).json({ error: 'Sign-in required' });
      return;
    }
    if (!(await hosted.access.getAccess(identity.subject)).aiBeta) {
      refuse(res, 'forbidden');
      return;
    }
    res.locals.subject = identity.subject;
    next();
  };
}

function answer<Request, Proposal>(
  route: AiRoute<Request, Proposal>,
  provider: AiProvider<Request>,
  usage: AiUsageStore | undefined,
  timeoutMs: number,
): RequestHandler {
  const { operation, parseRequest, parseProposal } = route;
  const maxOutputTokens = MAX_OUTPUT_TOKENS[operation];
  return async (req, res) => {
    let request: Request;
    try {
      request = parseRequest(req.body);
    } catch {
      res.status(400).json({ error: 'Invalid request' });
      return;
    }

    let claim: string | undefined;
    if (usage) {
      const maxCost = costMicros(provider.price, {
        input: provider.maxInputTokens(request),
        output: maxOutputTokens,
      });
      // An error here refuses the request. The margin covers the time to settle.
      const result = await usage.claim(
        res.locals.subject as string,
        operation,
        maxCost,
        Math.ceil(timeoutMs / 1000) + 15,
      );
      if (result.outcome !== 'claimed') {
        refuse(res, result.outcome);
        return;
      }
      claim = result.id;
    }

    let cost: number | undefined;
    let proposal: Proposal | undefined;
    try {
      const signal = AbortSignal.timeout(timeoutMs);
      const timeout = new Promise<never>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('Timed out')), { once: true });
      });
      const reply: AiAnswer = await Promise.race([
        provider.ask(request, { signal, maxOutputTokens }),
        timeout,
      ]);
      if (reply.tokens) {
        cost = costMicros(provider.price, reply.tokens);
        if (reply.tokens.output > maxOutputTokens) throw new Error('Answer is too long');
      }
      proposal = parseProposal(reply.proposal, request);
    } catch {
      // The answer below says that it failed. Provider errors can contain prompts, so none is logged.
    }
    if (usage && claim) {
      // If this fails, the reservation stays in the monthly sum.
      await usage
        .settle(claim, cost)
        .catch(() => console.error('Could not record the cost of an AI request.'));
    }
    if (proposal === undefined)
      res.status(502).json({ error: 'The provider gave no usable proposal' });
    else res.json(proposal);
  };
}

export function createAiRouter(config: AiConfig) {
  const hosted = hostedAi(config);
  const { mockEdit, mockSong, mockTimeoutMs = 45_000 } = config;
  const router = Router();

  function add<Request, Proposal>(route: AiRoute<Request, Proposal>) {
    const { operation, provider, disabled, bodyLimit } = route;
    const path = '/api/v1/' + operation;
    router.use(path, (_req, res, next) => {
      res.set('Cache-Control', 'no-store');
      next();
    });
    if (!provider) {
      router.post(path, (_req, res) => {
        res.status(503).json({ error: disabled });
      });
      return;
    }
    if (hosted) router.post(path, permission(hosted));
    router.post(
      path,
      express.json({ limit: bodyLimit }),
      answer(route, provider, hosted?.usage, mockTimeoutMs),
    );
    // Errors of the body parser can quote the body. Keep them out of the default answer and log.
    const failed: ErrorRequestHandler = (error: { status?: unknown }, _req, res, next) => {
      if (res.headersSent) {
        next(new Error('AI is unavailable'));
        return;
      }
      if (error.status === 413) res.status(413).json({ error: 'The request is too large' });
      else if (typeof error.status === 'number' && error.status < 500)
        res.status(400).json({ error: 'Invalid request' });
      else res.status(503).json({ error: 'AI is unavailable' });
    };
    router.use(path, failed);
  }

  add({
    operation: 'edit',
    provider: mockEdit,
    disabled: 'AI editing is disabled pending security approval',
    bodyLimit: '64kb',
    parseRequest: parseEditRequest,
    parseProposal: parseEditProposal,
  });
  add({
    operation: 'song',
    provider: mockSong,
    disabled: 'AI composition is disabled pending security approval',
    bodyLimit: '16kb',
    parseRequest: parseSongRequest,
    parseProposal: parseSongProposal,
  });

  router.get('/api/v1/capabilities', async (req, res) => {
    let allowed = !hosted;
    if (hosted) {
      try {
        const identity = await sessionIdentity(req, hosted);
        allowed = !!identity && (await hosted.access.getAccess(identity.subject)).aiBeta;
      } catch {
        // The studio works without AI.
      }
    }
    res.set('Cache-Control', 'no-store');
    res.json({
      apiVersion: 1,
      ai: false,
      ...(allowed && mockEdit && { mockEdit: true }),
      ...(allowed && mockSong && { mockSong: true }),
    });
  });
  return router;
}
