import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from app.models import KycStatus, NumberStatus, TenantStatus
from app.schemas.auth import TenantOut, UserOut


class AdminLoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class AdminOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    name: str
    last_login_at: datetime | None


class AdminSessionOut(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int
    admin: AdminOut


class PlatformStatsOut(BaseModel):
    tenants: int
    active_tenants: int
    suspended_tenants: int
    kyc_pending: int
    live_tenants: int
    users: int


class TenantAdminOut(TenantOut):
    user_count: int
    updated_at: datetime | None


class AuditEntryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    actor_type: str
    action: str
    details: dict[str, Any]
    ip: str | None
    created_at: datetime


class TenantDetailOut(BaseModel):
    tenant: TenantAdminOut
    users: list[UserOut]
    audit: list[AuditEntryOut]


class TenantAdminUpdate(BaseModel):
    """Only the fields sent are changed."""

    status: TenantStatus | None = None
    kyc_status: KycStatus | None = None
    live_enabled: bool | None = None
    plan: str | None = Field(default=None, max_length=32)


class PlatformUserOut(UserOut):
    tenant_id: uuid.UUID
    tenant_name: str
    tenant_slug: str


class TenantCreate(BaseModel):
    company_name: str = Field(min_length=2, max_length=200)
    owner_name: str = Field(min_length=1, max_length=200)
    owner_email: EmailStr
    owner_password: str = Field(min_length=10, max_length=128)


class NumberCreate(BaseModel):
    e164: str = Field(
        min_length=8, max_length=20, description="ExoPhone, e.g. +918047112233"
    )
    label: str | None = Field(default=None, max_length=100)


class NumberUpdate(BaseModel):
    status: NumberStatus


class NumberOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    e164: str
    provider: str
    label: str | None
    status: NumberStatus
    created_at: datetime
