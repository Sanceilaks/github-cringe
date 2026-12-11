use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use crate::github::PublicRepo;

const TTL: Duration = Duration::from_secs(5 * 60);

/// Small cache of repositories already confirmed as public.
///
/// Negative answers are not stored. A private repository name
/// must not remain in process memory.
#[derive(Clone, Default)]
pub(crate) struct RepoCache {
    entries: Arc<Mutex<HashMap<String, Entry>>>,
}

struct Entry {
    repo: PublicRepo,
    cached_at: Instant,
}

impl RepoCache {
    pub(crate) fn new() -> Self {
        Self::default()
    }

    pub(crate) fn get(&self, owner: &str, name: &str) -> Option<PublicRepo> {
        let mut entries = self
            .entries
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let key = cache_key(owner, name);
        let fresh = entries
            .get(&key)
            .is_some_and(|entry| Instant::now().duration_since(entry.cached_at) < TTL);
        if !fresh {
            entries.remove(&key);
            return None;
        }
        entries.get(&key).map(|entry| entry.repo.clone())
    }

    pub(crate) fn insert(&self, owner: &str, name: &str, repo: PublicRepo) {
        let mut entries = self
            .entries
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if entries.len() >= 1024 {
            let now = Instant::now();
            entries.retain(|_, entry| now.duration_since(entry.cached_at) < TTL);
        }
        entries.insert(
            cache_key(owner, name),
            Entry {
                repo,
                cached_at: Instant::now(),
            },
        );
    }
}

fn cache_key(owner: &str, name: &str) -> String {
    format!("{}/{}", owner.to_lowercase(), name.to_lowercase())
}
