import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from app.models import KycStatus, TenantStatus, UserRole

Password = Field(min_length=10, max_length=128)
TotpCodeField = Field(pattern=r"^\d{6}$")


class SignupRequest(BaseModel):
    company_name: str = Field(min_length=2, max_length=200)
    name: str = Field(min_length=1, max_length=200)
    email: EmailStr
    password: str = Password


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)
    workspace: str | None = Field(
        default=None, max_length=63, description="Tenant slug"
    )


class MfaLoginRequest(BaseModel):
    mfa_token: str
    code: str = TotpCodeField


class TotpCodeRequest(BaseModel):
    code: str = TotpCodeField


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    name: str
    role: UserRole
    totp_enabled: bool
    last_login_at: datetime | None
    created_at: datetime


class TenantOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    slug: str
    plan: str
    status: TenantStatus
    kyc_status: KycStatus
    live_enabled: bool
    created_at: datetime


class MeOut(BaseModel):
    user: UserOut
    tenant: TenantOut


class SessionOut(MeOut):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int


class MfaRequiredOut(BaseModel):
    mfa_required: Literal[True] = True
    mfa_token: str


class TotpSetupOut(BaseModel):
    secret: str
    otpauth_uri: str
