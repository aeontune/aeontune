# ADR 0002 — SQLite authentication storage

Status: implemented in v0.1.7 with hosted storage and activation pending.

Use the SQLite module built into the pinned Node.js runtime for the initial authentication store. SQLite runs in the API process and can persist data in a local file without a separate database service. Use one API instance per environment and a private persistent volume for hosted use. Keep test and production files separate. PostgreSQL remains a future option if the API needs multiple instances or a separately managed database.

The initial migration creates users keyed by the verified Google subject, short-lived login transactions and sessions. The session table references the durable user row. Both cookie identifiers are stored as SHA-256 digests. The login table also contains the state, nonce and PKCE verifier needed for the exchange. Restrict access to the database directory and purge expired data. Google tokens are discarded.

Consume login transactions with a single delete that returns the removed record. The store discards expired records. A short write transaction wraps the user upsert and session insert, so a failed insert rolls back both changes. Expiry is recorded in Unix milliseconds and checked against the application clock. Tests use isolated SQLite files and multiple connections to verify storage behavior.

Before activation, apply the initial migration once per environment, set up backups and periodic expiry cleanup, and verify that the database survives API restarts. The API entry point leaves authentication unconfigured while frontend origin isolation and owner approval are pending.
