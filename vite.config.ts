import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { buildVersion } from './shared/build-version.js';
import { contentSecurityPolicy } from './shared/content-security-policy.js';
import { siteOrigin } from './shared/site-origin.js';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const metadata = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
    version: string;
  };
  const version = metadata.version;
  const sha = env.COMMIT_SHA || process.env.COMMIT_SHA || '';
  const preview = (env.PR_PREVIEW || process.env.PR_PREVIEW) === 'true';
  const desktop = mode.startsWith('desktop');
  const apiUrl = env.API_URL || (mode === 'development' ? 'http://localhost:4201' : '');
  return {
    plugins: [
      react(),
      {
        // Only a build has the policy. The dev server needs inline scripts and a socket.
        name: 'content-security-policy',
        apply: 'build',
        transformIndexHtml: () => [
          {
            tag: 'meta',
            // Before every script and style sheet, as a browser applies it from there on.
            injectTo: 'head-prepend',
            attrs: {
              'http-equiv': 'Content-Security-Policy',
              // The app loads no script of another party. Only content pages have analytics.
              content: contentSecurityPolicy({ apiUrl, analytics: false, wasm: true, desktop }),
            },
          },
        ],
      },
      {
        // The services that show a link preview do not follow a relative address of the picture.
        // Vite fills in its path after this hook.
        name: 'link-preview-address',
        apply: 'build',
        transformIndexHtml: {
          order: 'post',
          handler: (html) =>
            html.replace('<meta property="og:image" content="', `$&${siteOrigin(preview)}`),
        },
      },
    ],
    // The app is one part of the site. The content site in site/ is built into dist first.
    base: desktop ? '/' : (env.BASE_HREF || '/') + 'app/',
    build: desktop
      ? {
          outDir: 'dist-desktop',
          rollupOptions: {
            input: [
              'index.html',
              // Pages that the app opens only when it is built with its checks
              ...(mode === 'desktop-checks' ? ['desktop/tauri/checks/checks.html'] : []),
            ],
          },
        }
      : { outDir: 'dist/app' },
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
      __API_URL__: JSON.stringify(apiUrl),
      __DESKTOP__: JSON.stringify(desktop),
    },
  };
});
