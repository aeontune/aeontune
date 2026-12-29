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
6. The browser asks for three versions at once, each as its own request with its own version number, and can add more up to six. All start from the same revision and only one can be accepted. Versions with the same result are shown once, and one failed request does not drop the others. A live provider would be paid for each version, so quotas ([#44](https://github.com/aeontune/aeontune/issues/44)) must count versions, not clicks.

Only the mock provider exists, and it makes no network calls. It runs with `npm run dev`, or with `AI_MOCK=true` where hosted sign-in is off. The test service offers it to signed-in beta testers behind the session, permission and limit checks in [SECURITY.md](SECURITY.md). In production `/api/v1/edit` answers 503.

The panel names the tracks that keep old notes under new chords. It does not change them.

## Songs from a description

A provider writes a plan, not notes: title, genre, tempo, key, four chord degrees, an eight-step motif, a seed and 1–16 sections with a role and a length of 4, 8, 16 or 32 bars, at most 256 bars in all. `parseSongProposal` checks it on the server and in the browser, and one bad value refuses the plan. The local song generator then writes the notes. A plan can therefore not give an invalid song, and the same plan always gives the same song.

The user sees the plan before it becomes a project, and can ask for another version. The user can then change the notes with edits of chosen bars. The request holds only the prompt and the number of the version.

`/api/v1/song` follows the same rules as `/api/v1/edit`. `/api/v1/compose` stays closed until live AI is approved.

The owner listened to songs and edits from the test generator and found them OK. See the results in [LISTENING.md](LISTENING.md). The quality of a live provider needs a review of its own.

## Proposed API v1

- GET /health: lightweight health status, no paid provider call.
- GET /api/v1/capabilities: protocol version and supported features. `ai` stays `false` until live AI is approved. `mockEdit` and `mockSong` are present only where the mock is offered, and on the test service only for signed-in beta testers.
- POST /api/v1/compose: brief and optional context -> composition proposal.
- POST /api/v1/edit: revision, context, prompt -> notes for the chosen tracks and, if allowed, chords. Format version 2. Implemented for the mock. 400 invalid request, 401 not signed in, 403 no permission or wrong origin, 413 too large, 429 a limit of the user or of running requests, 502 no usable proposal, 503 disabled or out of budget. Refusals by a limit have a `reason`.
- POST /api/v1/song: prompt -> song plan. Implemented for the mock, with the same errors as edit.
- Later: job endpoints for long-running generation, cancellation and vocals.

Use schema-checked JSON requests/responses, bounded payload and event counts, predictable error codes, request IDs, timeout/cancellation and explicit retry policy. Rate-limit and authorize every AI route before invoking a paid provider. CORS is not authentication. Never accept arbitrary model-generated code or URLs for execution. Do not log prompts or musical content by default.

Live provider calls are blocked until the Google login, server-side beta authorization and security gate in SECURITY.md are implemented and approved. Capabilities must be session-specific when login is implemented. Use mock providers for development before the gate. Open issues: choose model/provider after the security gate; measure tokens, latency and failure rates; implement durable usage limits.
