# ADR 0001: Server-managed Google OIDC sessions

Status: implemented through 0.1.6 with live activation blocked.

Use Google authorization code flow with PKCE S256, state and nonce. The adapter
uses the maintained openid-client 6.x line, which supports the project's Node 22
runtime. Its discovery starts from Google's fixed HTTPS issuer. Enable
`enableNonRepudiationChecks` to validate the ID-token signature via JWKS even
when the token was received directly over TLS. Require RS256 and a fixed HTTPS
callback without query parameters. The library verifies issuer, audience,
expiration, nonce and state. The adapter requires a nonempty Google subject
and verified email and discards access and refresh tokens after the exchange.

The server route owns a one-time transaction with a 10-minute lifetime, bound to
a host-only Secure HttpOnly SameSite=Lax cookie. Session IDs are random 256-bit
opaque values; store only their SHA-256 digests. Session lifetime is eight hours,
with rotation on sign-in and explicit revocation on logout. The callback redirects
only to the configured frontend origin; logout requires the exact frontend
Origin. A durable store must consume login transactions atomically, enforce
expiry, and support revocation and cleanup. Rate-limit authentication endpoints
before live deployment. Only tests implement an in-memory store; server/index.ts
does not instantiate an adapter or store. The opaque session design uses no
cookie signing key or `SESSION_SECRET`.

Same-origin Pages PRs are not isolated from production. Keep Google sign-in
disabled while such previews are published. Prefer an isolated test frontend or
serve a reviewed test build from the test backend for initial OAuth validation.
Decide deployment topology before real sessions. Never accept production
credentials or sessions in test; Google login does not grant beta or admin
access. The compose endpoint remains hard-disabled.

References:
- https://developers.google.com/identity/openid-connect/openid-connect
- https://www.rfc-editor.org/rfc/rfc9700.html
- https://github.com/panva/openid-client
