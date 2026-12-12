# Foundation 0.1.0

This is a prototype, not the finished workstation. The current generator compiles four sections into six MIDI tracks using deterministic rules. The planned AI adapter proposes the title, genre, BPM, key, chord degrees and motif; the engine realizes that brief. Live AI is disabled pending Google login and the security release gate. The offline composer produces a versioned pattern and clip project. The shared model supports revision-checked note edits and locks. Piano roll and step sequencer controls, sample kits, project persistence and vocal synthesis are future work. The simple Web Audio preview is a placeholder for later quality work.

## Run locally

Use Node 22 and npm 10. Use `npm ci` with the committed lockfile for repeatable installs. Copy .env.example to .env and run `npm run dev`. Frontend port 4200, API port 4201. `npm run start:app` builds both and serves the UI at port 4201. The offline generator needs no API key. Do not configure live provider credentials yet. The shared access-token prototype is retired; use local offline composition and mocked tests. See SECURITY.md.

Run npm run format:fix, lint, format, typecheck, test and build before merge. Tests use a mock provider; no paid AI calls are made. A live provider call is prohibited before the security gate. Target DAW import remains a manual acceptance check. The draft Render Blueprint is not usable until a lockfile is committed. Pages deployment must remain opt-in and private assets must not be published. The owner is preparing separate production and test services. See DEPLOYMENT.md for the smoke test and manual suspend procedure.

Validate exported MIDI in the target DAWs and review musical quality. Build native file controls, persistence, editors and a sample-based playback engine on the [project model](PROJECT_MODEL.md).
