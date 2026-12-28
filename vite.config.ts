import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { analyticsTags } from './shared/analytics.js';
import { buildVersion } from './shared/build-version.js';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const metadata = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
    version: string;
  };
  const version = metadata.version;
  const sha = env.COMMIT_SHA || process.env.COMMIT_SHA || '';
  const preview = (env.PR_PREVIEW || process.env.PR_PREVIEW) === 'true';
  const publicLanding = !preview && env.PUBLIC_LANDING === 'true';
  return {
    plugins: [
      react(),
      {
        name: 'analytics',
        transformIndexHtml: () => analyticsTags(publicLanding ? env.UMAMI_WEBSITE_ID : undefined),
      },
    ],
    // The app is one part of the site. The content site in site/ is built into dist first.
    base: (env.BASE_HREF || '/') + 'app/',
    build: { outDir: 'dist/app' },
    server: {
      host: '0.0.0.0',
      port: 4200,
      strictPort: true,
      // Show the content site and the app on one origin, as in production.
      proxy: { '^/(?!app/)': 'http://localhost:4202' },
    },
    define: {
      __BUILD_VERSION__: JSON.stringify(buildVersion(version, preview, sha)),
      __BUILD_SHA__: JSON.stringify(sha),
      __PR_PREVIEW__: JSON.stringify(preview),
      __API_URL__: JSON.stringify(
        env.API_URL || (mode === 'development' ? 'http://localhost:4201' : ''),
      ),
    },
  };
});
