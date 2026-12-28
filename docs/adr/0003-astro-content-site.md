# ADR 0003: Astro content site with the app under /app/

Status: accepted, 2026-12-28.

Context: The React app served the whole of the production site, including the front page. Analytics saw a single page, and new content meant changing the app. The owner wants Markdown content pages, sign-in only in the app, and the option to move the app into its own build repository later.

Decision: add an Astro site in `site/` that owns the root path and all public pages. The React app moves to `/app/`. The two are separate builds in the existing npm project and are published as one static artifact. Astro sends no client-side framework code. Google sign-in returns to `app/` below the configured frontend path.

Consequences: both stay on one origin, so projects saved in the browser, CORS and the session cookie keep working. The site and the app are still deployed together. Moving the app to another repository means replacing the `build:client` step with a downloaded app artifact and copying or packaging the shared header, footer, session check, theme and logo. Previews need an absolute base path because Astro does not support a relative one. Astro 7 pulls in vulnerable versions of css-select, css-what and domutils through svgo, so package.json overrides them until svgo updates.
