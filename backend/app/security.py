"""Password hashing (PBKDF2-SHA256) and expiring opaque bearer token management."""

from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import secrets
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import AuthToken, User

PBKDF2_ITERATIONS = 260_000


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), PBKDF2_ITERATIONS)
    return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${salt}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        algo, iter_str, salt, expected_hex = stored_hash.split("$", 3)
        if algo != "pbkdf2_sha256":
            return False
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), int(iter_str))
        return hmac.compare_digest(dk.hex(), expected_hex)
    except Exception:
        return False


def hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def issue_bearer_token(db: Session, user_id: str, ttl_hours: int | None = None) -> tuple[str, datetime]:
    settings = get_settings()
    hours = ttl_hours if ttl_hours is not None else settings.token_ttl_hours
    raw_token = f"twg_{secrets.token_urlsafe(32)}"
    expires_at = datetime.now(timezone.utc) + timedelta(hours=hours)
    row = AuthToken(
        token_hash=hash_token(raw_token),
        user_id=user_id,
        expires_at=expires_at,
        revoked=False,
    )
    db.add(row)
    db.commit()
    return raw_token, expires_at


def resolve_bearer_token(db: Session, raw_token: str | None) -> User | None:
    if not raw_token or not raw_token.strip():
        return None
    token_hash = hash_token(raw_token.strip())
    record = db.query(AuthToken).filter(AuthToken.token_hash == token_hash).first()
    if record is None or record.revoked:
        return None
    if ensure_utc(record.expires_at) <= datetime.now(timezone.utc):
        return None
    return db.query(User).filter(User.id == record.user_id).first()


def revoke_bearer_token(db: Session, raw_token: str) -> None:
    token_hash = hash_token(raw_token.strip())
    record = db.query(AuthToken).filter(AuthToken.token_hash == token_hash).first()
    if record is not None:
        record.revoked = True
        db.commit()


def generate_confirmation_id() -> str:
    return f"cfm_{secrets.token_urlsafe(24)}"


def generate_high_value_code() -> str:
    return f"HV-{secrets.token_hex(3).upper()}"


def generate_order_id() -> str:
    return f"ORD-{secrets.token_hex(4).upper()}"


def extract_bearer_from_header(authorization: str | None) -> str | None:
    if not authorization:
        return None
    parts = authorization.strip().split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer":
        return None
    token = parts[1].strip()
    return token if token else None
