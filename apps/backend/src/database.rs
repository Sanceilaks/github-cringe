use std::{env, path::PathBuf, time::Duration};

use anyhow::{Context, Result};
use diesel::{
    Connection, ConnectionError, PgConnection, RunQueryDsl, SqliteConnection,
    connection::SimpleConnection,
    r2d2::{ManageConnection, Pool, R2D2Connection},
    sql_query,
};
use diesel_migrations::{EmbeddedMigrations, MigrationHarness, embed_migrations};

const MIGRATIONS: EmbeddedMigrations = embed_migrations!("migrations");
const DEFAULT_POOL_SIZE: u32 = 5;

#[derive(diesel::MultiConnection)]
pub enum AnyConnection {
    Postgres(PgConnection),
    Sqlite(SqliteConnection),
}

#[derive(Clone)]
pub struct Database {
    pool: Pool<ConnectionManager>,
}

impl Database {
    pub async fn connect() -> Result<Self> {
        let database_url = env::var("DATABASE_URL").unwrap_or_else(|_| default_database_url());
        let pool_size = env::var("DATABASE_POOL_SIZE")
            .ok()
            .map(|value| value.parse::<u32>())
            .transpose()
            .context("DATABASE_POOL_SIZE must be a positive integer")?
            .unwrap_or(DEFAULT_POOL_SIZE);

        Self::connect_with(database_url, pool_size).await
    }

    pub(crate) async fn connect_with(database_url: String, pool_size: u32) -> Result<Self> {
        anyhow::ensure!(
            pool_size > 0,
            "DATABASE_POOL_SIZE must be greater than zero"
        );

        tokio::task::spawn_blocking(move || Self::connect_blocking(database_url, pool_size))
            .await
            .context("database initialization task failed")?
    }

    pub async fn health(&self) -> Result<()> {
        self.interact(|connection| ping(connection).context("database ping failed"))
            .await
    }

    pub(crate) async fn interact<T, F>(&self, action: F) -> Result<T>
    where
        T: Send + 'static,
        F: FnOnce(&mut AnyConnection) -> Result<T> + Send + 'static,
    {
        let pool = self.pool.clone();

        tokio::task::spawn_blocking(move || {
            let mut connection = pool
                .get()
                .context("failed to acquire database connection")?;
            action(&mut connection)
        })
        .await
        .context("database task failed")?
    }

    fn connect_blocking(database_url: String, pool_size: u32) -> Result<Self> {
        let manager = ConnectionManager::new(database_url);
        let mut connection = manager.connect().context("failed to connect to database")?;

        run_migrations(&mut connection)?;

        let pool = Pool::builder()
            .max_size(pool_size)
            .connection_timeout(Duration::from_secs(5))
            .build(manager)
            .context("failed to create database connection pool")?;

        Ok(Self { pool })
    }
}

#[derive(Clone, Debug)]
struct ConnectionManager {
    database_url: String,
    backend: Backend,
}

impl ConnectionManager {
    fn new(database_url: String) -> Self {
        let backend = Backend::from_url(&database_url);

        Self {
            database_url,
            backend,
        }
    }
}

impl ManageConnection for ConnectionManager {
    type Connection = AnyConnection;
    type Error = ConnectionError;

    fn connect(&self) -> Result<Self::Connection, Self::Error> {
        match self.backend {
            Backend::Postgres => {
                PgConnection::establish(&self.database_url).map(AnyConnection::Postgres)
            }
            Backend::Sqlite => {
                let mut connection = SqliteConnection::establish(&self.database_url)?;
                configure_sqlite(&mut connection)?;
                Ok(AnyConnection::Sqlite(connection))
            }
        }
    }

    fn is_valid(&self, connection: &mut Self::Connection) -> Result<(), Self::Error> {
        ping(connection).map_err(|error| ConnectionError::BadConnection(error.to_string()))
    }

    fn has_broken(&self, connection: &mut Self::Connection) -> bool {
        std::thread::panicking()
            || match connection {
                AnyConnection::Postgres(connection) => connection.is_broken(),
                AnyConnection::Sqlite(connection) => connection.is_broken(),
            }
    }
}

#[derive(Clone, Copy, Debug)]
enum Backend {
    Postgres,
    Sqlite,
}

impl Backend {
    fn from_url(database_url: &str) -> Self {
        if database_url.starts_with("postgres://") || database_url.starts_with("postgresql://") {
            Self::Postgres
        } else {
            Self::Sqlite
        }
    }
}

fn configure_sqlite(connection: &mut SqliteConnection) -> Result<(), ConnectionError> {
    connection
        .batch_execute(
            "PRAGMA foreign_keys = ON;\n\
             PRAGMA journal_mode = WAL;\n\
             PRAGMA busy_timeout = 5000;",
        )
        .map_err(|error| ConnectionError::BadConnection(error.to_string()))
}

fn run_migrations(connection: &mut AnyConnection) -> Result<()> {
    let result = match connection {
        AnyConnection::Postgres(connection) => connection.run_pending_migrations(MIGRATIONS),
        AnyConnection::Sqlite(connection) => connection.run_pending_migrations(MIGRATIONS),
    };

    result.map_err(|error| anyhow::anyhow!("database migration failed: {error}"))?;

    Ok(())
}

fn ping(connection: &mut AnyConnection) -> diesel::QueryResult<()> {
    match connection {
        AnyConnection::Postgres(connection) => {
            sql_query("SELECT 1").execute(connection).map(|_| ())
        }
        AnyConnection::Sqlite(connection) => sql_query("SELECT 1").execute(connection).map(|_| ()),
    }
}

fn default_database_url() -> String {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("data")
        .join("github-cringe.db")
        .to_string_lossy()
        .into_owned()
}
