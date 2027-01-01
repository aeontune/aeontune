# Architecture

Status: proposed baseline, not implementation.

## Layout

Use one npm root project, following SCORCH and Sirad Morse:

```text
site/               Astro content site, Markdown pages
native/             Signal models of instruments in Rust, as WebAssembly for the client
desktop/            Desktop versions: the web studio in Tauri, and a native app in Rust
client/             React views, editors, audio engine, local storage
server/             Express API, authentication, AI orchestration
shared/             pure music core, schema, commands, protocol, MIDI
test/               fixtures, integration helpers
tools/              maintenance and release scripts
assets/             approved preset and kit manifests
docs/               specifications and ADRs
.github/workflows/  CI, frontend deploy, API deploy
```

React + TypeScript + Vite builds a static frontend; Astro builds the public pages. Express/Node serves a versioned JSON API. Use shared runtime schemas (Zod is a candidate), Vitest, Testing Library, ESLint and Prettier. Pin a supported Node LTS and dependency versions with a lockfile during implementation. Canvas is a candidate for dense timeline and piano roll rendering; accessible DOM controls surround it. Tone.js is a candidate for audio scheduling and synthesis, not a hard dependency decision.

## Site and app

`npm run build:frontend` builds the content site into `dist/` and then the app into `dist/app/`. Both use `BASE_HREF` as the root of the site, `/` in production and `/pr-N/` in previews. The app links to the site with relative paths, and `dist/app/` can be built and served without the site. They share the theme, fonts, logo, session check and the header and footer in `client/`, and the version helper and the content security policy in `shared/`. Only the content site loads analytics. See [ADR 0003](adr/0003-astro-content-site.md).

To add a page, create `site/src/content/pages/<name>.md` with `title` and `description`. It is published at `/<name>/`. Add it to the navigation or footer in `client/site-chrome.tsx`. Astro renders those components to static HTML. Put pictures in `site/src/assets/` and link them with a relative path. Astro checks and copies them. The front page text is in `site/src/content/home.md`.

Each page needs a share card, the picture that a link to it shows in a chat or a feed. Add its words and studio pictures to `site/src/social-cards.json`, run `npm run social-cards` and look at `site/src/assets/social/<name>.jpeg`. The tool needs a Chromium, as `npm run render` does. The build and `test/site-search.test.ts` fail without the card. Draw the cards again when a studio picture on them changes.

`site/src/layouts/Layout.astro` writes the canonical address, the Open Graph tags and the schema.org data (`site/src/structured-data.ts`) of every page. An optional `searchTitle` in the front matter names the page in search results, link previews and the tab, and `title` stays its heading. The app has its tags in `index.html`. In a preview the card has the address of the preview, and the canonical address is always that of the public site.

Search engines are kept out with `noindex` until the owner clears the product name. To let them in, set `indexable` to true in `site/src/search.ts`: the public pages lose their `noindex`, and the build writes `sitemap.xml` and names it in `robots.txt`. Previews, the app and the error page always keep `noindex`. Only the public build has the two files, because the check of a preview artifact refuses them.

The instruments page is `site/src/content/instruments.md`, a list of categories that `site/src/pages/instruments.astro` lays out. An instrument has the ID of its sound in the studio, and its picture is `site/src/assets/instruments/<id>.webp`: its module in the rack, captured at two pixels for each CSS pixel. A new instrument, or a change in the number of programs, has to reach that page; `test/instruments-page.test.ts` fails until it does. Its samples are `site/src/assets/samples/<file>.mp3`. `npm run site:samples -- <id>` renders them from the notes in `tools/instrument-samples.ts` with the WAV export of the studio, and needs ffmpeg. Render them again when the sound of an instrument changes, because no test hears that.

## Boundaries

Browser owns the editable project, transport, playback, local persistence and MIDI export. Shared core owns deterministic transforms, command validation, tick math, harmony and compilation. Server owns AI keys, provider calls, quotas, authorization and request validation. AI returns typed proposals rather than arbitrary executable code. Project snapshots are sent only as needed and not persisted by default on the server.

Browser -> HTTPS JSON API -> provider adapter -> LLM. Returned proposals are checked on server and applied atomically by the browser against the expected revision. Start with request/response; add SSE for progress or asynchronous jobs if necessary. No WebSocket requirement yet.

Version project format independently from API protocol. Keep independently deployed clients and servers compatible within a documented version window. Music projects remain local-first. Authentication, beta grants and quota accounting require durable server-side state before live AI; storage technology is an open decision. See SECURITY.md for mandatory access policy and release gate. Future cloud storage and vocal workers are separate adapters.

Hosting choices: static GitHub Pages (development/demo only), Render Express API, optional combined local server and Docker. No SSR or Next.js requirement. See DEPLOYMENT.md.
