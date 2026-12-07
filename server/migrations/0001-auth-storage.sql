BEGIN;

CREATE TABLE auth_users (
    google_subject text PRIMARY KEY,
    email text NOT NULL CHECK (btrim(email) <> ''),
    CHECK (btrim(google_subject) <> '')
);

CREATE TABLE auth_login_transactions (
    id_digest text PRIMARY KEY CHECK (id_digest ~ '^[0-9a-f]{64}$'),
    state text NOT NULL,
    nonce text NOT NULL,
    verifier text NOT NULL,
    expires_at timestamptz NOT NULL
);

CREATE TABLE auth_sessions (
    id_digest text PRIMARY KEY CHECK (id_digest ~ '^[0-9a-f]{64}$'),
    google_subject text NOT NULL REFERENCES auth_users (google_subject) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);

CREATE INDEX auth_login_transactions_expiry_idx ON auth_login_transactions (expires_at);
CREATE INDEX auth_sessions_expiry_idx ON auth_sessions (expires_at);
CREATE INDEX auth_sessions_subject_idx ON auth_sessions (google_subject);

COMMIT;
