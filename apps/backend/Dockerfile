FROM rust:1-bookworm AS builder

WORKDIR /workspace

COPY Cargo.toml Cargo.lock rust-toolchain.toml ./
COPY apps/backend/Cargo.toml apps/backend/Cargo.toml
COPY apps/backend/src apps/backend/src
COPY apps/backend/migrations apps/backend/migrations

RUN cargo build --locked --release -p github-cringe-backend

FROM debian:bookworm-slim AS runtime

WORKDIR /app

RUN apt-get update \
    && apt-get install --no-install-recommends --yes ca-certificates libssl3 \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /data \
    && chown 65532:65532 /data

COPY --from=builder --chown=65532:65532 \
  /workspace/target/release/github-cringe-backend \
  /usr/local/bin/github-cringe-backend

ENV BACKEND_ADDR=0.0.0.0:3000
ENV DATABASE_URL=/data/github-cringe.db
ENV DATABASE_POOL_SIZE=5
ENV RUST_LOG=github_cringe_backend=info

USER 65532:65532

EXPOSE 3000

ENTRYPOINT ["github-cringe-backend"]

