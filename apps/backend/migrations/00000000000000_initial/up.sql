CREATE TABLE users (
    github_id BIGINT PRIMARY KEY NOT NULL,
    login TEXT NOT NULL,
    avatar_url TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE repositories (
    github_id BIGINT PRIMARY KEY NOT NULL,
    owner_login TEXT NOT NULL,
    name TEXT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE reactions (
    user_github_id BIGINT NOT NULL REFERENCES users(github_id) ON DELETE CASCADE,
    repository_github_id BIGINT NOT NULL REFERENCES repositories(github_id) ON DELETE CASCADE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_github_id, repository_github_id)
);

CREATE INDEX reactions_repository_idx ON reactions(repository_github_id);
