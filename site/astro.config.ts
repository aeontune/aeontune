import { defineConfig } from 'astro/config';
import {
  resourceDirectives,
  scriptSources,
  STYLE_SOURCES,
} from '../shared/content-security-policy.js';

const apiUrl =
  process.env.API_URL || (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:4201');
// As in src/site.ts: only the public site has analytics.
const policy = {
  apiUrl,
  analytics:
    process.env.PR_PREVIEW !== 'true' &&
    process.env.PUBLIC_LANDING === 'true' &&
    Boolean(process.env.UMAMI_WEBSITE_ID),
};

export default defineConfig({
  site: 'https://aeontune.com',
  // The site is served from the root of the origin, or from /pr-N/ in a preview. The app is
  // built separately into dist/app.
  base: process.env.BASE_HREF || '/',
  outDir: '../dist',
  trailingSlash: 'always',
  build: { assets: 'assets' },
  devToolbar: { enabled: false },
  // Highlighted code would need style attributes, which the policy refuses. Code is shown plain.
  markdown: { syntaxHighlight: false },
  // Astro writes the policy into each built page and adds the hash of the inline session script.
  security: {
    csp: {
      // The Instruments page plays samples from its own files. The app plays none this way.
      directives: [...resourceDirectives(policy), "media-src 'self'"],
      scriptDirective: { resources: scriptSources(policy) },
      styleDirective: { resources: STYLE_SOURCES },
    },
  },
  server: { port: 4202 },
  vite: {
    define: {
      __API_URL__: JSON.stringify(apiUrl),
      __PR_PREVIEW__: process.env.PR_PREVIEW === 'true',
    },
    // Bundle Astro's own cookie version. The prerender step would otherwise resolve the older
    // copy that Express installs at the top level.
    environments: { prerender: { resolve: { noExternal: ['cookie'] } } },
    server: {
      strictPort: true,
      // The brand files and shared modules live outside site/.
      fs: { allow: ['..'] },
    },
  },
});
