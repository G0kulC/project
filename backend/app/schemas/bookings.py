from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

Role = Literal["customer", "driver"]


class BookingCreate(BaseModel):
    customer_phone: str = Field(
        min_length=10, max_length=20, examples=["+919812345678"]
    )
    driver_phone: str = Field(min_length=10, max_length=20, examples=["+919898765432"])
    booking_ref: str | None = Field(default=None, max_length=64, examples=["TRIP-8812"])
    ttl_minutes: int = Field(default=120, ge=5, le=7 * 24 * 60)


class ParticipantOut(BaseModel):
    role: str
    phone_last4: str


class BookingOut(BaseModel):
    id: str
    booking_ref: str | None
    status: Literal["active", "closed", "expired"]
    masked_number: str
    participants: list[ParticipantOut]
    expires_at: datetime
    created_at: datetime
    closed_at: datetime | None


class SimulateCallRequest(BaseModel):
    from_role: Role


class SimulatedCallOut(BaseModel):
    connected: bool
    caller_role: str
    callee_role: str | None
    masked_number: str
    callee_last4: str | None
    message: str


class CallRequest(BaseModel):
    from_role: Role = Field(default="driver", description="Who Exotel rings first")


class CallStartedOut(BaseModel):
    call_sid: str
    status: str
    first_role: str
    masked_number: str
    message: str
