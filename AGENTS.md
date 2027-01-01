# AGENTS.md

Instructions for coding agents working on AeonTune. Read README.md and docs/PLAN.md first.

- English everywhere: source, comments, UI, documentation and commit messages.
- Keep the single npm project and client/server/shared/site split unless an ADR justifies changing it. `site/` is the Astro content site at the root and `client/` is the app at `/app/`; keep page copy in Markdown under `site/src/content/`, and update the privacy page when data handling changes. Shared musical logic must run in both browser and Node without Node-only dependencies.
- AI proposes musical edits; deterministic, validated transactions apply them. Never silently change locked tracks, notes or unrelated sections. User-entered notes are first-class data.
- Write and change `.aeon` files with the [.aeon file skill](.agents/skills/aeontune-aeon-files/SKILL.md). A new or changed instrument has to reach it: run `npm run aeon -- --instruments`, and add a new instrument to that skill and to the song conversion skill.
- Ukko has a signal model in Rust (`native/`, played as WebAssembly) and one in TypeScript, which must sound the same. Follow the [engine sync skill](.agents/skills/aeontune-engine-sync/SKILL.md) before changing either.
- The studio has a web version and two desktop versions in the making (`desktop/`). Compare them with the [version comparison skill](.agents/skills/aeontune-version-comparison/SKILL.md).
- The project model is in TypeScript (`shared/`) and in Rust (`native/crates/aeon-project`) and must give the same answers. Follow the [project sync skill](.agents/skills/aeontune-project-sync/SKILL.md) before changing either.
- The mixer and its effects are in TypeScript (`client/`) and in Rust (`native/crates/aeon-play`) and must sound the same. Follow the [player sync skill](.agents/skills/aeontune-player-sync/SKILL.md) before changing either.
- Use integer musical ticks and seeded randomness; audio timing is based on the AudioContext clock, never UI timers.
- There are two desktop versions in `desktop/`, one around the web studio and one in Rust ([ADR 0036](docs/adr/0036-two-desktop-versions.md)). A new or changed feature of the studio needs its entry in `docs/desktop/features.json` with a status for both. `npm run compare:features` prints them. Claim *same* only with evidence.
- No MIDI import in the planned scope. Preserve MIDI export interoperability.
- No provider keys, tokens, private project data or unlicensed samples in source, frontend builds or logs.
- Follow the SCORCH script conventions: lint, format, typecheck, test and build before merge once implemented. Add regression tests for changed behavior; do not skip hooks or weaken checks.
- Keep API and project schema versions explicit. Update documentation and migrations when contracts change; frontend and backend deploy independently.
- Track actionable work in GitHub issues, update PLAN.md for scope and progress, and document significant decisions in docs/adr/. Use conventional English commits and PRs after the initial bootstrap.
- Validate changes before merge. When a PR changes backend or database behavior, follow the [AeonTune Render testing skill](.agents/skills/aeontune-render-testing/SKILL.md) and test the exact reviewed PR head on the shared test backend. The protected workflow runs from main and deploys the selected PR commit.
- Maintain CHANGELOG.md and increment package.json and root package-lock.json versions for each merge. Use a single version per merged PR; preview labels append the first six characters of the head SHA. After successful main CI, the tag workflow creates an immutable vMAJOR.MINOR.PATCH tag on the exact tested commit. Never move or reuse a version tag; fix forward with a new version. The selected model is AGPL-3.0-only plus separately negotiated commercial licensing. Do not change licensing terms, add incompatible dependencies, accept external contributions without the approved contributor agreement, or publish a deployment without planning corresponding-source access. See docs/LICENSING.md.
- Mandatory release gate: follow docs/SECURITY.md. Google login is required for the hosted workspace; AI is restricted to approved beta users and enforced server-side. Do not enable live provider calls, even in test, before the security gate is met and the owner approves. No shared-token bypass.
- Never claim unrun tests passed. Do not provision paid services or publish private assets without approval.

Current phase: Foundation prototype. Read docs/FOUNDATION.md for actual implemented scope and verification gaps. Commit a verified lockfile and pass checks before deployment.
