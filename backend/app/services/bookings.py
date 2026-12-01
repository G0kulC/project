"""Bookings: a masked session between a customer and a driver.

Creating one allocates a virtual number and writes the routing map; closing
it removes the routes. A booking past `expires_at` is reported as expired; its
routes have already expired in Redis (same TTL), so no cleanup job is needed.
"""

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy import select

from app.core.config import Settings
from app.core.crypto import get_cipher
from app.core.errors import AppError, ErrorCode
from app.db.engine import Database
from app.db.tenant import TenantContext
from app.models import (
    MaskedSession,
    NumberStatus,
    Participant,
    SessionStatus,
    VirtualNumber,
)
from app.providers.exotel import ExotelClient, ProviderCall
from app.services.routing import PHONE_CONTEXT, Leg, RouteDecision, RoutingMap
from app.utils.ids import IdPrefix, public_id, uuid7
from app.utils.phone import last4, require_indian_mobile

ROLES = ("customer", "driver")


@dataclass(frozen=True)
class Booking:
    session: MaskedSession
    virtual_e164: str
    participants: list[Participant]

    @property
    def status(self) -> str:
        if (
            self.session.status == SessionStatus.ACTIVE
            and self.session.expires_at <= datetime.now(UTC)
        ):
            return "expired"
        return self.session.status.value


@dataclass(frozen=True)
class SimulatedCall:
    caller_role: str
    callee_role: str | None
    virtual_e164: str
    decision: RouteDecision


@dataclass
class BookingService:
    db: Database
    routing: RoutingMap
    settings: Settings
    exotel: ExotelClient | None = None

    async def create(
        self,
        ctx: TenantContext,
        *,
        customer_phone: str,
        driver_phone: str,
        ttl_minutes: int,
        booking_ref: str | None,
    ) -> Booking:
        customer = require_indian_mobile(customer_phone)
        driver = require_indian_mobile(driver_phone)
        if customer == driver:
            raise AppError(
                ErrorCode.INVALID_PHONE, "customer and driver must be different numbers"
            )

        session_id = uuid7()
        hashes = {
            "customer": self.routing.phone_hash(customer),
            "driver": self.routing.phone_hash(driver),
        }
        ttl_s = ttl_minutes * 60

        async with self.db.tenant_session(ctx.tenant_id) as s:
            pool = (
                await s.execute(
                    select(VirtualNumber.e164, VirtualNumber.id).where(
                        VirtualNumber.status == NumberStatus.ACTIVE
                    )
                )
            ).all()
        if not pool:
            raise AppError(
                ErrorCode.NUMBER_POOL_EXHAUSTED,
                "no virtual numbers configured; ask the platform admin",
            )
        number_ids = {e164: nid for e164, nid in pool}

        virtual = await self.routing.allocate(
            session_id=session_id,
            tenant_id=ctx.tenant_id,
            # The customer dialling the number reaches the driver, and vice versa.
            a=Leg(caller_hash=hashes["customer"], target_e164=driver),
            b=Leg(caller_hash=hashes["driver"], target_e164=customer),
            candidates=list(number_ids),
            ttl_s=ttl_s,
        )
        if virtual is None:
            raise AppError(
                ErrorCode.NUMBER_POOL_EXHAUSTED,
                "every virtual number already has a live booking for one of these people",
            )

        cipher = get_cipher(self.settings.field_encryption_key.get_secret_value())
        session = MaskedSession(
            id=session_id,
            public_id=public_id(IdPrefix.SESSION),
            virtual_number_id=number_ids[virtual],
            expires_at=datetime.now(UTC) + timedelta(seconds=ttl_s),
            details={"booking_ref": booking_ref} if booking_ref else {},
        )
        participants = [
            Participant(
                session_id=session_id,
                role=role,
                phone_enc=cipher.encrypt(phone, context=PHONE_CONTEXT),
                phone_hash=hashes[role],
                phone_last4=last4(phone),
            )
            for role, phone in (("customer", customer), ("driver", driver))
        ]
        try:
            async with self.db.tenant_session(ctx.tenant_id) as s:
                s.add(session)
                await s.flush()
                s.add_all(participants)
        except Exception:
            # Don't leave live routes for a booking that was never saved.
            await self.routing.release(
                session_id=session_id,
                virtual_e164=virtual,
                caller_hashes=list(hashes.values()),
            )
            raise
        return Booking(session=session, virtual_e164=virtual, participants=participants)

    async def list(self, ctx: TenantContext, *, limit: int = 100) -> list[Booking]:
        async with self.db.tenant_session(ctx.tenant_id) as s:
            rows = (
                await s.execute(
                    select(MaskedSession, VirtualNumber.e164)
                    .join(
                        VirtualNumber,
                        VirtualNumber.id == MaskedSession.virtual_number_id,
                    )
                    .order_by(MaskedSession.created_at.desc())
                    .limit(limit)
                )
            ).all()
            ids = [session.id for session, _ in rows]
            parts = (
                (
                    await s.scalars(
                        select(Participant).where(Participant.session_id.in_(ids))
                    )
                ).all()
                if ids
                else []
            )
        by_session: dict[uuid.UUID, list[Participant]] = {}
        for p in parts:
            by_session.setdefault(p.session_id, []).append(p)
        return [
            Booking(
                session=session,
                virtual_e164=e164,
                participants=_ordered(by_session.get(session.id, [])),
            )
            for session, e164 in rows
        ]

    async def get(self, ctx: TenantContext, booking_id: str) -> Booking:
        async with self.db.tenant_session(ctx.tenant_id) as s:
            row = (
                await s.execute(
                    select(MaskedSession, VirtualNumber.e164)
                    .join(
                        VirtualNumber,
                        VirtualNumber.id == MaskedSession.virtual_number_id,
                    )
                    .where(MaskedSession.public_id == booking_id)
                )
            ).first()
            if row is None:
                raise AppError(ErrorCode.NOT_FOUND, "booking not found")
            session, e164 = row
            parts = list(
                (
                    await s.scalars(
                        select(Participant).where(Participant.session_id == session.id)
                    )
                ).all()
            )
        return Booking(session=session, virtual_e164=e164, participants=_ordered(parts))

    async def close(self, ctx: TenantContext, booking_id: str) -> Booking:
        booking = await self.get(ctx, booking_id)
        if booking.session.status == SessionStatus.CLOSED:
            return booking
        async with self.db.tenant_session(ctx.tenant_id) as s:
            session = await s.get(MaskedSession, booking.session.id)
            assert session is not None
            session.status = SessionStatus.CLOSED
            session.closed_at = datetime.now(UTC)
        await self.routing.release(
            session_id=booking.session.id,
            virtual_e164=booking.virtual_e164,
            caller_hashes=[p.phone_hash for p in booking.participants],
        )
        return await self.get(ctx, booking_id)

    async def delete(self, ctx: TenantContext, booking_id: str) -> None:
        """Remove a booking for good (participants cascade). A live one stops
        routing first, exactly as if it had been closed."""
        booking = await self.get(ctx, booking_id)
        if booking.session.status == SessionStatus.ACTIVE:
            await self.routing.release(
                session_id=booking.session.id,
                virtual_e164=booking.virtual_e164,
                caller_hashes=[p.phone_hash for p in booking.participants],
            )
        async with self.db.tenant_session(ctx.tenant_id) as s:
            session = await s.get(MaskedSession, booking.session.id)
            if session is not None:
                await s.delete(session)

    async def simulate_call(
        self, ctx: TenantContext, booking_id: str, from_role: str
    ) -> SimulatedCall:
        """Run the exact lookup Exotel's router request performs, as if `from_role`
        dialled the masked number. Proves routing works without a real phone."""
        booking = await self.get(ctx, booking_id)
        caller = next((p for p in booking.participants if p.role == from_role), None)
        if caller is None or caller.phone_enc is None:
            raise AppError(ErrorCode.INVALID_REQUEST, f"no {from_role} on this booking")
        cipher = get_cipher(self.settings.field_encryption_key.get_secret_value())
        caller_phone = cipher.decrypt(caller.phone_enc, context=PHONE_CONTEXT)
        decision = await self.routing.resolve(
            caller=caller_phone, virtual=booking.virtual_e164
        )
        callee = next(
            (p.role for p in booking.participants if p.role != from_role), None
        )
        return SimulatedCall(
            caller_role=from_role,
            callee_role=callee if decision.target_e164 else None,
            virtual_e164=booking.virtual_e164,
            decision=decision,
        )

    async def click_to_call(
        self, ctx: TenantContext, booking_id: str, from_role: str
    ) -> tuple[Booking, ProviderCall]:
        """A real masked call started from the app: Exotel rings `from_role`
        first, then the other person, showing both only the masked number."""
        if self.exotel is None:
            raise AppError(ErrorCode.PROVIDER_ERROR, "no voice provider configured")
        booking = await self.get(ctx, booking_id)
        if booking.status != "active":
            raise AppError(
                ErrorCode.SESSION_CLOSED
                if booking.status == "closed"
                else ErrorCode.SESSION_EXPIRED,
                f"this booking is {booking.status}",
            )
        cipher = get_cipher(self.settings.field_encryption_key.get_secret_value())
        phones = {
            p.role: cipher.decrypt(p.phone_enc, context=PHONE_CONTEXT)
            for p in booking.participants
            if p.phone_enc is not None
        }
        other = next((r for r in phones if r != from_role), None)
        if from_role not in phones or other is None:
            raise AppError(ErrorCode.INVALID_REQUEST, f"no {from_role} on this booking")
        call = await self.exotel.connect_two_numbers(
            first=phones[from_role],
            second=phones[other],
            caller_id=booking.virtual_e164,
        )
        return booking, call


def _ordered(parts: list[Participant]) -> list[Participant]:
    return sorted(
        parts, key=lambda p: ROLES.index(p.role) if p.role in ROLES else len(ROLES)
    )
