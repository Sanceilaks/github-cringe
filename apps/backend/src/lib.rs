use std::{env, net::SocketAddr, path::Path};

use axum::{
    Json, Router,
    extract::State,
    http::{HeaderValue, Method, StatusCode, header},
    routing::{delete, get, put},
};
use serde::Serialize;
use tower_http::cors::{AllowOrigin, CorsLayer};

use crate::{config::Config, database::Database, error::database, state::AppState};

mod auth;
mod cache;
mod config;
mod database;
mod error;
mod github;
mod ids;
mod limit;
mod reactions;
mod schema;
mod secret;
mod state;
mod store;

#[cfg(test)]
mod tests;

pub async fn run() -> anyhow::Result<()> {
    load_env();
    init_tracing();

    let config = Config::from_env()?;
    let database = Database::connect().await?;
    if config.github_client_id.is_none()
        || config.github_client_secret.is_none()
        || config.public_base_url.is_none()
    {
        tracing::info!("github oauth is not configured; login and reactions stay unavailable");
    }

    let address = config.backend_addr;
    let app = router(AppState::new(database, &config), &cors_origins(&config));
    let listener = tokio::net::TcpListener::bind(address).await?;
    tracing::info!(%address, "backend is listening");
    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(shutdown_signal())
    .await?;
    Ok(())
}

pub(crate) fn router(state: AppState, origins: &[HeaderValue]) -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/auth/github", get(auth::start))
        .route("/auth/github/callback", get(auth::callback))
        .route("/auth/exchange", axum::routing::post(auth::exchange))
        .route("/session", delete(auth::logout))
        .route("/account", delete(auth::delete_account))
        .route("/repos/{owner}/{name}", get(reactions::show))
        .route(
            "/repos/{owner}/{name}/reaction",
            put(reactions::add).delete(reactions::remove),
        )
        .layer(cors_layer(origins))
        .with_state(state)
}

fn cors_origins(config: &Config) -> Vec<HeaderValue> {
    config
        .cors_allowed_origins
        .iter()
        .filter_map(|origin| match origin.parse() {
            Ok(value) => Some(value),
            Err(_) => {
                tracing::warn!("ignoring a CORS origin that is not a valid header");
                None
            }
        })
        .collect()
}

fn cors_layer(origins: &[HeaderValue]) -> CorsLayer {
    CorsLayer::new()
        .allow_methods([Method::GET, Method::POST, Method::PUT, Method::DELETE])
        .allow_headers([header::AUTHORIZATION, header::CONTENT_TYPE, header::ACCEPT])
        .allow_origin(AllowOrigin::list(origins.iter().cloned()))
}

async fn health(State(state): State<AppState>) -> Result<Json<HealthResponse>, StatusCode> {
    state.database.health().await.map_err(|error| {
        let _ = database(error);
        StatusCode::SERVICE_UNAVAILABLE
    })?;
    Ok(Json(HealthResponse { status: "ok" }))
}

#[derive(Serialize)]
struct HealthResponse {
    status: &'static str,
}

fn load_env() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join(".env");
    dotenvy::from_path(path).ok();
}

fn init_tracing() {
    let filter = tracing_subscriber::EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("github_cringe_backend=info"));
    tracing_subscriber::fmt().with_env_filter(filter).init();
}

async fn shutdown_signal() {
    if let Err(error) = tokio::signal::ctrl_c().await {
        tracing::error!(%error, "failed to install shutdown handler");
    }
}
