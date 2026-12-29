import express from 'express';
import type { RequestHandler } from 'express';
import cors from 'cors';
import { resolve } from 'node:path';
import { GENRES, validateBrief } from '../shared/music.js';
import type { Brief } from '../shared/music.js';
import { createAuthRouter } from './auth.js';
import type { AuthConfig } from './auth.js';
import { parseEditProposal, parseEditRequest } from '../shared/ai-edit.js';
import { parseSongProposal, parseSongRequest } from '../shared/ai-song.js';
import type { EditProvider } from './mock-edit-provider.js';
import type { SongProvider } from './mock-song-provider.js';

export interface Config {
  origins: string[];
  apiKey?: string;
  model?: string;
  serveFrontend?: boolean;
  frontendHost?: string;
  commitSha?: string;
  serviceName?: string;
  auth?: AuthConfig;
  /** Providers without network calls, for local development and tests only */
  mockEdit?: EditProvider;
  mockSong?: SongProvider;
  mockTimeoutMs?: number;
}

export type Provider = (prompt: string, config: Config) => Promise<Brief>;

const briefSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    title: { type: 'string' },
    genre: { type: 'string', enum: [...GENRES] },
    bpm: { type: 'integer' },
    root: { type: 'integer' },
    mode: { type: 'string', enum: ['major', 'minor'] },
    barsPerSection: { type: 'integer', enum: [8, 16, 32] },
    chordDegrees: { type: 'array', items: { type: 'integer' } },
    motifDegrees: { type: 'array', items: { type: 'integer' } },
    seed: { type: 'integer' },
  },
  required: [
    'title',
    'genre',
    'bpm',
    'root',
    'mode',
    'barsPerSection',
    'chordDegrees',
    'motifDegrees',
    'seed',
  ],
};

export const openAIProvider: Provider = async (prompt, config) => {
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + config.apiKey, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(45000),
    body: JSON.stringify({
      model: config.model,
      store: false,
      instructions:
        'Create an original electronic music brief. BPM 100–160; root pitch class 0=C through 11=B; four chord scale degrees 0–6; eight melody scale degrees 0–6; seed integer 0–4294967295; title 1–100 characters. Choose barsPerSection 8, 16 or 32. Follow the requested musical style within the available choices.',
      input: prompt,
      max_output_tokens: 1200,
      text: {
        format: { type: 'json_schema', name: 'music_brief', strict: true, schema: briefSchema },
      },
    }),
  });
  if (!response.ok) throw new Error('Provider request failed');
  const body = (await response.json()) as {
    output?: { content?: { type: string; text?: string }[] }[];
  };
  const output = body.output
    ?.flatMap((item) => item.content || [])
    .find((item) => item.type === 'output_text')?.text;
  if (!output) throw new Error('Provider returned no brief');
  return validateBrief(JSON.parse(output));
};

/** Ask a mock provider. Its answer reaches the browser only if it passes the check. */
function mockHandler<Request, Proposal>(
  provider: (request: Request, signal: AbortSignal) => Promise<unknown>,
  parseRequest: (value: unknown) => Request,
  parseProposal: (value: unknown, request: Request) => Proposal,
  timeoutMs = 45_000,
): RequestHandler {
  return async (req, res) => {
    res.set('Cache-Control', 'no-store');
    let request: Request;
    try {
      request = parseRequest(req.body);
    } catch {
      res.status(400).json({ error: 'Invalid request' });
      return;
    }
    try {
      const signal = AbortSignal.timeout(timeoutMs);
      const timeout = new Promise<never>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('Timed out')), { once: true });
      });
      res.json(parseProposal(await Promise.race([provider(request, signal), timeout]), request));
    } catch {
      res.status(502).json({ error: 'The provider gave no usable proposal' });
    }
  };
}

export function createApp(config: Config) {
  // The hosted services have no quotas yet, so they cannot offer even the mock provider.
  if (config.auth && (config.mockEdit || config.mockSong))
    throw new Error('The mock AI provider is for local development only.');
  const app = express();
  app.disable('x-powered-by');
  app.use(
    cors((req, callback) => {
      const { origin } = req.headers;
      callback(null, {
        origin: !origin || config.origins.includes(origin),
        credentials: Boolean(config.auth && origin === config.auth.frontendOrigin),
      });
    }),
  );
  // Only the local mocks read a body. Without them the routes refuse before parsing.
  app.post('/api/v1/edit', (_req, res, next) => {
    if (config.mockEdit) next();
    else res.status(503).json({ error: 'AI editing is disabled pending security approval' });
  });
  app.post('/api/v1/song', (_req, res, next) => {
    if (config.mockSong) next();
    else res.status(503).json({ error: 'AI composition is disabled pending security approval' });
  });
  app.use('/api/v1/edit', express.json({ limit: '64kb' }));
  app.use(express.json({ limit: '16kb' }));
  app.get('/health', (_req, res) => res.json({ status: 'ok' }));
  app.get('/version', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({
      apiVersion: 1,
      commitSha: config.commitSha || null,
      serviceName: config.serviceName || 'local',
    });
  });
  // Keep the Render default hostname out of the sign-in flow. Health probes can use either host.
  app.use((req, res, next) => {
    if (config.frontendHost && req.hostname !== config.frontendHost) {
      res.sendStatus(404);
      return;
    }
    next();
  });
  app.use(createAuthRouter(config.auth));
  app.get('/api/v1/capabilities', (_req, res) =>
    res.json({
      apiVersion: 1,
      ai: false,
      ...(config.mockEdit && { mockEdit: true }),
      ...(config.mockSong && { mockSong: true }),
    }),
  );
  const { mockEdit, mockSong, mockTimeoutMs } = config;
  if (mockEdit)
    app.post(
      '/api/v1/edit',
      mockHandler(mockEdit, parseEditRequest, parseEditProposal, mockTimeoutMs),
    );
  if (mockSong)
    app.post(
      '/api/v1/song',
      mockHandler(mockSong, parseSongRequest, parseSongProposal, mockTimeoutMs),
    );

  // Mandatory security gate: no live provider calls before Google login and beta authorization.
  app.post('/api/v1/compose', (_req, res) => {
    res.status(503).json({ error: 'AI composition is disabled pending security approval' });
  });
  if (config.serveFrontend) app.use(express.static(resolve('dist')));
  return app;
}
