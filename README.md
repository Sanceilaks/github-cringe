# github-cringe

GitHub Cringe is a browser extension that adds a clown reaction to public GitHub repositories and shows the total next to GitHub's own metrics.

The project is not affiliated with GitHub, Inc. and is not an official GitHub feature or product.

Architecture, product boundaries, and the development workflow are described in [`CONTRIBUTING.md`](CONTRIBUTING.md).

The monorepo has two applications:

- `apps/extension` — a cross-browser extension built with TypeScript and WXT;
- `apps/backend` — an HTTP API built with Rust, Axum, Tokio, and Diesel. SQLite is the default. PostgreSQL is selected with `DATABASE_URL`.

## Requirements

- Bun 1.3+;
- a current stable Rust toolchain;
- `cargo-watch` to restart the backend on changes: `cargo install cargo-watch --locked`.

## Quick start

```bash
bun install
cp apps/backend/.env.example apps/backend/.env
```

In another terminal, start the Rust backend. It rebuilds and restarts on changes:

```bash
bun run dev:backend
```

In a third terminal, start the extension. Firefox opens by default:

```bash
bun run dev:extension
```

Use a separate command for Chrome:

```bash
bun run dev:extension:chrome
```

`Ctrl+C` stops each foreground process. You do not start a database separately. SQLite runs inside the backend process, and the local file is stored in `apps/backend/data`.

Before the first request, the extension shows what data is sent to the server. Until you agree, the repository name and the session are not sent. A private repository is rejected in the browser.

Sign-in goes through the server. The one-time code returns to `browser.identity.getRedirectURL()`. Add that exact URL to `OAUTH_REDIRECT_ALLOWLIST` and restart the server. The extension popup shows the URL. The session is not placed in it.

Privacy policy: [`PRIVACY.md`](PRIVACY.md).

To build both applications for production:

```bash
bun run build
```

Unpacked extensions appear in `apps/extension/.output`, in separate Chrome and Firefox directories. WXT generates a manifest for each platform, and the code uses one cross-browser API.

Archives for manual install or publishing:

```bash
bun run --cwd apps/extension zip:chrome
bun run --cwd apps/extension zip:firefox
```

The `.github/workflows/ci.yml` workflow checks the monorepo and attaches separate Chrome and Firefox archives to each GitHub Actions run. The Firefox build also includes the source archive required for AMO review.

The backend listens on `127.0.0.1:3000` by default. Check it with `GET /health`.

## Backend in Docker

The Docker build starts from the monorepo root because the backend uses the shared `Cargo.toml` and `Cargo.lock`:

```bash
docker compose up --build backend
```

Compose starts the Rust backend with SQLite in a persistent Docker volume. After startup the API is available at `http://127.0.0.1:3000/health`. The health endpoint returns `503` when the configured database is unavailable.

The image does not copy `.env` or other local files. The default is `DATABASE_URL=/data/github-cringe.db`. The file is stored in the `backend-data` volume.

The same binary supports PostgreSQL. Switch by setting a PostgreSQL URL, without changing code or rebuilding:

```bash
DATABASE_URL=postgres://user:password@database:5432/github_cringe
```

Diesel selects the backend at startup. The built-in migrations use SQL that works on both SQLite and PostgreSQL.

To build the image without Compose:

```bash
docker build -f apps/backend/Dockerfile -t github-cringe-backend .
```

## Layout

```text
apps/
├── backend/   # Rust crate
└── extension/ # Bun workspace
```
