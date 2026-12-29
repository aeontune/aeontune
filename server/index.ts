import 'dotenv/config';
import { freeProvider } from './ai-provider.js';
import { createApp } from './app.js';
import { createHostedAuth } from './hosted-auth.js';
import { mockEditProvider } from './mock-edit-provider.js';
import { mockSongProvider } from './mock-song-provider.js';

let auth;
try {
  auth = await createHostedAuth(process.env);
} catch (error) {
  console.error(
    error instanceof Error ? error.message : 'Could not initialize hosted authentication.',
  );
  process.exit(1);
}
const port = Number(process.env.PORT || 4201);
// The test service offers the mock to beta testers within the limits. Production never does.
const mock = auth ? auth.frontendPath !== undefined : process.env.AI_MOCK === 'true';
const app = createApp({
  auth,
  mockEdit: mock ? freeProvider(mockEditProvider) : undefined,
  mockSong: mock ? freeProvider(mockSongProvider) : undefined,
  origins: auth
    ? [auth.frontendOrigin]
    : (process.env.ALLOWED_ORIGINS || 'http://localhost:4200').split(',').map((s) => s.trim()),
  commitSha: process.env.RENDER_GIT_COMMIT || process.env.COMMIT_SHA,
  serviceName: process.env.RENDER_SERVICE_NAME,
  serveFrontend:
    !auth && (process.env.SERVE_FRONTEND === 'true' || process.argv.includes('--serve-frontend')),
  frontendHost: auth ? new URL(auth.callbackUrl).hostname : undefined,
});
app.listen(port, '0.0.0.0', () => console.log('AeonTune API listening on port ' + port));
