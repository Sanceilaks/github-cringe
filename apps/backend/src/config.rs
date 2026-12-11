use std::{env, net::SocketAddr};

use anyhow::{Context, Result};

#[derive(Clone)]
pub(crate) struct Config {
    pub backend_addr: SocketAddr,
    pub public_base_url: Option<String>,
    pub oauth_redirect_allowlist: Vec<String>,
    pub cors_allowed_origins: Vec<String>,
    pub github_client_id: Option<String>,
    pub github_client_secret: Option<String>,
    pub github_api_base: String,
    pub github_oauth_base: String,
}

impl Config {
    pub(crate) fn from_env() -> Result<Self> {
        let backend_addr = env::var("BACKEND_ADDR")
            .unwrap_or_else(|_| "127.0.0.1:3000".to_owned())
            .parse()
            .context("BACKEND_ADDR must be a socket address")?;

        Ok(Self {
            backend_addr,
            public_base_url: non_empty("PUBLIC_BASE_URL"),
            oauth_redirect_allowlist: list("OAUTH_REDIRECT_ALLOWLIST"),
            cors_allowed_origins: list("CORS_ALLOWED_ORIGINS"),
            github_client_id: non_empty("GITHUB_CLIENT_ID"),
            github_client_secret: non_empty("GITHUB_CLIENT_SECRET"),
            github_api_base: env_or("GITHUB_API_BASE", "https://api.github.com"),
            github_oauth_base: env_or("GITHUB_OAUTH_BASE", "https://github.com"),
        })
    }
}

fn non_empty(name: &str) -> Option<String> {
    env::var(name).ok().filter(|value| !value.trim().is_empty())
}

fn env_or(name: &str, default: &str) -> String {
    non_empty(name).unwrap_or_else(|| default.to_owned())
}

fn list(name: &str) -> Vec<String> {
    non_empty(name)
        .map(|value| {
            value
                .split(',')
                .map(str::trim)
                .filter(|item| !item.is_empty())
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default()
}
