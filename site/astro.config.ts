import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://www.aeontune.com',
  // The site is served from the root of the origin, or from /pr-N/ in a preview. The app is
  // built separately into dist/app.
  base: process.env.BASE_HREF || '/',
  outDir: '../dist',
  trailingSlash: 'always',
  build: { assets: 'assets' },
  devToolbar: { enabled: false },
  server: { port: 4202 },
  vite: {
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
