from fastapi import APIRouter

from app.api.admin import auth, platform

# `/admin/api`, not `/admin`: the dashboard's own /admin/* pages share the origin.
router = APIRouter(prefix="/admin/api")
router.include_router(auth.router)
router.include_router(platform.router)
