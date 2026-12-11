diesel::table! {
    users (github_id) {
        github_id -> BigInt,
        login -> Text,
        avatar_url -> Nullable<Text>,
    }
}

diesel::table! {
    repositories (github_id) {
        github_id -> BigInt,
        owner_login -> Text,
        name -> Text,
    }
}

diesel::table! {
    reactions (user_github_id, repository_github_id) {
        user_github_id -> BigInt,
        repository_github_id -> BigInt,
    }
}

diesel::table! {
    oauth_transactions (state_hash) {
        state_hash -> Text,
        code_verifier -> Text,
        redirect_uri -> Text,
        expires_at -> BigInt,
    }
}

diesel::table! {
    exchange_codes (code_hash) {
        code_hash -> Text,
        user_github_id -> BigInt,
        expires_at -> BigInt,
    }
}

diesel::table! {
    sessions (token_hash) {
        token_hash -> Text,
        user_github_id -> BigInt,
        expires_at -> BigInt,
    }
}
