# ADR 0001: Server-managed Google OIDC sessions

Status: proposed implementation architecture; live activation blocked.

Use Google authorization code flow with PKCE S256, state and nonce. The concrete
identity adapter will use a maintained OIDC library (candidate: openid-client);
verify ID-token signature, issuer, audience, expiration, nonce and state with the
library before returning a verified subject and email. Do not implement JWT
signature validation manually. Retain neither Google access nor refresh tokens.

The server route owns a one-time transaction with a 10-minute lifetime, bound to
a host-only Secure HttpOnly SameSite=Lax cookie. Session IDs are random 256-bit
opaque values; store only their SHA-256 digests. Session lifetime is eight hours,
with rotation on sign-in and explicit revocation on logout. The callback redirects
only to the configured frontend origin; logout requires the exact frontend
Origin. A durable store must consume login transactions atomically, enforce
expiry, and support revocation and cleanup. Rate-limit authentication endpoints
before live deployment. Only tests implement an in-memory store; server/index.ts
does not instantiate an adapter or store.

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
