CREATE TABLE oauth_transactions (
    state_hash TEXT PRIMARY KEY NOT NULL,
    code_verifier TEXT NOT NULL,
    redirect_uri TEXT NOT NULL,
    expires_at BIGINT NOT NULL
);

CREATE TABLE exchange_codes (
    code_hash TEXT PRIMARY KEY NOT NULL,
    user_github_id BIGINT NOT NULL REFERENCES users(github_id) ON DELETE CASCADE,
    expires_at BIGINT NOT NULL
);

CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY NOT NULL,
    user_github_id BIGINT NOT NULL REFERENCES users(github_id) ON DELETE CASCADE,
    expires_at BIGINT NOT NULL
);

CREATE INDEX exchange_codes_user_idx ON exchange_codes(user_github_id);
CREATE INDEX sessions_user_idx ON sessions(user_github_id);
