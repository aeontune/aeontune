# Foundation 0.1.0

This is a prototype, not the finished workstation. The current generator compiles four sections into six MIDI tracks using deterministic rules. AI optionally proposes the title, genre, BPM, key, chord degrees and motif; the engine realizes that brief. This is not yet a full editable pattern/clip model. It has no piano roll, step sequencer, targeted edits, sample kits, project persistence or vocal synthesis. The simple Web Audio preview is a placeholder for later quality work.

## Run locally

Use Node 22 and npm 10. Run `npm install` to resolve the pinned direct dependencies and generate package-lock.json; commit the lockfile after verifying it. Then use `npm ci` for repeatable installs. Copy .env.example to .env and run `npm run dev`. Frontend port 4200, API port 4201. `npm run start:app` builds both and serves the UI at port 4201. The offline generator needs no API key. To try the AI path, set OPENAI_API_KEY, OPENAI_MODEL and a strong random AEONTUNE_ACCESS_TOKEN on the backend, then enter only the access token in the frontend. Never expose the provider key.

Run npm run format:fix, lint, format, typecheck, test and build before merge. Tests use a mock provider; no paid AI calls are made. A live provider call and target DAW import are manual acceptance checks. The draft Render Blueprint is not usable until a lockfile is committed. Pages deployment must remain opt-in and private assets must not be published. The owner is preparing separate production and test services. See DEPLOYMENT.md for the smoke test and manual suspend procedure.

Next: validate exported MIDI in Reason or REAPER, review musical quality, then replace the flat prototype with the versioned pattern/clip project model before building editors. Add persistence, locks, transactional commands and high-quality sample/preset engine in later milestones.
