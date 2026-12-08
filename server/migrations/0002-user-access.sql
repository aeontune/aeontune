CREATE TABLE auth_user_access (
    google_subject text PRIMARY KEY REFERENCES auth_users (google_subject) ON DELETE CASCADE,
    administrator boolean NOT NULL DEFAULT false,
    ai_beta boolean NOT NULL DEFAULT false
);
