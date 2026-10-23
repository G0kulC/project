"""Team members (users) within one tenant, and the tenant's own profile."""

import asyncio
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError, ErrorCode
from app.core.security import hash_password
from app.db.engine import Database
from app.db.tenant import TenantContext
from app.models import Tenant, User, UserRole
from app.schemas.team import TeamMemberCreate
from app.services.auth import AuthService


@dataclass
class TeamService:
    db: Database
    auth: AuthService

    async def list_members(self, ctx: TenantContext) -> list[User]:
        async with self.db.tenant_session(ctx.tenant_id) as s:
            return list((await s.scalars(select(User).order_by(User.created_at))).all())

    async def add_member(
        self, ctx: TenantContext, actor_role: UserRole, req: TeamMemberCreate
    ) -> User:
        if req.role == UserRole.OWNER and actor_role != UserRole.OWNER:
            raise AppError(ErrorCode.FORBIDDEN, "only an owner can add another owner")
        password_hash = await asyncio.to_thread(hash_password, req.password)
        user = User(
            email=req.email.lower(),
            name=req.name.strip(),
            password_hash=password_hash,
            role=req.role,
        )
        try:
            async with self.db.tenant_session(ctx.tenant_id) as s:
                s.add(user)
        except IntegrityError as exc:
            if "uq_users_tenant_id_email" in str(exc.orig):
                raise AppError(
                    ErrorCode.INVALID_REQUEST, "a member with this email already exists"
                ) from None
            raise
        return user

    async def change_role(
        self,
        ctx: TenantContext,
        actor_role: UserRole,
        user_id: uuid.UUID,
        role: UserRole,
    ) -> User:
        async with self.db.tenant_session(ctx.tenant_id) as s:
            target = await self._get(s, user_id)
            touches_owner = UserRole.OWNER in (target.role, role)
            if touches_owner and actor_role != UserRole.OWNER:
                raise AppError(
                    ErrorCode.FORBIDDEN, "only an owner can change owner roles"
                )
            if target.role == UserRole.OWNER and role != UserRole.OWNER:
                await self._ensure_another_owner(s)
            target.role = role
        return target

    async def remove_member(
        self, ctx: TenantContext, actor_role: UserRole, user_id: uuid.UUID
    ) -> None:
        if user_id == ctx.actor_id:
            raise AppError(ErrorCode.INVALID_REQUEST, "you cannot remove yourself")
        async with self.db.tenant_session(ctx.tenant_id) as s:
            target = await self._get(s, user_id)
            if target.role == UserRole.OWNER:
                if actor_role != UserRole.OWNER:
                    raise AppError(
                        ErrorCode.FORBIDDEN, "only an owner can remove an owner"
                    )
                await self._ensure_another_owner(s)
            await s.delete(target)
        await self.auth.revoke_all(ctx.tenant_id, user_id)

    async def get_tenant(self, ctx: TenantContext) -> Tenant:
        async with self.db.tenant_session(ctx.tenant_id) as s:
            tenant = await s.get(Tenant, ctx.tenant_id)
        if tenant is None:
            raise AppError(ErrorCode.NOT_FOUND, "workspace not found")
        return tenant

    async def rename_tenant(self, ctx: TenantContext, name: str) -> Tenant:
        async with self.db.tenant_session(ctx.tenant_id) as s:
            tenant = await s.get(Tenant, ctx.tenant_id)
            if tenant is None:
                raise AppError(ErrorCode.NOT_FOUND, "workspace not found")
            tenant.name = name.strip()
            tenant.updated_at = datetime.now(UTC)
        return tenant

    @staticmethod
    async def _get(s: AsyncSession, user_id: uuid.UUID) -> User:
        user = await s.get(User, user_id)
        if user is None:
            raise AppError(ErrorCode.NOT_FOUND, "member not found")
        return user

    @staticmethod
    async def _ensure_another_owner(s: AsyncSession) -> None:
        owners = await s.scalar(
            select(func.count()).select_from(User).where(User.role == UserRole.OWNER)
        )
        if (owners or 0) <= 1:
            raise AppError(
                ErrorCode.INVALID_REQUEST, "a workspace needs at least one owner"
            )
