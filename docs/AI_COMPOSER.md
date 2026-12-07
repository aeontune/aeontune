# AI composer and API

Use an adapter interface for cloud LLMs (OpenAI first candidate) and later local models. Provider credentials remain server-side. Structured responses and tool/function schemas constrain model output; every response is untrusted until validated.

## Workflows

- Full song: prompt -> brief -> arrangement/harmony -> phrases -> compile -> preview.
- Loop first: generate a short loop, allow edits or approval, then arrange around that material.
- Edit: include selection, revision, relevant neighboring context and locks; return a typed proposal and concise change summary. Apply only after validation, optionally user approval; no partial commits.

Commands include createSong, addTrack, replacePattern, createVariation, editNotes, setChords, transpose, applyGroove, extendSection, copySection and lockTrack. IDs and tick ranges are explicit. Changing harmony must declare dependent tracks; do not silently modify melody or locked tracks. Reject stale revisions and unknown references. Multiple proposals can be auditioned without modifying the current project.

## Proposed API v1

- GET /health: lightweight health status, no paid provider call.
- GET /api/v1/capabilities: protocol version and supported features.
- POST /api/v1/compose: brief and optional context -> composition proposal.
- POST /api/v1/edit: revision, selection, context, prompt -> command proposal.
- Later: job endpoints for long-running generation, cancellation and vocals.

Use schema-checked JSON requests/responses, bounded payload and event counts, predictable error codes, request IDs, timeout/cancellation and explicit retry policy. Rate-limit and authorize every AI route before invoking a paid provider. CORS is not authentication. Never accept arbitrary model-generated code or URLs for execution. Do not log prompts or musical content by default.

Live provider calls are blocked until the Google login, server-side beta authorization and security gate in SECURITY.md are implemented and approved. Capabilities must be session-specific when login is implemented. Use mock providers for development before the gate. Open issues: choose model/provider after the security gate; measure tokens, latency and failure rates; implement durable usage limits.
