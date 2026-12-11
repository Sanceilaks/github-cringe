# Agent instructions

Read `CONTRIBUTING.md` before changing this repository. It contains the product boundaries, architecture decisions, privacy requirements, development workflow, and verification commands.

These invariants are non-negotiable unless the user explicitly changes the product requirements:

- Operate only on public repositories on `github.com`. Never transmit or persist any private-repository identity or URL.
- Expose aggregate clown counts and the current user's reaction only; never expose a list of reacting users.
- Use immutable numeric GitHub user and repository IDs. Names and logins are mutable display metadata.
- GitHub OAuth terminates on the backend, requests no scopes, and produces a revocable application session through a single-use exchange code. Never ship a client secret or put tokens in URLs.
- Keep browser data declarations, onboarding consent, the privacy policy, and actual network behavior consistent.
- Use Bun for the JavaScript workspace, Cargo for Rust, WXT for the extension, Axum for HTTP, and Diesel for database access.
- SQLite is the default database. Database code and migrations must stay within Diesel's SQLite/PostgreSQL-compatible subset so deployment can switch to PostgreSQL through `DATABASE_URL` without application-code changes.
- Firefox is the default development browser; Chrome must remain supported and must be built before release.

The backend implements OAuth, reactions, logout, and account deletion. The extension implements onboarding consent and rejects private repositories locally before any backend request.

## Repository-local Rust skills

Rust guidance is vendored under `.agents/skills` and pinned in `skills-lock.json`.
Load only the skills relevant to the task instead of loading the entire set:

- `idiomatic-rust` for ordinary Rust implementation and refactoring.
- `ownership-not-clone` for ownership, borrowing, lifetimes, or suspicious clones.
- `async-rust` for Tokio, Axum handlers, task lifecycle, cancellation, and blocking work.
- `rust-errors` for error types, propagation, and panic boundaries.
- `rust-api-design` and `type-driven-design` for public interfaces and domain modelling.
- `rust-serde` for request, response, and persistence serialization.
- `rust-testing` for test design and implementation.
- `rust-observability` for tracing, metrics, and redaction.
- `rust-code-review` when explicitly reviewing Rust changes.

Repository rules and `CONTRIBUTING.md` take precedence over vendored skill advice.
Do not update vendored skills implicitly while doing unrelated work.

