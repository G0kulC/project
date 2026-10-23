"""Fixed-window rate limiting in Redis (used for login/signup; the API token
bucket arrives in milestone 3)."""

from redis.asyncio import Redis

from app.core.errors import AppError, ErrorCode


async def enforce_fixed_window(
    redis: Redis, key: str, *, limit: int, window_s: int
) -> None:
    async with redis.pipeline(transaction=True) as pipe:
        pipe.incr(key)
        pipe.expire(key, window_s, nx=True)
        count, _ = await pipe.execute()
    if count > limit:
        ttl = await redis.ttl(key)
        raise AppError(
            ErrorCode.RATE_LIMITED,
            "too many attempts, try again later",
            headers={"Retry-After": str(max(ttl, 1))},
        )
