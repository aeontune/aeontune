# Testing strategy

Follow existing projects: Vitest unit tests alongside source, Testing Library/jsdom for components, real HTTP integration tests for server, and shared fixtures. Browser audio tests use mock AudioContext for scheduling and real-browser smoke tests for actual playback. Add CI lint, format, typecheck, test and build gates; no deployment before checks.

Core invariants: valid integer ticks, note bounds, deterministic seeds, clip flattening, timing, explicit pattern copy behavior, locks, atomic undo/redo, schema migrations and stale-revision rejection. Property tests for round-trip project serialization and random valid edits are candidates.

AI tests use mock adapters and recorded sanitized fixtures; no paid calls in CI. No real provider evaluation before the mandatory SECURITY.md release gate and owner approval. Add authentication, authorization, revocation, cross-environment session isolation, XSS/CSRF, cost quotas and zero-provider-call denial tests. Test malformed outputs, timeouts, rate limits, cancellation, authorization, payload limits and preservation of unaffected tracks.

OIDC tests mock discovery, the token endpoint and JWKS. They exercise openid-client against locally signed ID tokens and cover state, nonce, issuer, audience, expiry, signature and verified email. HTTP tests cover transaction and session expiry, concurrent callback replay, session rotation, logout, credentialed CORS and disabled compose. No Google credentials or network calls are needed for these tests.

MIDI tests use independent decoding and DAW acceptance matrix. Audio tests cover playback, pause/seek/stop, loops, polyphony, choke groups and missing assets. UI tests cover manual melody entry, selecting scoped edits, track lock and exporting without AI. Real browser testing on desktop and iOS; no claims of support until verified. WAV export has unit tests for its plans, its stepped render with a stand-in for the offline context, the trimming, the WAV and ZIP formats and the tap of the transport. The render itself needs a real browser, and [WAV export](WAV_EXPORT.md#verified-and-open) lists what was checked there.

Acceptance gate: create a song, enter a custom melody, generate around it, refine one section, preserve other sections, audition, save/reopen, export and open the result in at least one target DAW, then validate the remaining DAW matrix before v1.
