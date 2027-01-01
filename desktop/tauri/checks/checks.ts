import { end, file, job, log, project } from './app.js';
import { play } from './play.js';

/*
 * Runs in the web view of the app and not in a browser. A render uses the page of `npm run render`,
 * whose requests to its server go to the app here.
 */

const failed = (error: unknown) =>
  void log({
    failed: error instanceof Error ? `${error.message}\n${error.stack}` : String(error),
  }).then(() => end(1));
addEventListener('unhandledrejection', ({ reason }) => failed(reason));
addEventListener('error', ({ error, message }) => failed(error ?? message));
addEventListener('securitypolicyviolation', ({ violatedDirective, blockedURI }) => {
  void log({ refusedByPolicy: violatedDirective, blockedURI });
});

const has = (owner: object, name: string) => name in owner;
await log({
  agent: navigator.userAgent,
  address: location.origin,
  secure: isSecureContext,
  audioWorklet: has(AudioContext.prototype, 'audioWorklet'),
  offlineSuspend: has(OfflineAudioContext.prototype, 'suspend'),
  webMidi: has(navigator, 'requestMIDIAccess'),
  microphone: !!navigator.mediaDevices?.getUserMedia,
  outputTimestamp: has(AudioContext.prototype, 'getOutputTimestamp'),
  outputLatency: has(AudioContext.prototype, 'outputLatency'),
  indexedDb: has(globalThis, 'indexedDB'),
  subtle: !!crypto.subtle,
});

const wanted = await job();
if (wanted.kind === 'play') {
  await play(wanted);
  await end(0);
} else {
  const ask = globalThis.fetch;
  const started = performance.now();
  globalThis.fetch = async (input, init) => {
    const address = typeof input === 'string' ? input : '';
    if (!address.startsWith('/render/')) return ask(input, init);
    const url = new URL(address, location.origin);
    if (url.pathname === '/render/job') return Response.json(wanted.render);
    if (url.pathname === '/render/project') return new Response(await project());
    if (url.pathname === '/render/file')
      await file(url.searchParams.get('name')!, await (init!.body as Blob).arrayBuffer());
    if (url.pathname === '/render/message') {
      const message = JSON.parse(String(init!.body)) as { type: string };
      if (message.type !== 'alive') await log(message);
      if (message.type === 'done') {
        await log({ seconds: (performance.now() - started) / 1000 });
        await end(0);
      }
      if (message.type === 'failed') await end(1);
    }
    return new Response();
  };
  await import('../../../tools/render-page.js');
}
