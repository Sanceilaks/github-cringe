#[tokio::main]
async fn main() -> anyhow::Result<()> {
    github_cringe_backend::run().await
}
