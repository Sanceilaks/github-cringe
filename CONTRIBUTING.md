# Contributing to GitHub Cringe

## Product purpose

GitHub Cringe is a browser extension that adds a clown reaction and an aggregate clown count to public repositories on `github.com`. It is not affiliated with GitHub, Inc.

Keep the product deliberately narrow. It is not a general GitHub client, reputation system, moderation platform, or social network.

The backend implements GitHub OAuth, application sessions, clown reactions, logout, and account deletion. The extension implements onboarding consent, local rejection of private repositories, the reaction control, login, logout, and account deletion.

## Product boundaries

- Support public repositories on `github.com` only. Do not operate on GitHub Enterprise or private repositories.
- Never transmit, persist, log, or otherwise process the identity or URL of a private repository. The extension must reject private repositories locally before making backend requests.
- Show only the aggregate clown count and whether the current user has reacted. Do not expose a list of reacting users.
- Do not add comments, repository-owner ratings, user leaderboards, or other harassment-oriented features.
- A user may have at most one active clown reaction per repository and must be able to remove it.
- Users must be able to log out and delete their account and reactions.
- Anti-Sybil measures such as account-age checks are not a product priority. Basic rate limits are still allowed to protect service availability.
- Use immutable numeric GitHub IDs: GitHub user ID for users and GitHub repository ID for repositories. Treat logins, owners, names, and avatars as mutable display metadata.

## Authentication decision

Use a backend-mediated GitHub OAuth App flow:

1. The extension opens an authorization endpoint on the backend.
2. The backend performs the GitHub OAuth authorization-code flow, validates `state`, and uses PKCE.
3. The GitHub callback terminates on the backend.
4. The backend uses the GitHub access token to call the authenticated-user endpoint and obtain the immutable GitHub user ID.
5. The backend does not retain the GitHub access token after identity verification.
6. The backend redirects with a short-lived, single-use code. The extension exchanges that code for an application session.

Request no GitHub OAuth scopes. Public profile information is sufficient. Never request email, `read:user`, `public_repo`, or `repo` unless product requirements explicitly change.

Never ship a GitHub OAuth client secret in the extension. Never put GitHub tokens, application session tokens, or refresh tokens in URLs. Application sessions must be revocable; store server-side session secrets in hashed form.

## Privacy and extension stores

- Network-backed functionality must remain disabled until the user has seen and accepted a clear onboarding disclosure.
- Disclose that the extension sends the current public repository identity, GitHub identity, and authentication/session information to the backend.
- Keep Firefox `data_collection_permissions`, Chrome Web Store disclosures, the privacy policy, and actual behavior consistent.
- Firefox targets version 140 or newer so its built-in data-collection consent can be used.
- Request only the browser permissions and host permissions needed for `github.com`, the production API, OAuth, and local development.
- Do not add analytics, browsing-history collection, unrelated telemetry, or third-party tracking without an explicit product decision and updated consent.
- Provide a public privacy policy before publishing either browser build.

## Repository layout

- `apps/extension`: TypeScript browser extension built with WXT for Firefox and Chrome. Firefox is the default development target.
- `apps/backend`: Rust backend built with Axum and Diesel, supporting SQLite and PostgreSQL.
- `compose.yaml`: production-like backend composition with a persistent SQLite volume by default.
- Root `package.json` and `bun.lock`: Bun workspace and cross-project commands.
- Root `Cargo.toml` and `Cargo.lock`: Rust workspace and shared Rust dependencies.
- `.github/workflows`: checks and separate Firefox/Chrome extension artifacts.

Workspace-wide configuration belongs at the repository root. Application-specific configuration belongs under its application directory. Generated directories such as `target`, `node_modules`, `.wxt`, and `.output` must not be committed.

## Agent skills

Rust agent guidance is vendored in `.agents/skills` so contributors and coding agents use the same reviewed instructions. The selected skills come from `rewrite-rs/skills`; their exact upstream commit, source paths, and license are recorded in `skills-lock.json` and `THIRD_PARTY_NOTICES.md`.

Use the narrowest applicable skill. Ordinary backend work starts with `idiomatic-rust`; add ownership, async, error, API, type-design, Serde, testing, observability, or review guidance only when the task needs it. Repository decisions in this file and `AGENTS.md` always override generic skill advice.

Skill updates are deliberate dependency updates: change the pinned commit, reinstall the same source paths, inspect all changed instructions and bundled files, then update the lock file and third-party notice if necessary. Never track the upstream default branch implicitly.

## Backend and data model

- SQLite is the default system of record. PostgreSQL is the scale-up option selected by changing `DATABASE_URL`.
- Use Diesel's `MultiConnection`-compatible query subset. A normal database switch must not require application-code changes or a rebuild.
- Keep migrations valid on both SQLite and PostgreSQL. If a future schema change genuinely needs backend-specific SQL, ship equivalent migrations for both backends and select them automatically from `DATABASE_URL`.
- Model users and repositories using immutable GitHub IDs. Cache mutable GitHub names only for display and routing.
- Model reactions as a relation or record with a uniqueness constraint on `(user, repository)`.
- Reaction writes must be authenticated and idempotent. Prefer `PUT` to add and `DELETE` to remove instead of a retry-unsafe toggle endpoint.
- Public reads return aggregate counts only. Never return the identities of reacting users.
- The health endpoint must include database connectivity and return a non-success status when the configured database is unavailable.
- Put schema changes in versioned Diesel migrations. Do not hide schema creation in ad hoc request handlers.

## Extension behavior

- Inject UI only on public repository pages.
- GitHub uses client-side navigation. Handle route changes and DOM replacement, and make UI injection idempotent so controls are neither duplicated nor lost.
- Do not trust DOM-derived user or repository IDs on the backend. Resolve and validate identity server-side before accepting writes.
- Keep browser-specific code at narrow adapter boundaries; shared product logic must work in both Firefox and Chrome.

## Development workflow

Install dependencies:

```bash
bun install
cargo install cargo-watch --locked
cp apps/backend/.env.example apps/backend/.env
```

Use two foreground processes during development; SQLite is embedded in the backend:

```bash
bun run dev:backend    # cargo-watch rebuilds and restarts Axum
bun run dev:extension  # WXT development mode, Firefox by default
```

Use `bun run dev:extension:chrome` for Chrome. `Ctrl+C` stops each foreground process. The local SQLite database is stored under `apps/backend/data` and ignored by Git.

Do not rebuild the production backend image for ordinary Rust edits. Use `docker compose up --build` only for integration and production-like verification.

## Verification

Choose checks proportional to the change. Before handing off relevant changes, run:

```bash
bun run check
cargo fmt --all -- --check
cargo test --workspace
```

For extension packaging changes, build or zip both Firefox and Chrome targets. For Docker, networking, database, or startup changes, run the Compose stack and verify `GET /health` returns `200`. Database-layer changes must be tested against both SQLite and PostgreSQL.

