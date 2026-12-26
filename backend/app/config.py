"""Centralized application configuration loaded from environment variables."""

from functools import lru_cache
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_DATASET_DIR = REPO_ROOT / "dataset"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(REPO_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: str = "development"
    app_name: str = "Twiggy Genie"
    app_version: str = "1.0.0"

    database_url: str = f"sqlite:///{REPO_ROOT / 'twiggy_genie.db'}"

    secret_key: str = "dev-only-insecure-secret-change-in-production"
    token_ttl_hours: int = 24
    eval_token_ttl_hours: int = 2
    confirmation_ttl_minutes: int = 15

    # Groq LLM configuration (server-side only)
    groq_api_key: str = ""
    groq_model: str = "llama-3.3-70b-versatile"
    groq_base_url: str = "https://api.groq.com/openai/v1"

    # CORS origins (comma-separated string)
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # Public URLs & MCP internal connection
    public_base_url: str = "http://localhost:8000"
    mcp_internal_url: str = ""

    # Eval endpoint controls
    eval_token_enabled: bool = True
    eval_rate_limit_per_min: int = 60

    # Order status simulator step length in seconds
    order_stage_seconds: int = 20

    # Dataset location
    dataset_dir: str = str(DEFAULT_DATASET_DIR)

    # Commerce pricing rules (documented in README & ARCHITECTURE)
    platform_fee_inr: int = 5
    base_delivery_fee_inr: int = 25
    per_km_delivery_fee_inr: int = 6
    free_delivery_threshold_inr: int = 799
    gst_rate: float = 0.05
    high_value_threshold_inr: int = 2000

    # Auto-seed toggle
    auto_seed: bool = True

    @property
    def cors_origin_list(self) -> list[str]:
        items = [o.strip() for o in self.cors_origins.split(",") if o.strip()]
        return items or ["http://localhost:5173"]

    @property
    def normalized_database_url(self) -> str:
        """Normalize postgres:// URLs from hosting providers for SQLAlchemy 2.0 + psycopg3."""
        url = self.database_url.strip()
        if url.startswith("postgres://"):
            return "postgresql+psycopg://" + url[len("postgres://") :]
        if url.startswith("postgresql://") and "+psycopg" not in url:
            return "postgresql+psycopg://" + url[len("postgresql://") :]
        return url

    @property
    def effective_mcp_url(self) -> str:
        if self.mcp_internal_url.strip():
            return self.mcp_internal_url.strip()
        return self.public_base_url.rstrip("/") + "/mcp"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
