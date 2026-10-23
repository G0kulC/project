"""Password hashing (argon2id) and dashboard JWTs."""

import secrets
import time
import uuid
from enum import StrEnum
from typing import Any

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

from app.core.config import Settings
from app.core.errors import AppError, ErrorCode

_hasher = PasswordHasher()
# Verified against when the email is unknown, so response time doesn't reveal it.
_DUMMY_HASH = _hasher.hash(secrets.token_urlsafe(16))

JWT_ALGORITHM = "HS256"
MFA_TOKEN_TTL_S = 5 * 60


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str | None, password: str) -> bool:
    try:
        return (
            _hasher.verify(password_hash or _DUMMY_HASH, password)
            and password_hash is not None
        )
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


class TokenType(StrEnum):
    ACCESS = "access"
    REFRESH = "refresh"
    MFA = "mfa"  # password verified, TOTP still required
    # Platform super admin: no tenant claim, separate refresh cookie and Redis keys.
    ADMIN_ACCESS = "admin_access"
    ADMIN_REFRESH = "admin_refresh"


_TENANT_TOKENS = frozenset({TokenType.ACCESS, TokenType.REFRESH, TokenType.MFA})


def create_token(
    settings: Settings,
    *,
    typ: TokenType,
    user_id: uuid.UUID,
    tenant_id: uuid.UUID | None,
    ttl_s: int,
) -> tuple[str, str]:
    """Returns (token, jti). Tenant tokens carry `tid`; admin tokens don't."""
    now = int(time.time())
    jti = secrets.token_urlsafe(16)
    claims = {
        "sub": str(user_id),
        "typ": typ.value,
        "iat": now,
        "exp": now + ttl_s,
        "jti": jti,
    }
    if typ in _TENANT_TOKENS:
        if tenant_id is None:
            raise ValueError(f"{typ} tokens need a tenant")
        claims["tid"] = str(tenant_id)
    token = jwt.encode(claims, settings.jwt_secret.get_secret_value(), JWT_ALGORITHM)
    return token, jti


def decode_token(settings: Settings, token: str, *, typ: TokenType) -> dict[str, Any]:
    try:
        claims: dict[str, Any] = jwt.decode(
            token,
            settings.jwt_secret.get_secret_value(),
            algorithms=[JWT_ALGORITHM],
            options={"require": ["sub", "typ", "exp", "jti"]},
        )
    except jwt.ExpiredSignatureError:
        raise AppError(ErrorCode.UNAUTHORIZED, "token expired") from None
    except jwt.InvalidTokenError:
        raise AppError(ErrorCode.UNAUTHORIZED, "invalid token") from None
    if claims["typ"] != typ.value or (typ in _TENANT_TOKENS and "tid" not in claims):
        raise AppError(ErrorCode.UNAUTHORIZED, "invalid token")
    return claims
