"""Shared FastAPI dependencies: services, current user, role checks."""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Annotated

import structlog
from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.errors import AppError, ErrorCode
from app.db.tenant import ActorType, TenantContext
from app.models import Tenant, User, UserRole
from app.services.auth import AuthService
from app.services.team import TeamService

_bearer = HTTPBearer(auto_error=False)

CSRF_HEADER = "X-Requested-With"
CSRF_VALUE = "maskline"


def get_auth_service(request: Request) -> AuthService:
    state = request.app.state
    return AuthService(db=state.db, redis=state.redis, settings=state.settings)


AuthDep = Annotated[AuthService, Depends(get_auth_service)]


def get_team_service(request: Request, auth: AuthDep) -> TeamService:
    return TeamService(db=request.app.state.db, auth=auth)


TeamDep = Annotated[TeamService, Depends(get_team_service)]


@dataclass(frozen=True)
class CurrentUser:
    user: User
    tenant: Tenant

    @property
    def ctx(self) -> TenantContext:
        return TenantContext(
            tenant_id=self.tenant.id, actor_type=ActorType.USER, actor_id=self.user.id
        )


async def current_user(
    creds: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    auth: AuthDep,
) -> CurrentUser:
    if creds is None:
        raise AppError(ErrorCode.UNAUTHORIZED, "missing bearer token")
    user, tenant = await auth.authenticate_access(creds.credentials)
    structlog.contextvars.bind_contextvars(
        tenant_id=str(tenant.id), user_id=str(user.id)
    )
    return CurrentUser(user=user, tenant=tenant)


CurrentUserDep = Annotated[CurrentUser, Depends(current_user)]


def require_role(minimum: UserRole) -> Callable[..., Awaitable[CurrentUser]]:
    async def dependency(cu: CurrentUserDep) -> CurrentUser:
        if not cu.user.role.at_least(minimum):
            raise AppError(
                ErrorCode.FORBIDDEN, f"requires the {minimum.value} role or higher"
            )
        return cu

    return dependency


def require_csrf_header(request: Request) -> None:
    """Cookie-authenticated endpoints need a custom header. Browsers won't send
    one cross-site without a CORS preflight, which only our origin passes."""
    if request.headers.get(CSRF_HEADER) != CSRF_VALUE:
        raise AppError(ErrorCode.FORBIDDEN, f"missing {CSRF_HEADER} header")


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


AdminDep = Annotated[CurrentUser, Depends(require_role(UserRole.ADMIN))]
