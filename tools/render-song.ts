import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream, existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { openProjectFile } from '../shared/project-file.js';
import { cutWav } from './audio-file.js';
import { arguments_, bars, fail } from './cli.js';
import type { RenderJob, RenderMessage } from './render-page.js';

/*
 * Render an .aeon file to WAV without the studio, with the same code as Save WAV:
 *
 *   npm run render -- <song.aeon> [--out <mix.wav>] [--stems <folder>] [--mode mixed|dry|raw]
 *     [--only <track,...>] [--mute <track,...>] [--bars 9-16] [--no-mix] [--float] [--jobs 4]
 *
 * `--float` writes the mix with floats in place of 24 bits. They keep the peaks that the limiter
 * lets through above full scale, which `npm run loudness` then measures.
 *
 * It serves a page on a free port of this computer and opens it in a browser without a window.
 * Both end with the tool, so several renders can run at the same time.
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** Seconds without a sign of life after which the browser is taken to have failed */
const STALL_SECONDS = 90;

/** The headless browser: AEONTUNE_BROWSER, the newest one of Playwright, or an installed Chrome */
function findBrowser() {
  const given = process.env.AEONTUNE_BROWSER;
  if (given) return given;
  const caches = [
    join(homedir(), 'Library/Caches/ms-playwright'),
    join(homedir(), '.cache/ms-playwright'),
  ];
  for (const cache of caches.filter(existsSync)) {
    const versions = readdirSync(cache)
      .filter((name) => name.startsWith('chromium_headless_shell-'))
      .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
    for (const version of versions)
      for (const system of readdirSync(join(cache, version))) {
        const path = join(cache, version, system, 'chrome-headless-shell');
        if (existsSync(path)) return path;
      }
  }
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  return existsSync(chrome) ? chrome : fail('No Chromium found. Set AEONTUNE_BROWSER to one.');
}

const { paths, options, flags } = arguments_(
  ['--out', '--stems', '--mode', '--only', '--mute', '--bars', '--jobs'],
  ['--no-mix', '--float'],
);
if (paths.length !== 1) fail('Usage: npm run render -- <song.aeon> [--out mix.wav] [--stems dir]');
const file = resolve(paths[0]);
if (!existsSync(file)) fail(`There is no file ${file}`);
const range = options.has('--bars') ? bars(options.get('--bars')!) : undefined;
const mode = options.get('--mode') ?? 'mixed';
if (mode !== 'mixed' && mode !== 'dry' && mode !== 'raw') fail('--mode is mixed, dry or raw.');
const stems = options.has('--stems') ? resolve(options.get('--stems')!) : undefined;
const out = resolve(options.get('--out') ?? file.replace(/\.aeon$/i, '') + '.wav');
const list = (name: string) =>
  options
    .get(name)
    ?.split(',')
    .map((item) => item.trim())
    .filter(Boolean);
const job: RenderJob = {
  mix: !flags.has('--no-mix'),
  float: flags.has('--float'),
  stems: stems === undefined ? undefined : mode,
  only: list('--only'),
  mute: list('--mute'),
  endBar: range?.to,
  jobs: Number(options.get('--jobs') ?? 4),
};
if (!(job.jobs >= 1)) fail('--jobs is a number from 1.');
if (!job.mix && !stems) fail('--no-mix needs --stems.');

const started = performance.now();
const { project } = await openProjectFile(new Blob([readFileSync(file)]));
const barSeconds = 240 / project.tempoMap[0].bpm;
const work = mkdtempSync(join(tmpdir(), 'aeontune-render-'));
const written: string[] = [];
let settle: (failure?: string) => void = () => {};
const finished = new Promise<string | undefined>((resolve) => (settle = resolve));
let seen = performance.now();

const vite = await createServer({
  root,
  configFile: join(root, 'vite.config.ts'),
  logLevel: 'error',
  // Several renders must not write the same cache.
  cacheDir: join(work, 'vite'),
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: {
    entries: [],
    include: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
  },
});

const server = createHttpServer((request, response) => {
  void (async () => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    seen = performance.now();
    if (url.pathname === '/render/page') {
      response.setHeader('content-type', 'text/html');
      const page =
        '<!doctype html><meta charset="utf-8"><title>Render</title>' +
        '<script>addEventListener("error", ({ target, message }) => fetch("/render/message", { ' +
        'method: "POST", body: JSON.stringify({ type: "failed", text: message || ' +
        '"Could not load " + target.src }) }), true)</script>' +
        '<script type="module" src="/tools/render-page.ts"></script>';
      response.end(await vite.transformIndexHtml('/app/render.html', page));
    } else if (url.pathname === '/render/job') {
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify(job));
    } else if (url.pathname === '/render/project') {
      response.setHeader('content-length', statSync(file).size);
      createReadStream(file).pipe(response);
    } else if (url.pathname === '/render/file' && request.method === 'POST') {
      const name = url.searchParams.get('name')!.replace(/[/\\]/g, '-');
      const target = name === 'mix' ? out : join(stems!, `${name}.wav`);
      mkdirSync(dirname(target), { recursive: true });
      const part = join(work, `${written.length}-${Date.now()}.wav`);
      await pipeline(request, createWriteStream(part));
      if (range && range.from > 1)
        writeFileSync(target, cutWav(readFileSync(part), (range.from - 1) * barSeconds));
      else {
        // Another disk cannot take a rename.
        try {
          renameSync(part, target);
        } catch {
          writeFileSync(target, readFileSync(part));
        }
      }
      written.push(target);
      response.end();
    } else if (url.pathname === '/render/message' && request.method === 'POST') {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk as Buffer);
      const message = JSON.parse(Buffer.concat(chunks).toString()) as RenderMessage;
      response.end();
      if (message.type === 'alive' && process.stderr.isTTY)
        process.stderr.write(`\r${Math.round(message.done * 100)} % `);
      if (message.type === 'note') console.warn(message.text);
      if (message.type === 'done') settle();
      if (message.type === 'failed') settle(message.text);
    } else vite.middlewares(request, response);
  })().catch((error: unknown) => {
    response.statusCode = 500;
    response.end();
    settle(String(error));
  });
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address() as AddressInfo;

const browser = spawn(
  findBrowser(),
  [
    '--headless',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-extensions',
    '--mute-audio',
    `--user-data-dir=${join(work, 'profile')}`,
    '--remote-debugging-port=0',
    `http://127.0.0.1:${port}/render/page`,
  ],
  { stdio: ['ignore', 'ignore', 'pipe'] },
);
let complaints = '';
browser.stderr.on(
  'data',
  (data: Buffer) => (complaints = (complaints + String(data)).slice(-2000)),
);
browser.on('error', (error) => settle(`The browser did not start: ${error.message}`));
browser.on('exit', () => settle(`The browser ended before the render. ${complaints}`));
const watch = setInterval(() => {
  if (performance.now() - seen > STALL_SECONDS * 1000)
    settle(`The browser has not answered for ${STALL_SECONDS} seconds. ${complaints}`);
}, 1000);

async function clean() {
  clearInterval(watch);
  if (browser.exitCode === null && browser.signalCode === null) {
    const gone = new Promise((resolve) => browser.once('exit', resolve));
    browser.kill();
    await gone;
  }
  server.closeAllConnections();
  server.close();
  await vite.close();
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.once(signal, () => settle(`Stopped by ${signal}`));

const failure = await finished;
await clean();
if (failure) fail(failure);
const seconds = (performance.now() - started) / 1000;
const length = ((project.songEndTick ?? project.durationTicks) / project.ppq / 4) * barSeconds;
for (const path of written.sort()) console.log(path);
console.log(
  `${basename(file)}: ${written.length} files of ${Math.round(length)} s of song in ${seconds.toFixed(1)} s`,
);
