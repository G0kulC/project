"""Dashboard authentication: signup, login (+ TOTP), refresh rotation, 2FA setup.

Refresh tokens are JWTs whose `jti` must also exist in Redis
(`t:{tenant}:refresh:{jti}`); refreshing deletes it and issues a new one, and
logout or member removal deletes them, so revocation is immediate.
"""

import asyncio
import re
import secrets
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime

from redis.asyncio import Redis
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError

from app.core.config import Settings
from app.core.crypto import FieldCipher, get_cipher
from app.core.errors import AppError, ErrorCode
from app.core.security import (
    MFA_TOKEN_TTL_S,
    TokenType,
    create_token,
    decode_token,
    hash_password,
    verify_password,
)
from app.core.totp import STEP_S, generate_secret, match_counter, provisioning_uri
from app.db.engine import Database
from app.models import Tenant, TenantStatus, User, UserRole
from app.schemas.auth import LoginRequest, SignupRequest
from app.utils.ids import uuid7

TOTP_CONTEXT = "users.totp_secret"
_SLUG_ATTEMPTS = 5


@dataclass(frozen=True)
class IssuedSession:
    access_token: str
    refresh_token: str
    user: User
    tenant: Tenant


@dataclass(frozen=True)
class MfaChallenge:
    mfa_token: str


def slugify(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:48].strip("-")
    return slug or "workspace"


def _refresh_key(tenant_id: uuid.UUID | str, jti: str) -> str:
    return f"t:{tenant_id}:refresh:{jti}"


def _user_refresh_set(tenant_id: uuid.UUID | str, user_id: uuid.UUID | str) -> str:
    return f"t:{tenant_id}:refresh_user:{user_id}"


async def create_workspace(
    db: Database,
    *,
    company_name: str,
    owner_name: str,
    owner_email: str,
    password: str,
    signed_in: bool = False,
) -> tuple[User, Tenant]:
    """A new tenant plus its owner. Used by signup and by the super admin."""
    password_hash = await asyncio.to_thread(hash_password, password)
    base_slug = slugify(company_name)
    for attempt in range(_SLUG_ATTEMPTS):
        slug = base_slug if attempt == 0 else f"{base_slug}-{secrets.token_hex(2)}"
        tenant_id = uuid7()
        try:
            # The new tenant's own context: RLS lets it insert exactly its own rows.
            async with db.tenant_session(tenant_id) as s:
                tenant = Tenant(id=tenant_id, name=company_name.strip(), slug=slug)
                s.add(tenant)
                await s.flush()
                user = User(
                    email=owner_email.lower(),
                    name=owner_name.strip(),
                    password_hash=password_hash,
                    role=UserRole.OWNER,
                    last_login_at=datetime.now(UTC) if signed_in else None,
                )
                s.add(user)
        except IntegrityError as exc:
            if "uq_tenants_slug" not in str(exc.orig):
                raise
            continue
        return user, tenant
    raise AppError(
        ErrorCode.INVALID_REQUEST, "could not create workspace, try another name"
    )


@dataclass
class AuthService:
    db: Database
    redis: Redis
    settings: Settings

    # --- signup / login -----------------------------------------------------

    async def signup(self, req: SignupRequest) -> IssuedSession:
        user, tenant = await create_workspace(
            self.db,
            company_name=req.company_name,
            owner_name=req.name,
            owner_email=req.email,
            password=req.password,
            signed_in=True,
        )
        return await self._issue(user, tenant)

    async def login(self, req: LoginRequest) -> IssuedSession | MfaChallenge:
        email = req.email.lower()
        # Pre-auth there is no tenant yet, so finding the account needs a
        # cross-tenant read. Read-only, by email, nothing else.
        async with self.db.system_session() as s:
            query = select(User, Tenant).join(Tenant, Tenant.id == User.tenant_id)
            query = query.where(User.email == email)
            if req.workspace:
                query = query.where(Tenant.slug == req.workspace.lower())
            candidates = (await s.execute(query)).all()

        if not candidates:
            await asyncio.to_thread(
                verify_password, None, req.password
            )  # equalise timing
        matched = [
            (user, tenant)
            for user, tenant in candidates
            if await asyncio.to_thread(
                verify_password, user.password_hash, req.password
            )
        ]
        if not matched:
            raise AppError(ErrorCode.UNAUTHORIZED, "invalid email or password")
        if len(matched) > 1:
            raise AppError(
                ErrorCode.WORKSPACE_REQUIRED,
                "this email belongs to several workspaces; enter the workspace name",
            )

        user, tenant = matched[0]
        self._ensure_active(tenant)
        if user.totp_enabled:
            token, _ = create_token(
                self.settings,
                typ=TokenType.MFA,
                user_id=user.id,
                tenant_id=tenant.id,
                ttl_s=MFA_TOKEN_TTL_S,
            )
            return MfaChallenge(mfa_token=token)
        return await self._start(user, tenant)

    async def complete_mfa(self, mfa_token: str, code: str) -> IssuedSession:
        claims = decode_token(self.settings, mfa_token, typ=TokenType.MFA)
        user, tenant = await self._load(
            uuid.UUID(claims["tid"]), uuid.UUID(claims["sub"])
        )
        await self._verify_totp(user, code)
        return await self._start(user, tenant)

    # --- tokens ---------------------------------------------------------------

    async def refresh(self, refresh_token: str) -> IssuedSession:
        claims = decode_token(self.settings, refresh_token, typ=TokenType.REFRESH)
        stored_user = await self.redis.getdel(
            _refresh_key(claims["tid"], claims["jti"])
        )
        if stored_user != claims["sub"]:
            raise AppError(ErrorCode.UNAUTHORIZED, "session expired, sign in again")
        await self.redis.srem(  # type: ignore[misc]  # redis-py async stubs
            _user_refresh_set(claims["tid"], claims["sub"]), claims["jti"]
        )
        user, tenant = await self._load(
            uuid.UUID(claims["tid"]), uuid.UUID(claims["sub"])
        )
        return await self._issue(user, tenant)

    async def logout(self, refresh_token: str | None) -> None:
        if not refresh_token:
            return
        try:
            claims = decode_token(self.settings, refresh_token, typ=TokenType.REFRESH)
        except AppError:
            return
        await self.redis.delete(_refresh_key(claims["tid"], claims["jti"]))
        await self.redis.srem(  # type: ignore[misc]  # redis-py async stubs
            _user_refresh_set(claims["tid"], claims["sub"]), claims["jti"]
        )

    async def revoke_all(self, tenant_id: uuid.UUID, user_id: uuid.UUID) -> None:
        set_key = _user_refresh_set(tenant_id, user_id)
        jtis = await self.redis.smembers(set_key)  # type: ignore[misc]
        await self.redis.delete(set_key, *(_refresh_key(tenant_id, j) for j in jtis))

    async def authenticate_access(self, access_token: str) -> tuple[User, Tenant]:
        claims = decode_token(self.settings, access_token, typ=TokenType.ACCESS)
        return await self._load(uuid.UUID(claims["tid"]), uuid.UUID(claims["sub"]))

    # --- 2FA ------------------------------------------------------------------

    async def totp_setup(self, user: User) -> tuple[str, str]:
        if user.totp_enabled:
            raise AppError(
                ErrorCode.INVALID_REQUEST, "two-factor authentication is already on"
            )
        secret = generate_secret()
        encrypted = self._cipher().encrypt(secret, context=TOTP_CONTEXT)
        async with self.db.tenant_session(user.tenant_id) as s:
            await s.execute(
                update(User).where(User.id == user.id).values(totp_secret_enc=encrypted)
            )
        uri = provisioning_uri(
            secret, account=user.email, issuer=self.settings.app_name
        )
        return secret, uri

    async def totp_enable(self, user: User, code: str) -> None:
        if user.totp_enabled:
            raise AppError(
                ErrorCode.INVALID_REQUEST, "two-factor authentication is already on"
            )
        await self._verify_totp(user, code)
        async with self.db.tenant_session(user.tenant_id) as s:
            await s.execute(
                update(User)
                .where(User.id == user.id)
                .values(totp_enabled_at=datetime.now(UTC))
            )

    async def totp_disable(self, user: User, code: str) -> None:
        if not user.totp_enabled:
            raise AppError(
                ErrorCode.INVALID_REQUEST, "two-factor authentication is not on"
            )
        await self._verify_totp(user, code)
        async with self.db.tenant_session(user.tenant_id) as s:
            await s.execute(
                update(User)
                .where(User.id == user.id)
                .values(totp_enabled_at=None, totp_secret_enc=None)
            )

    # --- internals ------------------------------------------------------------

    def _cipher(self) -> FieldCipher:
        return get_cipher(self.settings.field_encryption_key.get_secret_value())

    @staticmethod
    def _ensure_active(tenant: Tenant) -> None:
        if tenant.status != TenantStatus.ACTIVE:
            raise AppError(ErrorCode.FORBIDDEN, "this workspace is suspended")

    async def _load(
        self, tenant_id: uuid.UUID, user_id: uuid.UUID
    ) -> tuple[User, Tenant]:
        async with self.db.tenant_session(tenant_id) as s:
            user = await s.get(User, user_id)
            tenant = await s.get(Tenant, tenant_id)
        if user is None or tenant is None:
            raise AppError(ErrorCode.UNAUTHORIZED, "account no longer exists")
        self._ensure_active(tenant)
        return user, tenant

    async def _verify_totp(self, user: User, code: str) -> None:
        if user.totp_secret_enc is None:
            raise AppError(ErrorCode.INVALID_REQUEST, "start two-factor setup first")
        secret = self._cipher().decrypt(user.totp_secret_enc, context=TOTP_CONTEXT)
        counter = match_counter(secret, code)
        if counter is None:
            raise AppError(ErrorCode.UNAUTHORIZED, "invalid authentication code")
        # Each code is accepted once: replaying it within its window fails.
        used_key = f"t:{user.tenant_id}:totp_used:{user.id}:{counter}"
        if not await self.redis.set(used_key, "1", nx=True, ex=STEP_S * 3):
            raise AppError(ErrorCode.UNAUTHORIZED, "this code was already used")

    async def _start(self, user: User, tenant: Tenant) -> IssuedSession:
        now = datetime.now(UTC)
        async with self.db.tenant_session(tenant.id) as s:
            await s.execute(
                update(User).where(User.id == user.id).values(last_login_at=now)
            )
        user.last_login_at = now
        return await self._issue(user, tenant)

    async def _issue(self, user: User, tenant: Tenant) -> IssuedSession:
        access, _ = create_token(
            self.settings,
            typ=TokenType.ACCESS,
            user_id=user.id,
            tenant_id=tenant.id,
            ttl_s=self.settings.access_token_ttl_s,
        )
        ttl = self.settings.refresh_token_ttl_s
        refresh, jti = create_token(
            self.settings,
            typ=TokenType.REFRESH,
            user_id=user.id,
            tenant_id=tenant.id,
            ttl_s=ttl,
        )
        set_key = _user_refresh_set(tenant.id, user.id)
        async with self.redis.pipeline(transaction=True) as pipe:
            pipe.set(_refresh_key(tenant.id, jti), str(user.id), ex=ttl)
            pipe.sadd(set_key, jti)
            pipe.expire(set_key, ttl)
            await pipe.execute()
        return IssuedSession(
            access_token=access, refresh_token=refresh, user=user, tenant=tenant
        )
