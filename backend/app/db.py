"""SQLAlchemy 2.0 database engine and session management (SQLite & PostgreSQL)."""

from collections.abc import Generator

from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import get_settings


class Base(DeclarativeBase):
    pass


def _make_engine(database_url: str):
    is_sqlite = database_url.startswith("sqlite")
    kwargs = {"future": True, "pool_pre_ping": not is_sqlite}
    if is_sqlite:
        kwargs["connect_args"] = {"check_same_thread": False, "timeout": 30}
    engine = create_engine(database_url, **kwargs)
    if is_sqlite:
        @event.listens_for(engine, "connect")
        def _set_sqlite_pragma(dbapi_conn, _connection_record):
            cursor = dbapi_conn.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.execute("PRAGMA journal_mode=WAL")
            cursor.execute("PRAGMA busy_timeout=5000")
            cursor.close()
    return engine


_settings = get_settings()
engine = _make_engine(_settings.normalized_database_url)
SessionLocal = sessionmaker(
    bind=engine, autoflush=False, autocommit=False, expire_on_commit=False
)


def configure_database(database_url: str) -> None:
    """Reconfigure engine & SessionLocal (used by test fixtures)."""
    global engine, SessionLocal
    engine.dispose()
    engine = _make_engine(database_url)
    SessionLocal = sessionmaker(
        bind=engine, autoflush=False, autocommit=False, expire_on_commit=False
    )


def init_db() -> None:
    # Ensure all ORM models are registered on Base.metadata.
    from app import models  # noqa: F401

    Base.metadata.create_all(bind=engine)

    # Add the column to existing databases without deleting any records.
    # NULL means verification is unknown, not that allergens are absent.
    with engine.begin() as connection:
        columns = {
            column["name"]
            for column in inspect(connection).get_columns("dishes")
        }
        if "allergen_verification" not in columns:
            connection.execute(
                text("ALTER TABLE dishes ADD COLUMN allergen_verification JSON")
            )


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
