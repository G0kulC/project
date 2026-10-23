"""Platform super admin: authentication and cross-tenant management.

Everything here reads or writes across tenants, so it runs through
`system_session()` (app_system, BYPASSRLS). Every change to a tenant writes an
`audit_log` row in the same transaction.
"""

import asyncio
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from redis.asyncio import Redis
from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AppError, ErrorCode
from app.core.security import (
    TokenType,
    create_token,
    decode_token,
    hash_password,
    verify_password,
)
from app.db.engine import Database
from app.db.tenant import ActorType
from app.models import (
    AuditLog,
    KycStatus,
    NumberStatus,
    PlatformAdmin,
    Tenant,
    TenantStatus,
    User,
    VirtualNumber,
)
from app.services.auth import create_workspace
from app.utils.phone import to_e164

PLANS = ("sandbox", "starter", "growth", "scale", "enterprise")


def _refresh_key(jti: str) -> str:
    return f"admin:refresh:{jti}"


@dataclass(frozen=True)
class IssuedAdminSession:
    access_token: str
    refresh_token: str
    admin: PlatformAdmin


@dataclass
class AdminAuthService:
    db: Database
    redis: Redis
    settings: Settings

    async def login(self, email: str, password: str) -> IssuedAdminSession:
        async with self.db.system_session() as s:
            admin = await s.scalar(
                select(PlatformAdmin).where(PlatformAdmin.email == email.lower())
            )
        ok = await asyncio.to_thread(
            verify_password, admin.password_hash if admin else None, password
        )
        if admin is None or not ok:
            raise AppError(ErrorCode.UNAUTHORIZED, "invalid email or password")
        now = datetime.now(UTC)
        async with self.db.system_session() as s:
            await s.execute(
                update(PlatformAdmin)
                .where(PlatformAdmin.id == admin.id)
                .values(last_login_at=now)
            )
        admin.last_login_at = now
        return await self._issue(admin)

    async def refresh(self, refresh_token: str) -> IssuedAdminSession:
        claims = decode_token(self.settings, refresh_token, typ=TokenType.ADMIN_REFRESH)
        if await self.redis.getdel(_refresh_key(claims["jti"])) != claims["sub"]:
            raise AppError(ErrorCode.UNAUTHORIZED, "session expired, sign in again")
        return await self._issue(await self._load(uuid.UUID(claims["sub"])))

    async def logout(self, refresh_token: str | None) -> None:
        if not refresh_token:
            return
        try:
            claims = decode_token(
                self.settings, refresh_token, typ=TokenType.ADMIN_REFRESH
            )
        except AppError:
            return
        await self.redis.delete(_refresh_key(claims["jti"]))

    async def authenticate_access(self, access_token: str) -> PlatformAdmin:
        claims = decode_token(self.settings, access_token, typ=TokenType.ADMIN_ACCESS)
        return await self._load(uuid.UUID(claims["sub"]))

    async def _load(self, admin_id: uuid.UUID) -> PlatformAdmin:
        async with self.db.system_session() as s:
            admin = await s.get(PlatformAdmin, admin_id)
        if admin is None:
            raise AppError(ErrorCode.UNAUTHORIZED, "account no longer exists")
        return admin

    async def _issue(self, admin: PlatformAdmin) -> IssuedAdminSession:
        access, _ = create_token(
            self.settings,
            typ=TokenType.ADMIN_ACCESS,
            user_id=admin.id,
            tenant_id=None,
            ttl_s=self.settings.access_token_ttl_s,
        )
        ttl = self.settings.refresh_token_ttl_s
        refresh, jti = create_token(
            self.settings,
            typ=TokenType.ADMIN_REFRESH,
            user_id=admin.id,
            tenant_id=None,
            ttl_s=ttl,
        )
        await self.redis.set(_refresh_key(jti), str(admin.id), ex=ttl)
        return IssuedAdminSession(
            access_token=access, refresh_token=refresh, admin=admin
        )


async def upsert_superadmin(
    db: Database, *, email: str, password: str, name: str
) -> bool:
    """Create the super admin, or reset its name and password. Returns True if created."""
    password_hash = await asyncio.to_thread(hash_password, password)
    async with db.system_session() as s:
        admin = await s.scalar(
            select(PlatformAdmin).where(PlatformAdmin.email == email.lower())
        )
        if admin is None:
            s.add(
                PlatformAdmin(
                    email=email.lower(), name=name, password_hash=password_hash
                )
            )
            return True
        admin.name = name
        admin.password_hash = password_hash
        admin.updated_at = datetime.now(UTC)
        return False


@dataclass(frozen=True)
class TenantRow:
    tenant: Tenant
    user_count: int


@dataclass
class PlatformService:
    db: Database

    async def stats(self) -> dict[str, Any]:
        async with self.db.system_session() as s:
            by_status = dict(
                (
                    await s.execute(
                        select(Tenant.status, func.count()).group_by(Tenant.status)
                    )
                ).all()
            )
            by_kyc = dict(
                (
                    await s.execute(
                        select(Tenant.kyc_status, func.count()).group_by(
                            Tenant.kyc_status
                        )
                    )
                ).all()
            )
            users = await s.scalar(select(func.count()).select_from(User))
            live = await s.scalar(
                select(func.count())
                .select_from(Tenant)
                .where(Tenant.live_enabled.is_(True))
            )
        return {
            "tenants": sum(by_status.values()),
            "active_tenants": by_status.get(TenantStatus.ACTIVE, 0),
            "suspended_tenants": by_status.get(TenantStatus.SUSPENDED, 0),
            "kyc_pending": by_kyc.get(KycStatus.PENDING, 0),
            "live_tenants": live or 0,
            "users": users or 0,
        }

    async def list_tenants(
        self,
        *,
        q: str | None = None,
        status: TenantStatus | None = None,
        kyc_status: KycStatus | None = None,
    ) -> list[TenantRow]:
        user_counts = (
            select(User.tenant_id, func.count().label("n"))
            .group_by(User.tenant_id)
            .subquery()
        )
        query = (
            select(Tenant, func.coalesce(user_counts.c.n, 0))
            .outerjoin(user_counts, user_counts.c.tenant_id == Tenant.id)
            .order_by(Tenant.created_at.desc())
        )
        if q:
            like = f"%{q.strip()}%"
            query = query.where(or_(Tenant.name.ilike(like), Tenant.slug.ilike(like)))
        if status:
            query = query.where(Tenant.status == status)
        if kyc_status:
            query = query.where(Tenant.kyc_status == kyc_status)
        async with self.db.system_session() as s:
            rows = (await s.execute(query)).all()
        return [TenantRow(tenant=t, user_count=n) for t, n in rows]

    async def tenant_detail(
        self, tenant_id: uuid.UUID
    ) -> tuple[Tenant, list[User], list[AuditLog]]:
        async with self.db.system_session() as s:
            tenant = await self._get_tenant(s, tenant_id)
            users = list(
                (
                    await s.scalars(
                        select(User)
                        .where(User.tenant_id == tenant_id)
                        .order_by(User.created_at)
                    )
                ).all()
            )
            audit = list(
                (
                    await s.scalars(
                        select(AuditLog)
                        .where(AuditLog.tenant_id == tenant_id)
                        .order_by(AuditLog.created_at.desc())
                        .limit(50)
                    )
                ).all()
            )
        return tenant, users, audit

    async def update_tenant(
        self,
        admin: PlatformAdmin,
        tenant_id: uuid.UUID,
        changes: dict[str, Any],
        *,
        ip: str | None,
    ) -> Tenant:
        if "plan" in changes and changes["plan"] not in PLANS:
            raise AppError(
                ErrorCode.INVALID_REQUEST, f"plan must be one of {', '.join(PLANS)}"
            )
        async with self.db.system_session() as s:
            tenant = await self._get_tenant(s, tenant_id)
            fields = {*changes, "live_enabled"}
            before = {k: _plain(getattr(tenant, k)) for k in fields}
            for key, value in changes.items():
                setattr(tenant, key, value)
            # Live calls need approved KYC: rejecting or resetting KYC also turns live off.
            if tenant.kyc_status != KycStatus.APPROVED:
                if changes.get("live_enabled"):
                    raise AppError(
                        ErrorCode.INVALID_REQUEST,
                        "approve KYC before enabling live mode",
                    )
                tenant.live_enabled = False
            diff = {
                k: {"from": before[k], "to": _plain(getattr(tenant, k))}
                for k in fields
                if before[k] != _plain(getattr(tenant, k))
            }
            if not diff:
                return tenant
            tenant.updated_at = datetime.now(UTC)
            s.add(
                AuditLog(
                    tenant_id=tenant.id,
                    actor_type=ActorType.ADMIN,
                    actor_id=admin.id,
                    action="tenant.updated",
                    target_type="tenant",
                    target_id=str(tenant.id),
                    ip=ip,
                    details={"changes": diff, "admin_email": admin.email},
                )
            )
        return tenant

    async def list_users(self, *, q: str | None = None) -> list[tuple[User, Tenant]]:
        query = (
            select(User, Tenant)
            .join(Tenant, Tenant.id == User.tenant_id)
            .order_by(User.created_at.desc())
            .limit(200)
        )
        if q:
            like = f"%{q.strip()}%"
            query = query.where(or_(User.email.ilike(like), User.name.ilike(like)))
        async with self.db.system_session() as s:
            return [(u, t) for u, t in (await s.execute(query)).all()]

    async def create_tenant(
        self,
        admin: PlatformAdmin,
        *,
        company_name: str,
        owner_name: str,
        owner_email: str,
        owner_password: str,
        ip: str | None,
    ) -> Tenant:
        _, tenant = await create_workspace(
            self.db,
            company_name=company_name,
            owner_name=owner_name,
            owner_email=owner_email,
            password=owner_password,
        )
        async with self.db.system_session() as s:
            s.add(
                AuditLog(
                    tenant_id=tenant.id,
                    actor_type=ActorType.ADMIN,
                    actor_id=admin.id,
                    action="tenant.created",
                    target_type="tenant",
                    target_id=str(tenant.id),
                    ip=ip,
                    details={
                        "owner_email": owner_email.lower(),
                        "admin_email": admin.email,
                    },
                )
            )
        return tenant

    # --- virtual number pool --------------------------------------------------

    async def list_numbers(self) -> list[VirtualNumber]:
        async with self.db.system_session() as s:
            return list(
                (
                    await s.scalars(
                        select(VirtualNumber).order_by(VirtualNumber.created_at)
                    )
                ).all()
            )

    async def add_number(self, raw: str, label: str | None) -> VirtualNumber:
        e164 = to_e164(raw)
        if e164 is None:
            raise AppError(
                ErrorCode.INVALID_PHONE,
                "enter the ExoPhone in full, e.g. +918047112233",
            )
        async with self.db.system_session() as s:
            if await s.scalar(select(VirtualNumber).where(VirtualNumber.e164 == e164)):
                raise AppError(
                    ErrorCode.INVALID_REQUEST, f"{e164} is already in the pool"
                )
            number = VirtualNumber(e164=e164, label=(label or "").strip() or None)
            s.add(number)
        return number

    async def set_number_status(
        self, number_id: uuid.UUID, status: NumberStatus
    ) -> VirtualNumber:
        async with self.db.system_session() as s:
            number = await s.get(VirtualNumber, number_id)
            if number is None:
                raise AppError(ErrorCode.NOT_FOUND, "number not found")
            number.status = status
        return number

    @staticmethod
    async def _get_tenant(s: AsyncSession, tenant_id: uuid.UUID) -> Tenant:
        tenant = await s.get(Tenant, tenant_id)
        if tenant is None:
            raise AppError(ErrorCode.NOT_FOUND, "workspace not found")
        return tenant


def _plain(value: Any) -> Any:
    return value.value if hasattr(value, "value") else value
