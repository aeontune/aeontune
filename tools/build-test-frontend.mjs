import { execFileSync } from 'node:child_process';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { readTestAuthSettings, TEST_FRONTEND } from '../dist-server/server/test-auth.js';

if (readTestAuthSettings(process.env)) {
  const vite = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url));
  execFileSync(process.execPath, [vite, 'build'], {
    stdio: 'inherit',
    env: {
      PATH: process.env.PATH,
      NODE_ENV: 'production',
      API_URL: TEST_FRONTEND,
      BASE_HREF: '/',
      PR_PREVIEW: 'false',
      COMMIT_SHA: process.env.RENDER_GIT_COMMIT ?? '',
    },
  });
}
