import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream, mkdtempSync, rmSync, statSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { findBrowser } from './browser.js';
import type { RenderJob, RenderMessage } from './render-page.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** Seconds without a sign of life after which the browser is taken to have failed */
const STALL_SECONDS = 90;

/**
 * Render an .aeon file with the WAV export of the studio. It serves a page on a free port of this
 * computer and opens it in a browser without a window. Both end with the render, so several can
 * run at the same time.
 * @param take Gets each file when it is ready, at a path that is gone afterwards: `mix`, or the
 * number and the name of a track or a group
 */
export async function renderFiles(
  file: string,
  job: RenderJob,
  take: (name: string, path: string) => void | Promise<void>,
) {
  const work = mkdtempSync(join(tmpdir(), 'aeontune-render-'));
  let received = 0;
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
        const part = join(work, `${received++}.wav`);
        await pipeline(request, createWriteStream(part));
        await take(name, part);
        rmSync(part, { force: true });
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
  const stop = (signal: NodeJS.Signals) => settle(`Stopped by ${signal}`);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, stop);

  const failure = await finished;
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.off(signal, stop);
  await clean();
  if (failure) throw new Error(failure);
}
