from typing import Annotated

from fastapi import APIRouter, Depends, Request, status

from app.api.deps import CurrentUserDep, require_role
from app.models import UserRole
from app.schemas.bookings import (
    BookingCreate,
    BookingOut,
    CallRequest,
    CallStartedOut,
    ParticipantOut,
    SimulateCallRequest,
    SimulatedCallOut,
)
from app.services.bookings import Booking, BookingService
from app.services.routing import RoutingMap
from app.utils.phone import last4

router = APIRouter(prefix="/bookings", tags=["dashboard: bookings"])


def get_bookings(request: Request) -> BookingService:
    state = request.app.state
    routing = RoutingMap(redis=state.redis, settings=state.settings)
    return BookingService(
        db=state.db, routing=routing, settings=state.settings, exotel=state.exotel
    )


BookingsDep = Annotated[BookingService, Depends(get_bookings)]
# Viewers can look; creating and closing bookings needs developer or above.
WriterDep = Annotated[object, Depends(require_role(UserRole.DEVELOPER))]


def _out(b: Booking) -> BookingOut:
    return BookingOut(
        id=b.session.public_id,
        booking_ref=b.session.details.get("booking_ref"),
        status=b.status,  # type: ignore[arg-type]
        masked_number=b.virtual_e164,
        participants=[
            ParticipantOut(role=p.role, phone_last4=p.phone_last4)
            for p in b.participants
        ],
        expires_at=b.session.expires_at,
        created_at=b.session.created_at,
        closed_at=b.session.closed_at,
    )


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_booking(
    body: BookingCreate, cu: CurrentUserDep, _: WriterDep, bookings: BookingsDep
) -> BookingOut:
    booking = await bookings.create(
        cu.ctx,
        customer_phone=body.customer_phone,
        driver_phone=body.driver_phone,
        ttl_minutes=body.ttl_minutes,
        booking_ref=body.booking_ref,
    )
    return _out(booking)


@router.get("")
async def list_bookings(cu: CurrentUserDep, bookings: BookingsDep) -> list[BookingOut]:
    return [_out(b) for b in await bookings.list(cu.ctx)]


@router.post("/{booking_id}/close")
async def close_booking(
    booking_id: str, cu: CurrentUserDep, _: WriterDep, bookings: BookingsDep
) -> BookingOut:
    return _out(await bookings.close(cu.ctx, booking_id))


@router.delete("/{booking_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_booking(
    booking_id: str, cu: CurrentUserDep, _: WriterDep, bookings: BookingsDep
) -> None:
    """Delete a booking. An active one stops routing immediately."""
    await bookings.delete(cu.ctx, booking_id)


@router.post("/{booking_id}/simulate-call")
async def simulate_call(
    booking_id: str,
    body: SimulateCallRequest,
    cu: CurrentUserDep,
    bookings: BookingsDep,
) -> SimulatedCallOut:
    call = await bookings.simulate_call(cu.ctx, booking_id, body.from_role)
    target = call.decision.target_e164
    return SimulatedCallOut(
        connected=target is not None,
        caller_role=call.caller_role,
        callee_role=call.callee_role,
        masked_number=call.virtual_e164,
        callee_last4=last4(target) if target else None,
        message=(
            f"The {call.caller_role} dials {call.virtual_e164} and is connected to the "
            f"{call.callee_role} (…{last4(target)}). Both only ever see {call.virtual_e164}."
            if target
            else f"The {call.caller_role} dials {call.virtual_e164}: no live booking, call not connected."
        ),
    )


@router.post("/{booking_id}/call")
async def start_call(
    booking_id: str,
    body: CallRequest,
    cu: CurrentUserDep,
    _: WriterDep,
    bookings: BookingsDep,
) -> CallStartedOut:
    """Real masked call: rings `from_role` first, then the other person."""
    booking, call = await bookings.click_to_call(cu.ctx, booking_id, body.from_role)
    other = "customer" if body.from_role == "driver" else "driver"
    return CallStartedOut(
        call_sid=call.sid,
        status=call.status,
        first_role=body.from_role,
        masked_number=booking.virtual_e164,
        message=(
            f"Calling the {body.from_role} now. When they answer, we ring the {other}. "
            f"Both phones show {booking.virtual_e164}."
        ),
    )
