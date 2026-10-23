import uuid

from fastapi import APIRouter, status

from app.api.deps import AdminDep, CurrentUserDep, TeamDep
from app.schemas.auth import TenantOut, UserOut
from app.schemas.team import TeamMemberCreate, TeamMemberUpdate, TenantUpdate

router = APIRouter(tags=["dashboard: team"])


@router.get("/team")
async def list_members(
    cu: CurrentUserDep,
    team: TeamDep,
) -> list[UserOut]:
    return [UserOut.model_validate(u) for u in await team.list_members(cu.ctx)]


@router.post("/team", status_code=status.HTTP_201_CREATED)
async def add_member(
    body: TeamMemberCreate,
    cu: AdminDep,
    team: TeamDep,
) -> UserOut:
    return UserOut.model_validate(await team.add_member(cu.ctx, cu.user.role, body))


@router.patch("/team/{user_id}")
async def change_role(
    user_id: uuid.UUID,
    body: TeamMemberUpdate,
    cu: AdminDep,
    team: TeamDep,
) -> UserOut:
    user = await team.change_role(cu.ctx, cu.user.role, user_id, body.role)
    return UserOut.model_validate(user)


@router.delete("/team/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_member(
    user_id: uuid.UUID,
    cu: AdminDep,
    team: TeamDep,
) -> None:
    await team.remove_member(cu.ctx, cu.user.role, user_id)


@router.get("/tenant")
async def get_tenant(
    cu: CurrentUserDep,
    team: TeamDep,
) -> TenantOut:
    return TenantOut.model_validate(await team.get_tenant(cu.ctx))


@router.patch("/tenant")
async def rename_tenant(
    body: TenantUpdate,
    cu: AdminDep,
    team: TeamDep,
) -> TenantOut:
    return TenantOut.model_validate(await team.rename_tenant(cu.ctx, body.name))
