import express from 'express';
import cors from 'cors';
import { timingSafeEqual } from 'node:crypto';
import { resolve } from 'node:path';
import { GENRES, validateBrief } from '../shared/music.js';
import type { Brief } from '../shared/music.js';

export interface Config {
  origins: string[];
  accessToken?: string;
  apiKey?: string;
  model?: string;
  serveFrontend?: boolean;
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

function matchesToken(header: string | undefined, expected: string) {
  const actual = Buffer.from(header || '');
  const target = Buffer.from('Bearer ' + expected);
  return actual.length === target.length && timingSafeEqual(actual, target);
}

export function createApp(config: Config, provider: Provider = openAIProvider) {
  const app = express();
  app.disable('x-powered-by');
  app.use(
    cors({
      origin: (origin, callback) => callback(null, !origin || config.origins.includes(origin)),
    }),
  );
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
  app.get('/api/v1/capabilities', (_req, res) =>
    res.json({
      apiVersion: 1,
      ai: Boolean(config.accessToken && config.apiKey && config.model),
    }),
  );

  let windowStart = 0;
  let count = 0;
  app.post('/api/v1/compose', async (req, res) => {
    if (!config.accessToken || !config.apiKey || !config.model) {
      res.status(503).json({ error: 'AI composition is not configured' });
      return;
    }
    if (!matchesToken(req.get('authorization'), config.accessToken)) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const prompt = req.body?.prompt;
    if (typeof prompt !== 'string' || prompt.trim().length < 1 || prompt.length > 4000) {
      res.status(400).json({ error: 'Prompt must contain 1–4000 characters' });
      return;
    }
    const now = Date.now();
    if (now - windowStart >= 60000) {
      windowStart = now;
      count = 0;
    }
    if (count >= 6) {
      res.status(429).json({ error: 'Composition rate limit reached' });
      return;
    }
    count++;
    try {
      const brief = validateBrief(await provider(prompt, config));
      res.json({ brief });
    } catch {
      res.status(502).json({ error: 'AI provider failed to produce a valid composition' });
    }
  });
  if (config.serveFrontend) app.use(express.static(resolve('dist')));
  return app;
}
