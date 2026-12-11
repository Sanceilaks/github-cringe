use std::time::Duration;

use reqwest::Url;
use serde::{Deserialize, Serialize};

use crate::config::Config;

/// Public repository already confirmed by a GitHub response.
#[derive(Clone, Debug)]
pub(crate) struct PublicRepo {
    pub id: i64,
    pub owner: String,
    pub name: String,
}

#[derive(Clone, Debug)]
pub(crate) struct GithubUser {
    pub id: i64,
    pub login: String,
    pub avatar_url: Option<String>,
}

pub(crate) struct GithubClient {
    http: reqwest::Client,
    api_base: Url,
    oauth_base: Url,
    client_id: String,
    client_secret: String,
    callback_url: String,
}

pub(crate) enum GithubError {
    Unavailable,
}

fn parse_base(value: &str) -> Option<Url> {
    let trimmed = value.trim_end_matches('/');
    Url::parse(&format!("{trimmed}/")).ok()
}

impl GithubClient {
    /// Built only when the OAuth keys and the public base URL are set.
    ///
    /// Without them the process still serves `/health`.
    pub(crate) fn from_config(config: &Config) -> Option<Self> {
        let client_id = config.github_client_id.clone()?;
        let client_secret = config.github_client_secret.clone()?;
        let public_base = config.public_base_url.clone()?;
        let api_base = parse_base(&config.github_api_base)?;
        let oauth_base = parse_base(&config.github_oauth_base)?;
        let callback_url = format!("{}/auth/github/callback", public_base.trim_end_matches('/'));
        let http = reqwest::Client::builder()
            .user_agent("github-cringe")
            .timeout(Duration::from_secs(10))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .ok()?;

        Some(Self {
            http,
            api_base,
            oauth_base,
            client_id,
            client_secret,
            callback_url,
        })
    }

    pub(crate) fn authorize_url(
        &self,
        state: &str,
        challenge: &str,
    ) -> Result<String, GithubError> {
        let mut url = self
            .oauth_base
            .join("login/oauth/authorize")
            .map_err(|_| GithubError::Unavailable)?;
        url.query_pairs_mut()
            .append_pair("client_id", &self.client_id)
            .append_pair("redirect_uri", &self.callback_url)
            .append_pair("state", state)
            .append_pair("code_challenge", challenge)
            .append_pair("code_challenge_method", "S256");
        Ok(url.into())
    }

    /// Exchanges a GitHub code for the user token and returns only that token.
    ///
    /// The token is not stored and is not logged. The caller must drop it
    /// after reading the profile.
    pub(crate) async fn exchange_user_token(
        &self,
        code: &str,
        verifier: &str,
    ) -> Result<String, GithubError> {
        let response = self
            .http
            .post(
                self.oauth_base
                    .join("login/oauth/access_token")
                    .map_err(|_| GithubError::Unavailable)?,
            )
            .header(reqwest::header::ACCEPT, "application/json")
            .json(&TokenRequest {
                client_id: &self.client_id,
                client_secret: &self.client_secret,
                code,
                redirect_uri: &self.callback_url,
                code_verifier: verifier,
            })
            .send()
            .await
            .map_err(|_| GithubError::Unavailable)?;

        if !response.status().is_success() {
            tracing::warn!(
                status = response.status().as_u16(),
                "github token exchange failed"
            );
            return Err(GithubError::Unavailable);
        }

        let body: TokenResponse = response
            .json()
            .await
            .map_err(|_| GithubError::Unavailable)?;
        body.access_token
            .filter(|token| !token.is_empty())
            .ok_or(GithubError::Unavailable)
    }

    pub(crate) async fn current_user(&self, token: &str) -> Result<GithubUser, GithubError> {
        let response = self
            .http
            .get(
                self.api_base
                    .join("user")
                    .map_err(|_| GithubError::Unavailable)?,
            )
            .bearer_auth(token)
            .header(reqwest::header::ACCEPT, "application/vnd.github+json")
            .header("X-GitHub-Api-Version", "2022-11-28")
            .send()
            .await
            .map_err(|_| GithubError::Unavailable)?;

        if !response.status().is_success() {
            tracing::warn!(
                status = response.status().as_u16(),
                "github user lookup failed"
            );
            return Err(GithubError::Unavailable);
        }

        let body: UserResponse = response
            .json()
            .await
            .map_err(|_| GithubError::Unavailable)?;
        if body.id <= 0 || body.login.is_empty() {
            return Err(GithubError::Unavailable);
        }

        Ok(GithubUser {
            id: body.id,
            login: body.login,
            avatar_url: body.avatar_url.filter(|url| !url.is_empty()),
        })
    }

    /// `Ok(None)` means the repository is not public. Its name is not stored.
    pub(crate) async fn public_repo(
        &self,
        owner: &str,
        name: &str,
    ) -> Result<Option<PublicRepo>, GithubError> {
        let mut url = self.api_base.clone();
        {
            let mut segments = url
                .path_segments_mut()
                .map_err(|_| GithubError::Unavailable)?;
            segments.push("repos").push(owner).push(name);
        }

        let response = self
            .http
            .get(url)
            .header(reqwest::header::ACCEPT, "application/vnd.github+json")
            .header("X-GitHub-Api-Version", "2022-11-28")
            .send()
            .await
            .map_err(|_| GithubError::Unavailable)?;

        let status = response.status();
        if status == reqwest::StatusCode::NOT_FOUND
            || status == reqwest::StatusCode::UNAUTHORIZED
            || status == reqwest::StatusCode::FORBIDDEN
        {
            return Ok(None);
        }
        if !status.is_success() {
            tracing::warn!(status = status.as_u16(), "github repository lookup failed");
            return Err(GithubError::Unavailable);
        }

        let body: RepoResponse = response
            .json()
            .await
            .map_err(|_| GithubError::Unavailable)?;
        let public = !body.private
            && body
                .visibility
                .as_deref()
                .is_none_or(|visibility| visibility == "public");
        if !public || body.id <= 0 || body.name.is_empty() || body.owner.login.is_empty() {
            return Ok(None);
        }

        Ok(Some(PublicRepo {
            id: body.id,
            owner: body.owner.login,
            name: body.name,
        }))
    }
}

#[derive(Serialize)]
struct TokenRequest<'a> {
    client_id: &'a str,
    client_secret: &'a str,
    code: &'a str,
    redirect_uri: &'a str,
    code_verifier: &'a str,
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: Option<String>,
}

#[derive(Deserialize)]
struct UserResponse {
    id: i64,
    login: String,
    avatar_url: Option<String>,
}

#[derive(Deserialize)]
struct RepoResponse {
    id: i64,
    name: String,
    private: bool,
    visibility: Option<String>,
    owner: RepoOwner,
}

#[derive(Deserialize)]
struct RepoOwner {
    login: String,
}
