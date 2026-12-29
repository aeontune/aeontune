# AI composer and API

Use an adapter interface for cloud LLMs (OpenAI first candidate) and later local models. Provider credentials remain server-side. Structured responses and tool/function schemas constrain model output; every response is untrusted until validated.

## Workflows

- Full song: prompt -> brief -> arrangement/harmony -> phrases -> compile -> preview.
- Loop first: generate a short loop, allow edits or approval, then arrange around that material.
- Edit: include selection, revision, relevant neighboring context and locks; return a typed proposal and concise change summary. Apply only after validation, optionally user approval; no partial commits.

Commands include createSong, addTrack, replacePattern, createVariation, editNotes, setChords, transpose, applyGroove, extendSection, copySection and lockTrack. IDs and tick ranges are explicit. Changing harmony must declare dependent tracks; do not silently modify melody or locked tracks. Reject stale revisions and unknown references. Multiple proposals can be auditioned without modifying the current project.

## Edits of chosen bars

The first working part of [#39](https://github.com/aeontune/aeontune/issues/39) replaces the generated notes of the chosen tracks in 1–16 whole bars, and the chords if the user allows it. See [ADR 0004](adr/0004-ai-edit-proposals.md) for the reasons.

1. `createEditRequest` collects the prompt, tempo, key and chords of the chosen bars, and the notes and musical role of each chosen track. The role is judged from all notes of the track, so a silent bass is still a bass. The request leaves out the project ID, title, names and all other tracks.
2. The provider returns a summary and one answer for each track, in the order of the request: new notes, or `null` to leave the track as it is. It can add a full list of chords for the bars only if the user allows it. It cannot name a track, pattern, chord or note.
3. `parseEditProposal` runs on the server and again in the browser. One invalid value refuses the whole proposal.
4. `planEdit` leaves out proposed notes that would cover a protected note or each other, and counts them for the user.
5. The studio shows and plays the result without changing the project. Accepting commits one `replace-range` edit for all tracks and chords against the revision that the request was made from. Any other edit makes the proposal out of date.

Only the mock provider exists. It runs with `npm run dev`, or with `AI_MOCK=true` where hosted sign-in is off, and it makes no network calls. The server refuses to start with both hosted sign-in and the mock. The hosted `/api/v1/edit` answers 503 until the session check, beta access, quotas and rate limits of [#44](https://github.com/aeontune/aeontune/issues/44) are in front of it.

The panel names the tracks that keep old notes under new chords. It does not change them.

Still open in #39: full songs from a prompt, and more than one proposal side by side.

## Proposed API v1

- GET /health: lightweight health status, no paid provider call.
- GET /api/v1/capabilities: protocol version and supported features. `ai` stays `false` until live AI is approved. `mockEdit` is present only with the local mock.
- POST /api/v1/compose: brief and optional context -> composition proposal.
- POST /api/v1/edit: revision, context, prompt -> notes for the chosen tracks and, if allowed, chords. Format version 2. Implemented for the local mock. 400 invalid request, 413 too large, 502 no usable proposal, 503 disabled.
- Later: job endpoints for long-running generation, cancellation and vocals.

Use schema-checked JSON requests/responses, bounded payload and event counts, predictable error codes, request IDs, timeout/cancellation and explicit retry policy. Rate-limit and authorize every AI route before invoking a paid provider. CORS is not authentication. Never accept arbitrary model-generated code or URLs for execution. Do not log prompts or musical content by default.

Live provider calls are blocked until the Google login, server-side beta authorization and security gate in SECURITY.md are implemented and approved. Capabilities must be session-specific when login is implemented. Use mock providers for development before the gate. Open issues: choose model/provider after the security gate; measure tokens, latency and failure rates; implement durable usage limits.
