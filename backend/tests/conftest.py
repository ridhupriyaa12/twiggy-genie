"""Pytest fixtures configuring an isolated temp SQLite database seeded from the official dataset."""

import os
from pathlib import Path
import sys

import pytest

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

# Ensure tests never touch production DB or leak a real Groq key
os.environ["DATABASE_URL"] = "sqlite:///:memory:"
os.environ["APP_ENV"] = "test"
os.environ["AUTO_SEED"] = "true"
os.environ["EVAL_RATE_LIMIT_PER_MIN"] = "500"

from app import config, db as db_mod, seed  # noqa: E402
from app.main import create_app  # noqa: E402


@pytest.fixture()
def test_db_path(tmp_path: Path):
    db_file = tmp_path / "test_twiggy.db"
    db_url = f"sqlite:///{db_file}"
    os.environ["DATABASE_URL"] = db_url
    config.get_settings.cache_clear()
    db_mod.configure_database(db_url)
    db_mod.init_db()
    with db_mod.SessionLocal() as s:
        seed.seed_database(s, REPO_ROOT / "dataset")
    yield db_file
    db_mod.engine.dispose()


@pytest.fixture()
def app(test_db_path: Path):
    application = create_app()
    return application


@pytest.fixture()
def db_session(test_db_path: Path):
    s = db_mod.SessionLocal()
    try:
        yield s
    finally:
        s.close()
