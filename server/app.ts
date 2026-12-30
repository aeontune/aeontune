import express from 'express';
import cors from 'cors';
import { resolve } from 'node:path';
import { GENRES, validateBrief } from '../shared/music.js';
import type { Brief } from '../shared/music.js';
import { createAiRouter } from './ai-routes.js';
import type { AiConfig } from './ai-routes.js';
import { createAuthRouter } from './auth.js';

export interface Config extends AiConfig {
  origins: string[];
  apiKey?: string;
  model?: string;
  serveFrontend?: boolean;
  frontendHost?: string;
  commitSha?: string;
  serviceName?: string;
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

export function createApp(config: Config) {
  const app = express();
  app.disable('x-powered-by');
  // The API answers with JSON and redirects. No page may frame an answer, read it as a script or
  // an image, or guess another type for it, and browsers keep to HTTPS.
  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Strict-Transport-Security': 'max-age=31536000',
      'Cross-Origin-Resource-Policy': 'same-site',
    });
    // The local server that also serves the frontend leaves the policy to the pages.
    if (!config.serveFrontend)
      res.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    next();
  });
  app.use(
    cors((req, callback) => {
      const { origin } = req.headers;
      callback(null, {
        origin: !origin || config.origins.includes(origin),
        credentials: Boolean(config.auth && origin === config.auth.frontendOrigin),
      });
    }),
  );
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
  // These routes check permissions before they read a body, so they come before the parser.
  app.use(createAiRouter(config));
  app.use(express.json({ limit: '16kb' }));
  app.use(createAuthRouter(config.auth));

  // Mandatory security gate: no live provider calls before Google login and beta authorization.
  app.post('/api/v1/compose', (_req, res) => {
    res.status(503).json({ error: 'AI composition is disabled pending security approval' });
  });
  if (config.serveFrontend) app.use(express.static(resolve('dist')));
  return app;
}
