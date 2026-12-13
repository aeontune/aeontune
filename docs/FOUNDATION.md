# Foundation 0.1.0

This is a prototype, not the finished workstation. The current generator compiles four sections into six MIDI tracks using deterministic rules. The planned AI adapter proposes the title, genre, BPM, key, chord degrees and motif; the engine realizes that brief. Live AI is disabled pending the security release gate. The offline composer produces a versioned pattern and clip project. The shared model supports revision-checked note edits and locks. The studio includes a basic arrangement editor, piano roll, drum step sequencer and chord editor. Browser playback includes the compact TR-808 and TR-909 kits, three melodic presets and a basic mixer. See [Audio engine](AUDIO_ENGINE.md) for listening checks.

## Save and exchange projects

Sign in, open Home and generate an arrangement or import an AeonTune JSON file. Use **Save project** to keep a snapshot in this browser, then select it under **Saved projects** and choose **Open project**. Browser storage is scoped to the signed-in account and website origin. The local development studio uses a separate offline library. Clearing browser data removes saved projects. Export JSON to create a backup or transfer a project. Imports preserve project IDs, revisions and locks and leave the open project intact on failure. Importing opens a draft and saves nothing until explicitly requested. The file limit is 64 MB. A conflicting saved snapshot can be replaced after confirmation.

## Run locally

Use Node 22 and npm 10. Use `npm ci` with the committed lockfile for repeatable installs. Copy .env.example to .env and run `npm run dev`. Frontend port 4200, API port 4201. `npm run start:app` builds both and serves the UI at port 4201. The offline generator needs no API key. Do not configure live provider credentials yet. The shared access-token prototype is retired; use local offline composition and mocked tests. See SECURITY.md.

Run npm run format:fix, lint, format, typecheck, test and build before merge. Tests use a mock provider; no paid AI calls are made. A live provider call is prohibited before the security gate. Target DAW import remains a manual acceptance check. The draft Render Blueprint is not usable until a lockfile is committed. Pages deployment must remain opt-in and private assets must not be published. The owner is preparing separate production and test services. See DEPLOYMENT.md for the smoke test and manual suspend procedure.

Validate exported MIDI in the target DAWs and review musical quality. Continue improving the [editors](USER_INTERFACE.md#manual-editing) and build a sample-based playback engine on the [project model](PROJECT_MODEL.md).
