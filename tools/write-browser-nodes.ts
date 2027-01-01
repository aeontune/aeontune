import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findBrowser } from './browser.js';

/*
 * Record what the audio nodes of Chromium make of known signals:
 *
 *   npm run cases:nodes
 *
 * The player in `native/crates/aeon-play` has nodes of its own, and its tests compare them with
 * this file. Run it again only for a new case or to follow a new browser.
 */

const FILE = new URL('../native/crates/aeon-play/tests/nodes.json', import.meta.url);

/** Runs in the browser, so it uses nothing from outside itself. */
async function record() {
  const rate = 48_000;
  /** The same noise as `noise` in the tests */
  const noise = (frames: number, seed: number) => {
    let state = seed >>> 0;
    return Float32Array.from({ length: frames }, () => {
      state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
      return (state / 2_147_483_648 - 1) * 0.5;
    });
  };
  const render = async (
    channels: number,
    input: readonly Float32Array[],
    build: (context: OfflineAudioContext, source: AudioNode) => AudioNode,
  ) => {
    const frames = input[0].length;
    const context = new OfflineAudioContext(channels, frames, rate);
    const buffer = context.createBuffer(input.length, frames, rate);
    input.forEach((samples, index) => buffer.getChannelData(index).set(samples));
    const source = context.createBufferSource();
    source.buffer = buffer;
    build(context, source).connect(context.destination);
    source.start(0);
    const output = await context.startRendering();
    return Array.from({ length: channels }, (_, index) =>
      Array.from(output.getChannelData(index), (x) => Number(x.toPrecision(9))),
    );
  };

  const filters = [];
  for (const [type, hz, q, gain] of [
    ['lowpass', 800, 3, 0],
    ['lowpass', 21_600, 0, 0],
    ['highpass', 300, -1.25, 0],
    ['highpass', 10, 2.3, 0],
    ['peaking', 1200, 1.5, -7],
    ['lowshelf', 100, 1, 6],
    ['highshelf', 8000, 1, -4],
  ] as const) {
    const [output] = await render(1, [noise(400, 2)], (context, source) => {
      const filter = new BiquadFilterNode(context, { type, frequency: hz, Q: q, gain });
      return source.connect(filter);
    });
    filters.push({ type, hz, q, gain, output });
  }

  const [sweep] = await render(1, [noise(1200, 2)], (context, source) => {
    const filter = context.createBiquadFilter();
    filter.frequency.setValueAtTime(200, 0);
    filter.frequency.exponentialRampToValueAtTime(9000, 1000 / rate);
    filter.Q.setValueAtTime(0, 0);
    filter.Q.linearRampToValueAtTime(18, 900 / rate);
    return source.connect(filter);
  });

  const pans = [];
  for (const pan of [-1, -0.3, 0, 0.45, 1])
    for (const channels of [1, 2]) {
      const input = [noise(32, 3), noise(32, 4)].slice(0, channels);
      const output = await render(2, input, (context, source) =>
        source.connect(new StereoPannerNode(context, { pan })),
      );
      pans.push({ pan, channels, output });
    }

  const [delay] = await render(1, [noise(2400, 5)], (context, source) => {
    const node = new DelayNode(context, { maxDelayTime: 1, delayTime: 0.0213371 });
    const feedback = new GainNode(context, { gain: 0.6 });
    source.connect(node).connect(feedback).connect(node);
    return node;
  });

  const shaped = async (input: Float32Array, curve: Float32Array<ArrayBuffer>) => {
    const [output] = await render(1, [input], (context, source) =>
      source.connect(new WaveShaperNode(context, { curve, oversample: '2x' })),
    );
    return output;
  };
  const click = new Float32Array(400);
  click[0] = 1;
  const straight = Float32Array.from({ length: 1025 }, (_, index) => index / 512 - 1);
  const drive = straight.map((x) => Math.tanh(x * 2));

  const [triangle] = await render(1, [new Float32Array(4000)], (context) => {
    const source = new OscillatorNode(context, { type: 'triangle', frequency: 440 });
    source.start(100.25 / rate);
    return source;
  });
  // A note whose pitch is written for its start, in the middle of a block, and then slides
  const [slide] = await render(1, [new Float32Array(2000)], (context) => {
    const source = new OscillatorNode(context, { type: 'triangle' });
    const start = 200.25 / rate;
    source.frequency.setValueAtTime(110, start);
    source.frequency.exponentialRampToValueAtTime(165, start + 0.01);
    source.start(start);
    return source;
  });

  return {
    filters,
    sweep,
    pans,
    delay,
    overdriveClick: await shaped(click, straight),
    overdrive: await shaped(
      noise(1000, 1).map((x) => x * 2.5),
      drive,
    ),
    triangle,
    slide,
  };
}

const work = mkdtempSync(join(tmpdir(), 'aeontune-nodes-'));
const answer = await new Promise<string>((resolve, reject) => {
  const server = createServer((request, response) => {
    if (request.method !== 'POST') {
      response.setHeader('content-type', 'text/html');
      // `tsx` marks functions by a helper that the page does not have.
      response.end(`<!doctype html><script>const __name = (x) => x;
        (${record.toString()})()
          .then((result) => fetch('/', { method: 'POST', body: JSON.stringify(result) }))
          .catch((error) => fetch('/', { method: 'POST', body: 'Failed: ' + error.stack }));
      </script>`);
      return;
    }
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      response.end();
      browser.kill();
      server.closeAllConnections();
      server.close();
      const text = Buffer.concat(chunks).toString();
      if (text.startsWith('Failed')) reject(new Error(text));
      else resolve(text);
    });
  });
  let browser: ReturnType<typeof spawn>;
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address() as AddressInfo;
    browser = spawn(
      findBrowser(),
      [
        '--headless',
        '--no-first-run',
        '--remote-debugging-port=0',
        `--user-data-dir=${work}`,
        `http://127.0.0.1:${port}/`,
      ],
      { stdio: 'ignore' },
    );
    browser.on('error', reject);
  });
});
writeFileSync(FILE, answer.replaceAll('],"', '],\n"') + '\n');
rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
console.log(`${Math.round(answer.length / 1024)} KB from the nodes of the browser`);
