# AeonTune

AI-assisted composition and arrangement for electronic music. Create a song from a prompt, edit individual notes and patterns, refine the arrangement with AI, audition it in the browser, and export MIDI to a DAW.

**Status:** Production supports Google sign-in. Invited testers can sign in to the active development preview. The signed-in workspace offers deterministic composition, browser project storage, MIDI export and WAV export. Live AI is disabled. AeonTune is a working name pending trademark clearance.

## Scope

Progressive House, Melodic House & Techno, and Trance. The first release includes full-song and loop-first workflows, a piano roll, drum step sequencer, chord editor, arrangement, high-quality preview sounds, a basic mixer and multitrack MIDI export. Enter original melodies directly in the piano roll. MIDI file import is out of scope. Tracks can play external gear live through Web MIDI. Vocal synthesis and robotic speech are later research.

## Architecture

Follow the simple single-repository layout of [SCORCH](https://github.com/jussikinnula/scorch) and [Sirad Morse](https://github.com/sissiradistikilta/sirad-web-app).

- `site/`: Astro content site with Markdown pages, served from the root.
- `client/`: the studio app in React, TypeScript, Vite and Web Audio, served from `/app/`.
- `server/`: Node.js, TypeScript, Express, AI provider adapters.
- `shared/`: portable project schema, composition engine, validation and API contracts.
- `test/`: test helpers and integration fixtures.
- `docs/`: product and engineering plans.
- `assets/` (planned): approved instrument presets and sample manifests.

Initial hosting: GitHub Pages for the non-commercial development frontend and two Render services for production and on-demand test APIs. Local combined mode and Docker deployment are planned. Commercial hosting must be moved to a suitable service before launch.

## Local development

Use Node 22 and npm 10. See [Foundation setup and limitations](docs/FOUNDATION.md). Run `npm ci`, then `npm run dev`. Open the site at http://localhost:4200 and the app at http://localhost:4200/app/. The API runs on port 4201. The offline composer works without an API key.

## Beta access and security

The hosted workspace requires Google sign-in. All authenticated users may use non-AI features; AI operations are restricted to owner-approved beta testers. Live AI is disabled until the security release gate in [SECURITY.md](docs/SECURITY.md) is met.

## Documentation

- [Product plan and milestones](docs/PLAN.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Project model](docs/PROJECT_MODEL.md)
- [Music engine](docs/MUSIC_ENGINE.md)
- [AI composer and API](docs/AI_COMPOSER.md)
- [Audio engine](docs/AUDIO_ENGINE.md)
- [Listening review](docs/LISTENING.md)
- [User interface](docs/USER_INTERFACE.md)
- [MIDI export](docs/MIDI_EXPORT.md)
- [WAV export](docs/WAV_EXPORT.md)
- [Vocal research](docs/VOCAL_ENGINE.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Security and beta access](docs/SECURITY.md)
- [Testing strategy](docs/TESTING.md)
- [Licensing and commercial readiness](docs/LICENSING.md)
- [Agent instructions](AGENTS.md)

## License

AeonTune's first-party source code is licensed under the [GNU Affero General Public License, version 3 only (AGPL-3.0-only)](LICENSE). Commercial use is permitted under the AGPL subject to its conditions. A separate commercial license may be negotiated with the rights holder for use outside those conditions; no alternative license is granted without a separate written agreement.

The software license does not impose royalties or copyleft on users' ordinary musical output merely because AeonTune generated it. Third-party assets, models and contributions may have separate rights and terms. See [licensing policy](docs/LICENSING.md) and [contribution policy](CONTRIBUTING.md).
