from pydantic import BaseModel, EmailStr, Field

from app.models import UserRole
from app.schemas.auth import Password


class TeamMemberCreate(BaseModel):
    email: EmailStr
    name: str = Field(min_length=1, max_length=200)
    role: UserRole
    password: str = Password


class TeamMemberUpdate(BaseModel):
    role: UserRole


class TenantUpdate(BaseModel):
    name: str = Field(min_length=2, max_length=200)
