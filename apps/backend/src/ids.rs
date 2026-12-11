/// GitHub login of a repository owner.
///
/// Same rules as a GitHub username: a short ASCII string
/// with no leading, trailing, or doubled hyphen.
#[derive(Clone, Debug)]
pub(crate) struct Owner(String);

/// Repository name safe to place in a GitHub API path.
#[derive(Clone, Debug)]
pub(crate) struct RepoName(String);

impl Owner {
    pub(crate) fn parse(value: &str) -> Option<Self> {
        if valid_owner(value) {
            Some(Self(value.to_owned()))
        } else {
            None
        }
    }
}

impl AsRef<str> for Owner {
    fn as_ref(&self) -> &str {
        &self.0
    }
}

impl RepoName {
    pub(crate) fn parse(value: &str) -> Option<Self> {
        if valid_repo_name(value) {
            Some(Self(value.to_owned()))
        } else {
            None
        }
    }
}

impl AsRef<str> for RepoName {
    fn as_ref(&self) -> &str {
        &self.0
    }
}

fn valid_owner(value: &str) -> bool {
    let bytes = value.as_bytes();
    if !(1..=39).contains(&bytes.len()) || bytes[0] == b'-' || bytes[bytes.len() - 1] == b'-' {
        return false;
    }

    let mut previous_hyphen = false;
    for byte in bytes {
        let hyphen = *byte == b'-';
        if hyphen && previous_hyphen {
            return false;
        }
        if !(byte.is_ascii_alphanumeric() || hyphen) {
            return false;
        }
        previous_hyphen = hyphen;
    }

    true
}

fn valid_repo_name(value: &str) -> bool {
    let bytes = value.as_bytes();
    if bytes.is_empty() || bytes.len() > 100 || bytes[0] == b'.' {
        return false;
    }

    bytes
        .iter()
        .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b'-'))
}

#[cfg(test)]
mod tests {
    use super::{Owner, RepoName};

    #[test]
    fn accepts_github_names() {
        assert!(Owner::parse("octocat").is_some());
        assert!(Owner::parse("a-b").is_some());
        assert!(RepoName::parse("hello-world").is_some());
        assert!(RepoName::parse("v1.0_release").is_some());
    }

    #[test]
    fn rejects_names_that_are_not_a_public_path() {
        assert!(Owner::parse("-octocat").is_none());
        assert!(Owner::parse("octo--cat").is_none());
        assert!(Owner::parse("has space").is_none());
        assert!(RepoName::parse(".hidden").is_none());
        assert!(RepoName::parse("..").is_none());
        assert!(RepoName::parse("a/b").is_none());
    }
}
