use std::{
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicUsize, Ordering},
    },
    time::{SystemTime, UNIX_EPOCH},
};

use axum::{
    Json, Router,
    body::Body,
    extract::{Path, State},
    http::{HeaderMap, Request, StatusCode, header},
    response::{IntoResponse, Response},
    routing::get,
};
use http_body_util::BodyExt;
use serde::{Deserialize, Serialize};
use tower::ServiceExt;

use crate::{config::Config, database::Database, router, state::AppState};

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn sqlite_login_and_reactions() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("cringe.db");
    exercise(&path.display().to_string()).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn postgres_login_and_reactions() {
    let Ok(url) = std::env::var("TEST_DATABASE_URL") else {
        return;
    };
    assert!(
        url.starts_with("postgres://") || url.starts_with("postgresql://"),
        "TEST_DATABASE_URL must be a postgres URL"
    );
    exercise(&url).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn health_stays_up_without_github() {
    let dir = tempfile::tempdir().unwrap();
    let database = Database::connect_with(dir.path().join("cringe.db").display().to_string(), 2)
        .await
        .unwrap();
    let state = AppState::new(database, &Config::without_github());
    let response = call(&router(state, &[]), "GET", "/health", None, None).await;
    assert_eq!(response.status(), StatusCode::OK);

    let response = call(
        &router(
            AppState::new(
                Database::connect_with(dir.path().join("other.db").display().to_string(), 2)
                    .await
                    .unwrap(),
                &Config::without_github(),
            ),
            &[],
        ),
        "GET",
        "/auth/github?redirect_uri=http://127.0.0.1/callback",
        None,
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
}

impl Config {
    fn without_github() -> Self {
        Self {
            backend_addr: "127.0.0.1:9".parse().unwrap(),
            public_base_url: None,
            oauth_redirect_allowlist: vec!["http://127.0.0.1/callback".to_owned()],
            cors_allowed_origins: Vec::new(),
            github_client_id: None,
            github_client_secret: None,
            github_api_base: "https://api.github.com".to_owned(),
            github_oauth_base: "https://github.com".to_owned(),
        }
    }
}

async fn exercise(database_url: &str) {
    let ids = test_ids();
    let fixture = Arc::new(Fixture {
        user_id: ids,
        login: format!("user{ids}"),
        owner: "octocat".to_owned(),
        public_name: format!("demo{ids}"),
        public_id: ids.saturating_add(1),
        private_name: format!("secret{ids}"),
        repo_saw_authorization: AtomicBool::new(false),
        token_exchanges: AtomicUsize::new(0),
    });
    let github = spawn_github(Arc::clone(&fixture)).await;
    let database = Database::connect_with(database_url.to_owned(), 4)
        .await
        .unwrap();
    let state = AppState::new(
        database,
        &Config {
            backend_addr: "127.0.0.1:9".parse().unwrap(),
            public_base_url: Some("http://127.0.0.1:3000".to_owned()),
            oauth_redirect_allowlist: vec!["http://127.0.0.1/callback".to_owned()],
            cors_allowed_origins: Vec::new(),
            github_client_id: Some("client".to_owned()),
            github_client_secret: Some("secret".to_owned()),
            github_api_base: github.base.clone(),
            github_oauth_base: github.base.clone(),
        },
    );
    let app = router(state.clone(), &[]);

    let response = call(&app, "GET", "/health", None, None).await;
    assert_eq!(response.status(), StatusCode::OK);

    let response = call(
        &app,
        "GET",
        "/auth/github?redirect_uri=https://evil.example/callback",
        None,
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);

    let response = call(&app, "GET", "/repos/has%20space/demo", None, None).await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);

    let response = call(
        &app,
        "GET",
        "/auth/github/callback?code=nope&state=not-a-real-state",
        None,
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::UNAUTHORIZED);

    let location = redirect_location(
        &call(
            &app,
            "GET",
            "/auth/github?redirect_uri=http://127.0.0.1/callback",
            None,
            None,
        )
        .await,
    );
    let authorize = reqwest::Url::parse(&location).unwrap();
    let query: Vec<(String, String)> = authorize.query_pairs().into_owned().collect();
    assert!(
        query
            .iter()
            .any(|(key, value)| key == "code_challenge_method" && value == "S256")
    );
    assert!(query.iter().all(|(key, _)| key != "scope"));
    let oauth_state = query
        .iter()
        .find(|(key, _)| key == "state")
        .unwrap()
        .1
        .clone();

    let location = redirect_location(
        &call(
            &app,
            "GET",
            &format!("/auth/github/callback?code=abc&state={oauth_state}"),
            None,
            None,
        )
        .await,
    );
    let redirect = reqwest::Url::parse(&location).unwrap();
    assert_eq!(redirect.origin().ascii_serialization(), "http://127.0.0.1");
    assert_eq!(redirect.path(), "/callback");
    let exchange_code = redirect
        .query_pairs()
        .find(|(key, _)| key == "code")
        .unwrap()
        .1
        .into_owned();
    assert_eq!(fixture.token_exchanges.load(Ordering::SeqCst), 1);

    let response = call(
        &app,
        "POST",
        "/auth/exchange",
        None,
        Some(serde_json::json!({ "code": exchange_code }).to_string()),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(
        response.headers().get(header::CACHE_CONTROL).unwrap(),
        "no-store"
    );
    let session: SessionBody = read_json(response).await;
    assert_eq!(session.user.github_id, fixture.user_id);
    assert_eq!(session.user.login, fixture.login);
    let token = session.token;

    let response = call(
        &app,
        "POST",
        "/auth/exchange",
        None,
        Some(serde_json::json!({ "code": exchange_code }).to_string()),
    )
    .await;
    assert_eq!(response.status(), StatusCode::UNAUTHORIZED);

    let public_path = format!("/repos/{}/{}", fixture.owner, fixture.public_name);
    let response = call(&app, "GET", &public_path, Some(&token), None).await;
    assert_eq!(response.status(), StatusCode::OK);
    let count: CountBody = read_json(response).await;
    assert_eq!(count.count, 0);
    assert!(!count.reacted);
    assert!(
        !state
            .database
            .repository_stored(fixture.owner.clone(), fixture.public_name.clone())
            .await
            .unwrap()
    );

    let response = call(
        &app,
        "PUT",
        &format!("{public_path}/reaction"),
        Some(&token),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    let response = call(
        &app,
        "PUT",
        &format!("{public_path}/reaction"),
        Some(&token),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);

    let response = call(&app, "GET", &public_path, Some(&token), None).await;
    let count: CountBody = read_json(response).await;
    assert_eq!(count.count, 1);
    assert!(count.reacted);

    let response = call(&app, "GET", &public_path, None, None).await;
    let count: CountBody = read_json(response).await;
    assert_eq!(count.count, 1);
    assert!(!count.reacted);

    let response = call(
        &app,
        "GET",
        &public_path,
        Some("not-a-valid-session-token"),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::UNAUTHORIZED);

    let private_path = format!("/repos/{}/{}", fixture.owner, fixture.private_name);
    let response = call(
        &app,
        "PUT",
        &format!("{private_path}/reaction"),
        Some(&token),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::NOT_FOUND);
    assert!(
        !state
            .database
            .repository_stored(fixture.owner.clone(), fixture.private_name.clone())
            .await
            .unwrap()
    );
    assert!(
        state
            .database
            .repository_stored(fixture.owner.clone(), fixture.public_name.clone())
            .await
            .unwrap()
    );
    assert!(!fixture.repo_saw_authorization.load(Ordering::SeqCst));

    let response = call(
        &app,
        "DELETE",
        &format!("{public_path}/reaction"),
        Some(&token),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    let response = call(
        &app,
        "DELETE",
        &format!("{public_path}/reaction"),
        Some(&token),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    let response = call(&app, "GET", &public_path, None, None).await;
    let count: CountBody = read_json(response).await;
    assert_eq!(count.count, 0);

    let response = call(&app, "DELETE", "/account", Some(&token), None).await;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    let response = call(&app, "GET", &public_path, Some(&token), None).await;
    assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    assert!(!state.database.user_stored(fixture.user_id).await.unwrap());
    let response = call(&app, "GET", &public_path, None, None).await;
    let count: CountBody = read_json(response).await;
    assert_eq!(count.count, 0);
}

fn test_ids() -> i64 {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    i64::try_from(nanos % 1_000_000_000_000).unwrap_or(1).max(1)
}

struct Fixture {
    user_id: i64,
    login: String,
    owner: String,
    public_name: String,
    public_id: i64,
    private_name: String,
    repo_saw_authorization: AtomicBool,
    token_exchanges: AtomicUsize,
}

struct GithubMock {
    base: String,
    task: tokio::task::JoinHandle<()>,
}

impl Drop for GithubMock {
    fn drop(&mut self) {
        self.task.abort();
    }
}

async fn spawn_github(fixture: Arc<Fixture>) -> GithubMock {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let app = Router::new()
        .route("/login/oauth/access_token", axum::routing::post(token))
        .route("/user", get(user))
        .route("/repos/{owner}/{name}", get(repo))
        .with_state(fixture);
    let task = tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });
    GithubMock {
        base: format!("http://{address}"),
        task,
    }
}

#[derive(Deserialize)]
struct TokenRequest {
    client_id: String,
    client_secret: String,
    code: String,
    redirect_uri: String,
    code_verifier: String,
}

async fn token(
    State(fixture): State<Arc<Fixture>>,
    Json(body): Json<TokenRequest>,
) -> impl IntoResponse {
    if body.client_id != "client"
        || body.client_secret != "secret"
        || body.code.is_empty()
        || body.code_verifier.is_empty()
        || body.redirect_uri != "http://127.0.0.1:3000/auth/github/callback"
    {
        return StatusCode::BAD_REQUEST.into_response();
    }
    fixture.token_exchanges.fetch_add(1, Ordering::SeqCst);
    Json(serde_json::json!({ "access_token": "gho_test", "token_type": "bearer" })).into_response()
}

async fn user(State(fixture): State<Arc<Fixture>>, headers: HeaderMap) -> Response {
    let authorized = headers
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        == Some("Bearer gho_test");
    if !authorized {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    Json(UserBody {
        id: fixture.user_id,
        login: fixture.login.clone(),
        avatar_url: Some("https://example.test/avatar.png".to_owned()),
    })
    .into_response()
}

async fn repo(
    State(fixture): State<Arc<Fixture>>,
    Path((owner, name)): Path<(String, String)>,
    headers: HeaderMap,
) -> Response {
    if headers.contains_key(header::AUTHORIZATION) {
        fixture.repo_saw_authorization.store(true, Ordering::SeqCst);
    }
    if !owner.eq_ignore_ascii_case(&fixture.owner) {
        return StatusCode::NOT_FOUND.into_response();
    }
    if name.eq_ignore_ascii_case(&fixture.public_name) {
        return Json(RepoBody {
            id: fixture.public_id,
            name: fixture.public_name.clone(),
            private: false,
            visibility: "public".to_owned(),
            owner: OwnerBody {
                login: fixture.owner.clone(),
            },
        })
        .into_response();
    }
    if name.eq_ignore_ascii_case(&fixture.private_name) {
        return Json(RepoBody {
            id: fixture.public_id.saturating_add(1),
            name: fixture.private_name.clone(),
            private: true,
            visibility: "private".to_owned(),
            owner: OwnerBody {
                login: fixture.owner.clone(),
            },
        })
        .into_response();
    }
    StatusCode::NOT_FOUND.into_response()
}

#[derive(Serialize)]
struct UserBody {
    id: i64,
    login: String,
    avatar_url: Option<String>,
}

#[derive(Serialize)]
struct RepoBody {
    id: i64,
    name: String,
    private: bool,
    visibility: String,
    owner: OwnerBody,
}

#[derive(Serialize)]
struct OwnerBody {
    login: String,
}

#[derive(Deserialize)]
struct SessionBody {
    token: String,
    user: SessionUser,
}

#[derive(Deserialize)]
struct SessionUser {
    github_id: i64,
    login: String,
}

#[derive(Deserialize)]
struct CountBody {
    count: i64,
    reacted: bool,
}

async fn call(
    app: &Router,
    method: &str,
    uri: &str,
    token: Option<&str>,
    body: Option<String>,
) -> Response {
    let mut builder = Request::builder().method(method).uri(uri);
    if let Some(token) = token {
        builder = builder.header(header::AUTHORIZATION, format!("Bearer {token}"));
    }
    if body.is_some() {
        builder = builder.header(header::CONTENT_TYPE, "application/json");
    }
    app.clone()
        .oneshot(
            builder
                .body(body.map(Body::from).unwrap_or_else(Body::empty))
                .unwrap(),
        )
        .await
        .unwrap()
}

fn redirect_location(response: &Response) -> String {
    assert_eq!(response.status(), StatusCode::FOUND);
    response
        .headers()
        .get(header::LOCATION)
        .unwrap()
        .to_str()
        .unwrap()
        .to_owned()
}

async fn read_json<T: for<'a> Deserialize<'a>>(response: Response) -> T {
    assert!(response.status().is_success(), "{}", response.status());
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    serde_json::from_slice(&bytes).unwrap()
}
