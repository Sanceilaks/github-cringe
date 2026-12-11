use axum::{
    Json,
    body::Body,
    extract::{Query, State},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
};
use serde::{Deserialize, Serialize};

use crate::{
    error::{ApiError, database},
    github::GithubClient,
    limit::ClientIp,
    secret::{
        EXCHANGE_TTL_SECS, OAUTH_TTL_SECS, SESSION_TTL_SECS, code_challenge, random_token,
        sha256_hex, unix_now,
    },
    state::AppState,
    store::UserRecord,
};

#[derive(Deserialize)]
pub(crate) struct StartQuery {
    redirect_uri: String,
}

#[derive(Deserialize)]
pub(crate) struct CallbackQuery {
    code: Option<String>,
    state: Option<String>,
    error: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ExchangeRequest {
    code: String,
}

#[derive(Serialize)]
struct SessionResponse {
    token: String,
    user: UserResponse,
}

#[derive(Serialize)]
struct UserResponse {
    github_id: i64,
    login: String,
    avatar_url: Option<String>,
}

pub(crate) async fn start(
    State(state): State<AppState>,
    ClientIp(ip): ClientIp,
    Query(query): Query<StartQuery>,
) -> Result<Response, ApiError> {
    ensure_rate(&state, ip)?;
    let github = github(&state)?;
    if !allowed_redirect(&state.allowlist, &query.redirect_uri) {
        return Err(ApiError::BadRequest);
    }

    let oauth_state = random_token()?;
    let verifier = random_token()?;
    let now = unix_now();
    state
        .database
        .insert_oauth(
            sha256_hex(&oauth_state),
            verifier.clone(),
            query.redirect_uri,
            now,
            now.saturating_add(OAUTH_TTL_SECS),
        )
        .await
        .map_err(database)?;

    let location = github
        .authorize_url(&oauth_state, &code_challenge(&verifier))
        .map_err(|_| ApiError::Unavailable)?;
    redirect_found(&location)
}

pub(crate) async fn callback(
    State(state): State<AppState>,
    ClientIp(ip): ClientIp,
    Query(query): Query<CallbackQuery>,
) -> Result<Response, ApiError> {
    ensure_rate(&state, ip)?;
    let github = github(&state)?;
    if query.error.is_some() {
        return Err(ApiError::Unauthorized);
    }
    let code = bounded(&query.code, 512).ok_or(ApiError::BadRequest)?;
    let oauth_state = bounded(&query.state, 256).ok_or(ApiError::BadRequest)?;
    let now = unix_now();
    let Some((verifier, redirect_uri)) = state
        .database
        .take_oauth(sha256_hex(oauth_state), now)
        .await
        .map_err(database)?
    else {
        return Err(ApiError::Unauthorized);
    };
    if !allowed_redirect(&state.allowlist, &redirect_uri) {
        return Err(ApiError::BadRequest);
    }

    let user = confirmed_user(github, code, &verifier).await?;
    let user_id = user.id;
    state.database.upsert_user(user).await.map_err(database)?;

    let exchange_code = random_token()?;
    state
        .database
        .insert_exchange_code(
            sha256_hex(&exchange_code),
            user_id,
            now,
            now.saturating_add(EXCHANGE_TTL_SECS),
        )
        .await
        .map_err(database)?;

    let location = redirect_with_code(&redirect_uri, &exchange_code)?;
    redirect_found(&location)
}

pub(crate) async fn exchange(
    State(state): State<AppState>,
    ClientIp(ip): ClientIp,
    Json(body): Json<ExchangeRequest>,
) -> Result<Response, ApiError> {
    ensure_rate(&state, ip)?;
    if !(1..=200).contains(&body.code.len()) {
        return Err(ApiError::BadRequest);
    }

    let now = unix_now();
    let token = random_token()?;
    let Some(user) = state
        .database
        .exchange_for_session(
            sha256_hex(&body.code),
            sha256_hex(&token),
            now,
            now.saturating_add(SESSION_TTL_SECS),
        )
        .await
        .map_err(database)?
    else {
        return Err(ApiError::Unauthorized);
    };

    Ok(no_store(
        Json(SessionResponse {
            token,
            user: user_response(user),
        })
        .into_response(),
    ))
}

pub(crate) async fn logout(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<StatusCode, ApiError> {
    let token = required_token(&headers)?;
    let _ = required_user(&state, &headers).await?;
    state
        .database
        .delete_session(sha256_hex(token))
        .await
        .map_err(database)?;
    Ok(StatusCode::NO_CONTENT)
}

pub(crate) async fn delete_account(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<StatusCode, ApiError> {
    let user = required_user(&state, &headers).await?;
    state
        .database
        .delete_user(user.github_id)
        .await
        .map_err(database)?;
    Ok(StatusCode::NO_CONTENT)
}

pub(crate) async fn required_user(
    state: &AppState,
    headers: &HeaderMap,
) -> Result<UserRecord, ApiError> {
    optional_user(state, headers)
        .await?
        .ok_or(ApiError::Unauthorized)
}

pub(crate) async fn optional_user(
    state: &AppState,
    headers: &HeaderMap,
) -> Result<Option<UserRecord>, ApiError> {
    let Some(token) = bearer(headers)? else {
        return Ok(None);
    };
    // A bearer header is present, but no session matches it.
    // That is someone else's token, not an anonymous read.
    state
        .database
        .session_user(sha256_hex(token), unix_now())
        .await
        .map_err(database)?
        .ok_or(ApiError::Unauthorized)
        .map(Some)
}

fn required_token(headers: &HeaderMap) -> Result<&str, ApiError> {
    bearer(headers)?.ok_or(ApiError::Unauthorized)
}

fn bearer(headers: &HeaderMap) -> Result<Option<&str>, ApiError> {
    let Some(value) = headers.get(header::AUTHORIZATION) else {
        return Ok(None);
    };
    let value = value.to_str().map_err(|_| ApiError::Unauthorized)?;
    let Some(token) = value.strip_prefix("Bearer ") else {
        return Err(ApiError::Unauthorized);
    };
    if !(20..=200).contains(&token.len()) || token.contains(char::is_whitespace) {
        return Err(ApiError::Unauthorized);
    }
    Ok(Some(token))
}

fn ensure_rate(state: &AppState, ip: std::net::IpAddr) -> Result<(), ApiError> {
    if state.limiter.allow(ip) {
        Ok(())
    } else {
        Err(ApiError::RateLimited)
    }
}

fn github(state: &AppState) -> Result<&GithubClient, ApiError> {
    state.github.as_deref().ok_or(ApiError::Unavailable)
}

fn allowed_redirect(allowlist: &[String], redirect_uri: &str) -> bool {
    if redirect_uri.len() > 2000 || !allowlist.iter().any(|allowed| allowed == redirect_uri) {
        return false;
    }
    reqwest::Url::parse(redirect_uri).is_ok_and(|url| matches!(url.scheme(), "http" | "https"))
}

fn bounded(value: &Option<String>, max: usize) -> Option<&str> {
    let value = value.as_deref()?;
    if (1..=max).contains(&value.len()) {
        Some(value)
    } else {
        None
    }
}

fn redirect_with_code(redirect_uri: &str, code: &str) -> Result<String, ApiError> {
    let mut url = reqwest::Url::parse(redirect_uri).map_err(|_| ApiError::BadRequest)?;
    url.query_pairs_mut().append_pair("code", code);
    Ok(url.into())
}

async fn confirmed_user(
    github: &GithubClient,
    code: &str,
    verifier: &str,
) -> Result<crate::github::GithubUser, ApiError> {
    let token = github
        .exchange_user_token(code, verifier)
        .await
        .map_err(|_| ApiError::Unavailable)?;
    let user = github
        .current_user(&token)
        .await
        .map_err(|_| ApiError::Unavailable)?;
    drop(token);
    Ok(user)
}

fn user_response(user: UserRecord) -> UserResponse {
    UserResponse {
        github_id: user.github_id,
        login: user.login,
        avatar_url: user.avatar_url,
    }
}

fn redirect_found(location: &str) -> Result<Response, ApiError> {
    let location = HeaderValue::from_str(location).map_err(|_| ApiError::BadRequest)?;
    let mut response = Response::builder()
        .status(StatusCode::FOUND)
        .header(header::LOCATION, location)
        .body(Body::empty())
        .map_err(|_| ApiError::Unavailable)?;
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    Ok(response)
}

fn no_store(mut response: Response) -> Response {
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}
