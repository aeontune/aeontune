# ADR 0001: Single repository with static client and separate API

Status: proposed baseline, 2026-12-07.

Context: Owner wants GitHub Pages initially and Render backend, with familiar SCORCH/Sirad Morse structure. Browser is capable of editing, playback and export without SSR.

Decision: use one npm project with client/, server/ and shared/. React/Vite static build, Express API, portable shared TypeScript core. Preserve separate deployments and optional local combined server. No Next.js or workspace monorepo for now.

Consequences: simpler CI and local dev, explicit API contract and base path handling; browser must not hold secrets. Pages is development only and private repo plan eligibility must be verified. Commercial migration and vocal GPU service can be introduced independently.
