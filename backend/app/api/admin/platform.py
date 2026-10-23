import uuid

from fastapi import APIRouter, Request, status

from app.api.admin.deps import CurrentAdminDep, PlatformDep
from app.api.deps import client_ip
from app.core.errors import AppError, ErrorCode
from app.models import KycStatus, TenantStatus
from app.schemas.admin import (
    AuditEntryOut,
    NumberCreate,
    NumberOut,
    NumberUpdate,
    PlatformStatsOut,
    PlatformUserOut,
    TenantAdminOut,
    TenantAdminUpdate,
    TenantCreate,
    TenantDetailOut,
)
from app.schemas.auth import TenantOut, UserOut
from app.services.admin import TenantRow

router = APIRouter(tags=["admin: platform"])


def _tenant_out(row: TenantRow) -> TenantAdminOut:
    return TenantAdminOut(
        **TenantOut.model_validate(row.tenant).model_dump(),
        user_count=row.user_count,
        updated_at=row.tenant.updated_at,
    )


@router.get("/stats")
async def stats(_: CurrentAdminDep, platform: PlatformDep) -> PlatformStatsOut:
    return PlatformStatsOut(**await platform.stats())


@router.get("/tenants")
async def list_tenants(
    _: CurrentAdminDep,
    platform: PlatformDep,
    q: str | None = None,
    status: TenantStatus | None = None,
    kyc_status: KycStatus | None = None,
) -> list[TenantAdminOut]:
    rows = await platform.list_tenants(q=q, status=status, kyc_status=kyc_status)
    return [_tenant_out(r) for r in rows]


@router.post("/tenants", status_code=status.HTTP_201_CREATED)
async def create_tenant(
    body: TenantCreate, request: Request, admin: CurrentAdminDep, platform: PlatformDep
) -> TenantAdminOut:
    tenant = await platform.create_tenant(
        admin,
        company_name=body.company_name,
        owner_name=body.owner_name,
        owner_email=body.owner_email,
        owner_password=body.owner_password,
        ip=client_ip(request),
    )
    return _tenant_out(TenantRow(tenant=tenant, user_count=1))


@router.get("/tenants/{tenant_id}")
async def tenant_detail(
    tenant_id: uuid.UUID, _: CurrentAdminDep, platform: PlatformDep
) -> TenantDetailOut:
    tenant, users, audit = await platform.tenant_detail(tenant_id)
    return TenantDetailOut(
        tenant=_tenant_out(TenantRow(tenant=tenant, user_count=len(users))),
        users=[UserOut.model_validate(u) for u in users],
        audit=[AuditEntryOut.model_validate(a) for a in audit],
    )


@router.patch("/tenants/{tenant_id}")
async def update_tenant(
    tenant_id: uuid.UUID,
    body: TenantAdminUpdate,
    request: Request,
    admin: CurrentAdminDep,
    platform: PlatformDep,
) -> TenantAdminOut:
    changes = body.model_dump(exclude_none=True)
    if not changes:
        raise AppError(ErrorCode.INVALID_REQUEST, "nothing to change")
    tenant = await platform.update_tenant(
        admin, tenant_id, changes, ip=client_ip(request)
    )
    _, users, _ = await platform.tenant_detail(tenant_id)
    return _tenant_out(TenantRow(tenant=tenant, user_count=len(users)))


@router.get("/users")
async def list_users(
    _: CurrentAdminDep, platform: PlatformDep, q: str | None = None
) -> list[PlatformUserOut]:
    return [
        PlatformUserOut(
            **UserOut.model_validate(user).model_dump(),
            tenant_id=tenant.id,
            tenant_name=tenant.name,
            tenant_slug=tenant.slug,
        )
        for user, tenant in await platform.list_users(q=q)
    ]


@router.get("/numbers")
async def list_numbers(_: CurrentAdminDep, platform: PlatformDep) -> list[NumberOut]:
    return [NumberOut.model_validate(n) for n in await platform.list_numbers()]


@router.post("/numbers", status_code=status.HTTP_201_CREATED)
async def add_number(
    body: NumberCreate, _: CurrentAdminDep, platform: PlatformDep
) -> NumberOut:
    return NumberOut.model_validate(await platform.add_number(body.e164, body.label))


@router.patch("/numbers/{number_id}")
async def update_number(
    number_id: uuid.UUID, body: NumberUpdate, _: CurrentAdminDep, platform: PlatformDep
) -> NumberOut:
    return NumberOut.model_validate(
        await platform.set_number_status(number_id, body.status)
    )
