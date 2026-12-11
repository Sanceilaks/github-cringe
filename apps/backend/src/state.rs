use std::sync::Arc;

use crate::{
    cache::RepoCache, config::Config, database::Database, github::GithubClient, limit::RateLimiter,
};

#[derive(Clone)]
pub(crate) struct AppState {
    pub database: Database,
    pub github: Option<Arc<GithubClient>>,
    pub allowlist: Arc<[String]>,
    pub limiter: RateLimiter,
    pub cache: RepoCache,
}

impl AppState {
    pub(crate) fn new(database: Database, config: &Config) -> Self {
        Self {
            database,
            github: GithubClient::from_config(config).map(Arc::new),
            allowlist: config.oauth_redirect_allowlist.clone().into(),
            limiter: RateLimiter::new(),
            cache: RepoCache::new(),
        }
    }
}
