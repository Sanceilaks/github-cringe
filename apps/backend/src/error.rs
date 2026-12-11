use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde::Serialize;

/// Error safe to return to the client.
///
/// The body never includes a repository name, a token, or a GitHub response.
/// Those can leak someone else's data.
#[derive(Debug)]
pub(crate) enum ApiError {
    BadRequest,
    Unauthorized,
    NotFound,
    RateLimited,
    Unavailable,
}

#[derive(Serialize)]
struct ErrorBody<'a> {
    error: &'a str,
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let (status, error) = match self {
            Self::BadRequest => (StatusCode::BAD_REQUEST, "bad_request"),
            Self::Unauthorized => (StatusCode::UNAUTHORIZED, "unauthorized"),
            Self::NotFound => (StatusCode::NOT_FOUND, "not_found"),
            Self::RateLimited => (StatusCode::TOO_MANY_REQUESTS, "rate_limited"),
            Self::Unavailable => (StatusCode::SERVICE_UNAVAILABLE, "unavailable"),
        };

        (status, Json(ErrorBody { error })).into_response()
    }
}

pub(crate) fn database(error: anyhow::Error) -> ApiError {
    let _ = error;
    tracing::warn!("database request failed");
    ApiError::Unavailable
}
