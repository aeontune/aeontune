# ADR 0002 — PostgreSQL authentication storage

Status: implemented in v0.1.7 with hosted database integration and activation pending.

Use PostgreSQL 17 for durable authentication data. The database is independent of the web service filesystem and supports concurrent instances of the API. For initial hosting, the test and production databases may share one Render PostgreSQL instance. Give each backend its own runtime role and grant it access only to its own database. The environments share instance capacity, maintenance and availability.

The initial migration creates users keyed by the verified Google subject, short-lived login transactions and sessions. The session table references the durable user row. Both cookie identifiers are stored as SHA-256 digests. The login table also contains the state, nonce and PKCE verifier needed for the exchange. Restrict its access and purge expired data. Google tokens are discarded.

Consume login transactions with one database statement that deletes the row and returns it only while it is unexpired. Write the user and new session in one statement so a failed session insert rolls back the user update. Expiration uses the database clock on reads and during cleanup. The pool is supplied by the caller so connection lifecycle and TLS can be configured at activation.

Apply the initial SQL migration once per environment before introducing a runtime user. Run integration tests against an isolated, disposable database and use separate database roles for migration and runtime access. Define a periodic cleanup schedule before activation. Hosted login stays disabled pending frontend origin isolation, operational verification and owner approval.
