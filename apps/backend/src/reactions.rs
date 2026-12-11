use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::Serialize;

use crate::{
    auth::{optional_user, required_user},
    error::{ApiError, database},
    github::PublicRepo,
    ids::{Owner, RepoName},
    limit::ClientIp,
    state::AppState,
};

#[derive(Serialize)]
pub(crate) struct CountResponse {
    count: i64,
    reacted: bool,
}

pub(crate) async fn show(
    State(state): State<AppState>,
    ClientIp(ip): ClientIp,
    headers: HeaderMap,
    Path((owner, name)): Path<(String, String)>,
) -> Result<Json<CountResponse>, ApiError> {
    ensure_rate(&state, ip)?;
    let user = optional_user(&state, &headers).await?;
    let repo = resolve(&state, &owner, &name).await?;
    let (count, reacted) = state
        .database
        .reaction_count(repo.id, user.map(|user| user.github_id))
        .await
        .map_err(database)?;
    Ok(Json(CountResponse { count, reacted }))
}

pub(crate) async fn add(
    State(state): State<AppState>,
    ClientIp(ip): ClientIp,
    headers: HeaderMap,
    Path((owner, name)): Path<(String, String)>,
) -> Result<StatusCode, ApiError> {
    ensure_rate(&state, ip)?;
    let user = required_user(&state, &headers).await?;
    let repo = resolve(&state, &owner, &name).await?;
    state
        .database
        .add_reaction(user.github_id, repo)
        .await
        .map_err(database)?;
    Ok(StatusCode::NO_CONTENT)
}

pub(crate) async fn remove(
    State(state): State<AppState>,
    ClientIp(ip): ClientIp,
    headers: HeaderMap,
    Path((owner, name)): Path<(String, String)>,
) -> Result<StatusCode, ApiError> {
    ensure_rate(&state, ip)?;
    let user = required_user(&state, &headers).await?;
    let repo = resolve(&state, &owner, &name).await?;
    state
        .database
        .remove_reaction(user.github_id, repo.id)
        .await
        .map_err(database)?;
    Ok(StatusCode::NO_CONTENT)
}

/// Checks the name locally, then asks GitHub.
///
/// Only a response that marks the repository public is written to the database and the cache.
async fn resolve(state: &AppState, owner: &str, name: &str) -> Result<PublicRepo, ApiError> {
    let owner = Owner::parse(owner).ok_or(ApiError::BadRequest)?;
    let name = RepoName::parse(name).ok_or(ApiError::BadRequest)?;
    if let Some(repo) = state.cache.get(owner.as_ref(), name.as_ref()) {
        return Ok(repo);
    }

    let github = state.github.as_ref().ok_or(ApiError::Unavailable)?;
    let repo = match github.public_repo(owner.as_ref(), name.as_ref()).await {
        Ok(Some(repo)) => repo,
        Ok(None) => return Err(ApiError::NotFound),
        Err(_) => return Err(ApiError::Unavailable),
    };
    state
        .cache
        .insert(owner.as_ref(), name.as_ref(), repo.clone());
    Ok(repo)
}

fn ensure_rate(state: &AppState, ip: std::net::IpAddr) -> Result<(), ApiError> {
    if state.limiter.allow(ip) {
        Ok(())
    } else {
        Err(ApiError::RateLimited)
    }
}
