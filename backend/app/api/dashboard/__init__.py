from fastapi import APIRouter

from app.api.dashboard import auth, bookings, team

router = APIRouter(prefix="/dashboard")
router.include_router(auth.router)
router.include_router(team.router)
router.include_router(bookings.router)
