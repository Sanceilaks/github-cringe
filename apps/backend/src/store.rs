use anyhow::{Context, Result};
use diesel::{
    Connection, ExpressionMethods, OptionalExtension, QueryDsl, RunQueryDsl,
    dsl::exists,
    sql_query,
    sql_types::{BigInt, Nullable, Text},
};

#[cfg(test)]
use crate::schema::repositories;
use crate::{
    database::{AnyConnection, Database},
    github::{GithubUser, PublicRepo},
    schema::{exchange_codes, oauth_transactions, reactions, sessions, users},
};

// `ON CONFLICT` is not available on the shared connection type.
// SQLite and PostgreSQL use different placeholders. The statement itself is the same.
macro_rules! each_backend {
    ($connection:expr, |$backend:ident, $postgres:ident| $body:expr) => {
        match $connection {
            AnyConnection::Postgres($backend) => {
                let $postgres = true;
                $body
            }
            AnyConnection::Sqlite($backend) => {
                let $postgres = false;
                $body
            }
        }
    };
}

fn bind_markers(postgres: bool, count: usize) -> String {
    if postgres {
        (1..=count)
            .map(|index| format!("${index}"))
            .collect::<Vec<_>>()
            .join(", ")
    } else {
        vec!["?"; count].join(", ")
    }
}

#[derive(Clone, Debug)]
pub(crate) struct UserRecord {
    pub github_id: i64,
    pub login: String,
    pub avatar_url: Option<String>,
}

impl Database {
    pub(crate) async fn insert_oauth(
        &self,
        state_hash: String,
        code_verifier: String,
        redirect_uri: String,
        now: i64,
        expires_at: i64,
    ) -> Result<()> {
        self.interact(move |connection| {
            insert_oauth(
                connection,
                &state_hash,
                &code_verifier,
                &redirect_uri,
                now,
                expires_at,
            )
        })
        .await
    }

    pub(crate) async fn take_oauth(
        &self,
        state_hash: String,
        now: i64,
    ) -> Result<Option<(String, String)>> {
        self.interact(move |connection| take_oauth(connection, &state_hash, now))
            .await
    }

    pub(crate) async fn upsert_user(&self, user: GithubUser) -> Result<()> {
        self.interact(move |connection| upsert_user(connection, &user))
            .await
    }

    pub(crate) async fn insert_exchange_code(
        &self,
        code_hash: String,
        user_github_id: i64,
        now: i64,
        expires_at: i64,
    ) -> Result<()> {
        self.interact(move |connection| {
            insert_exchange_code(connection, &code_hash, user_github_id, now, expires_at)
        })
        .await
    }

    /// Burns the one-time code and creates the session in the same transaction.
    ///
    /// If the transaction rolls back, the code stays valid and login can be retried.
    pub(crate) async fn exchange_for_session(
        &self,
        code_hash: String,
        token_hash: String,
        now: i64,
        expires_at: i64,
    ) -> Result<Option<UserRecord>> {
        self.interact(move |connection| {
            exchange_for_session(connection, &code_hash, &token_hash, now, expires_at)
        })
        .await
    }

    pub(crate) async fn session_user(
        &self,
        token_hash: String,
        now: i64,
    ) -> Result<Option<UserRecord>> {
        self.interact(move |connection| session_user(connection, &token_hash, now))
            .await
    }

    pub(crate) async fn delete_session(&self, token_hash: String) -> Result<()> {
        self.interact(move |connection| delete_session(connection, &token_hash))
            .await
    }

    pub(crate) async fn delete_user(&self, github_id: i64) -> Result<()> {
        self.interact(move |connection| delete_user(connection, github_id))
            .await
    }

    pub(crate) async fn reaction_count(
        &self,
        repository_id: i64,
        user_id: Option<i64>,
    ) -> Result<(i64, bool)> {
        self.interact(move |connection| reaction_count(connection, repository_id, user_id))
            .await
    }

    pub(crate) async fn add_reaction(&self, user_id: i64, repo: PublicRepo) -> Result<()> {
        self.interact(move |connection| add_reaction(connection, user_id, &repo))
            .await
    }

    pub(crate) async fn remove_reaction(&self, user_id: i64, repository_id: i64) -> Result<()> {
        self.interact(move |connection| remove_reaction(connection, user_id, repository_id))
            .await
    }

    #[cfg(test)]
    pub(crate) async fn repository_stored(&self, owner: String, name: String) -> Result<bool> {
        self.interact(move |connection| repository_stored(connection, &owner, &name))
            .await
    }

    #[cfg(test)]
    pub(crate) async fn user_stored(&self, github_id: i64) -> Result<bool> {
        self.interact(move |connection| user_stored(connection, github_id))
            .await
    }
}

fn insert_oauth(
    connection: &mut AnyConnection,
    state_hash: &str,
    code_verifier: &str,
    redirect_uri: &str,
    now: i64,
    expires_at: i64,
) -> Result<()> {
    connection
        .transaction(|connection| -> Result<()> {
            diesel::delete(
                oauth_transactions::table.filter(oauth_transactions::expires_at.le(now)),
            )
            .execute(connection)?;
            diesel::insert_into(oauth_transactions::table)
                .values((
                    oauth_transactions::state_hash.eq(state_hash),
                    oauth_transactions::code_verifier.eq(code_verifier),
                    oauth_transactions::redirect_uri.eq(redirect_uri),
                    oauth_transactions::expires_at.eq(expires_at),
                ))
                .execute(connection)?;
            Ok(())
        })
        .context("save oauth transaction")
}

fn take_oauth(
    connection: &mut AnyConnection,
    state_hash: &str,
    now: i64,
) -> Result<Option<(String, String)>> {
    connection
        .transaction(|connection| -> Result<Option<(String, String)>> {
            diesel::delete(
                oauth_transactions::table.filter(oauth_transactions::expires_at.le(now)),
            )
            .execute(connection)?;
            let row = oauth_transactions::table
                .filter(oauth_transactions::state_hash.eq(state_hash))
                .filter(oauth_transactions::expires_at.gt(now))
                .select((
                    oauth_transactions::code_verifier,
                    oauth_transactions::redirect_uri,
                ))
                .first::<(String, String)>(connection)
                .optional()?;
            let Some(row) = row else {
                return Ok(None);
            };
            let deleted = diesel::delete(
                oauth_transactions::table.filter(oauth_transactions::state_hash.eq(state_hash)),
            )
            .execute(connection)?;
            if deleted != 1 {
                return Ok(None);
            }
            Ok(Some(row))
        })
        .context("take oauth transaction")
}

fn upsert_user(connection: &mut AnyConnection, user: &GithubUser) -> Result<()> {
    let result = each_backend!(connection, |connection, postgres| {
        let values = bind_markers(postgres, 3);
        sql_query(format!(
            "INSERT INTO users (github_id, login, avatar_url) \
             VALUES ({values}) \
             ON CONFLICT (github_id) DO UPDATE SET \
             login = excluded.login, \
             avatar_url = excluded.avatar_url, \
             updated_at = CURRENT_TIMESTAMP"
        ))
        .bind::<BigInt, _>(user.id)
        .bind::<Text, _>(&user.login)
        .bind::<Nullable<Text>, _>(&user.avatar_url)
        .execute(connection)
    });
    result.context("save user")?;
    Ok(())
}

fn insert_exchange_code(
    connection: &mut AnyConnection,
    code_hash: &str,
    user_github_id: i64,
    now: i64,
    expires_at: i64,
) -> Result<()> {
    diesel::delete(exchange_codes::table.filter(exchange_codes::expires_at.le(now)))
        .execute(connection)
        .context("delete expired exchange codes")?;
    diesel::insert_into(exchange_codes::table)
        .values((
            exchange_codes::code_hash.eq(code_hash),
            exchange_codes::user_github_id.eq(user_github_id),
            exchange_codes::expires_at.eq(expires_at),
        ))
        .execute(connection)
        .context("save exchange code")?;
    Ok(())
}

fn exchange_for_session(
    connection: &mut AnyConnection,
    code_hash: &str,
    token_hash: &str,
    now: i64,
    expires_at: i64,
) -> Result<Option<UserRecord>> {
    connection
        .transaction(|connection| -> Result<Option<UserRecord>> {
            diesel::delete(exchange_codes::table.filter(exchange_codes::expires_at.le(now)))
                .execute(connection)?;
            let user_id = exchange_codes::table
                .filter(exchange_codes::code_hash.eq(code_hash))
                .filter(exchange_codes::expires_at.gt(now))
                .select(exchange_codes::user_github_id)
                .first::<i64>(connection)
                .optional()?;
            let Some(user_id) = user_id else {
                return Ok(None);
            };
            let deleted = diesel::delete(
                exchange_codes::table.filter(exchange_codes::code_hash.eq(code_hash)),
            )
            .execute(connection)?;
            if deleted != 1 {
                return Ok(None);
            }
            diesel::insert_into(sessions::table)
                .values((
                    sessions::token_hash.eq(token_hash),
                    sessions::user_github_id.eq(user_id),
                    sessions::expires_at.eq(expires_at),
                ))
                .execute(connection)?;
            Ok(Some(load_user(connection, user_id)?))
        })
        .context("exchange code for session")
}

fn session_user(
    connection: &mut AnyConnection,
    token_hash: &str,
    now: i64,
) -> Result<Option<UserRecord>> {
    let row = sessions::table
        .filter(sessions::token_hash.eq(token_hash))
        .select((sessions::user_github_id, sessions::expires_at))
        .first::<(i64, i64)>(connection)
        .optional()
        .context("load session")?;
    let Some((user_id, expires_at)) = row else {
        return Ok(None);
    };
    if expires_at <= now {
        diesel::delete(sessions::table.filter(sessions::token_hash.eq(token_hash)))
            .execute(connection)
            .context("delete expired session")?;
        return Ok(None);
    }
    load_user(connection, user_id)
        .map(Some)
        .context("load session user")
}

fn delete_session(connection: &mut AnyConnection, token_hash: &str) -> Result<()> {
    diesel::delete(sessions::table.filter(sessions::token_hash.eq(token_hash)))
        .execute(connection)
        .context("delete session")?;
    Ok(())
}

fn delete_user(connection: &mut AnyConnection, github_id: i64) -> Result<()> {
    diesel::delete(users::table.filter(users::github_id.eq(github_id)))
        .execute(connection)
        .context("delete user")?;
    Ok(())
}

fn reaction_count(
    connection: &mut AnyConnection,
    repository_id: i64,
    user_id: Option<i64>,
) -> Result<(i64, bool)> {
    let count: i64 = reactions::table
        .filter(reactions::repository_github_id.eq(repository_id))
        .count()
        .get_result(connection)
        .context("count reactions")?;
    let reacted = user_id
        .map(|user_id| user_reacted(connection, user_id, repository_id))
        .transpose()?
        .unwrap_or(false);
    Ok((count, reacted))
}

fn user_reacted(connection: &mut AnyConnection, user_id: i64, repository_id: i64) -> Result<bool> {
    diesel::select(exists(
        reactions::table
            .filter(reactions::user_github_id.eq(user_id))
            .filter(reactions::repository_github_id.eq(repository_id)),
    ))
    .get_result(connection)
    .context("check reaction")
}

fn add_reaction(connection: &mut AnyConnection, user_id: i64, repo: &PublicRepo) -> Result<()> {
    connection
        .transaction(|connection| -> Result<()> {
            each_backend!(connection, |connection, postgres| {
                let values = bind_markers(postgres, 3);
                sql_query(format!(
                    "INSERT INTO repositories (github_id, owner_login, name) \
                     VALUES ({values}) \
                     ON CONFLICT (github_id) DO UPDATE SET \
                     owner_login = excluded.owner_login, \
                     name = excluded.name, \
                     updated_at = CURRENT_TIMESTAMP"
                ))
                .bind::<BigInt, _>(repo.id)
                .bind::<Text, _>(&repo.owner)
                .bind::<Text, _>(&repo.name)
                .execute(connection)
            })?;
            each_backend!(connection, |connection, postgres| {
                let values = bind_markers(postgres, 2);
                sql_query(format!(
                    "INSERT INTO reactions (user_github_id, repository_github_id) \
                     VALUES ({values}) \
                     ON CONFLICT (user_github_id, repository_github_id) DO NOTHING"
                ))
                .bind::<BigInt, _>(user_id)
                .bind::<BigInt, _>(repo.id)
                .execute(connection)
            })?;
            Ok(())
        })
        .context("add reaction")
}

fn remove_reaction(connection: &mut AnyConnection, user_id: i64, repository_id: i64) -> Result<()> {
    diesel::delete(
        reactions::table
            .filter(reactions::user_github_id.eq(user_id))
            .filter(reactions::repository_github_id.eq(repository_id)),
    )
    .execute(connection)
    .context("remove reaction")?;
    Ok(())
}

#[cfg(test)]
fn repository_stored(connection: &mut AnyConnection, owner: &str, name: &str) -> Result<bool> {
    diesel::select(exists(
        repositories::table
            .filter(repositories::owner_login.eq(owner))
            .filter(repositories::name.eq(name)),
    ))
    .get_result(connection)
    .context("check stored repository")
}

#[cfg(test)]
fn user_stored(connection: &mut AnyConnection, github_id: i64) -> Result<bool> {
    diesel::select(exists(users::table.filter(users::github_id.eq(github_id))))
        .get_result(connection)
        .context("check stored user")
}

fn load_user(connection: &mut AnyConnection, github_id: i64) -> Result<UserRecord> {
    let (github_id, login, avatar_url) = users::table
        .filter(users::github_id.eq(github_id))
        .select((users::github_id, users::login, users::avatar_url))
        .first::<(i64, String, Option<String>)>(connection)
        .context("load user")?;
    Ok(UserRecord {
        github_id,
        login,
        avatar_url,
    })
}
