"""The call-routing map: who a caller reaches when they dial a masked number.

Key  `route:{virtual_e164}:{caller_hash}` -> JSON {session_id, tenant_id, target_enc}
TTL  = the session's remaining lifetime, so expired sessions clean themselves up.

Routing is keyed on (caller, virtual number), so one number serves many
sessions at once, as long as neither party already has a live session on it.
The call path (`resolve`) is a single Redis GET: no database work.
"""

import base64
import json
import random
import uuid
from dataclasses import dataclass

from redis.asyncio import Redis

from app.core.config import Settings
from app.core.crypto import get_cipher, keyed_hash
from app.utils.phone import to_e164

PHONE_CONTEXT = "participants.phone"

# Claim both directions on the first virtual number where neither caller is busy.
# ARGV: hash_a, hash_b, ttl, value_a, value_b, then candidate numbers.
_ALLOCATE = """
local hash_a, hash_b, ttl = ARGV[1], ARGV[2], tonumber(ARGV[3])
for i = 6, #ARGV do
  local key_a = 'route:' .. ARGV[i] .. ':' .. hash_a
  local key_b = 'route:' .. ARGV[i] .. ':' .. hash_b
  if redis.call('EXISTS', key_a) == 0 and redis.call('EXISTS', key_b) == 0 then
    redis.call('SET', key_a, ARGV[4], 'EX', ttl)
    redis.call('SET', key_b, ARGV[5], 'EX', ttl)
    return ARGV[i]
  end
end
return false
"""

# Delete route keys only if they still belong to this session (an expired key
# may already have been claimed by a newer session).
_RELEASE = """
local removed = 0
for i, key in ipairs(KEYS) do
  local value = redis.call('GET', key)
  if value and cjson.decode(value)['session_id'] == ARGV[1] then
    removed = removed + redis.call('DEL', key)
  end
end
return removed
"""


def route_key(virtual_e164: str, caller_hash: str) -> str:
    return f"route:{virtual_e164}:{caller_hash}"


@dataclass(frozen=True)
class Leg:
    """One direction of a session: `caller` dialling the number reaches `target`."""

    caller_hash: str
    target_e164: str


@dataclass(frozen=True)
class RouteDecision:
    target_e164: str | None
    session_id: str | None = None
    tenant_id: str | None = None


@dataclass
class RoutingMap:
    redis: Redis
    settings: Settings

    def phone_hash(self, e164: str) -> str:
        return keyed_hash(self.settings.phone_hash_pepper.get_secret_value(), e164)

    def _cipher_value(
        self, session_id: uuid.UUID, tenant_id: uuid.UUID, target: str
    ) -> str:
        cipher = get_cipher(self.settings.field_encryption_key.get_secret_value())
        target_enc = cipher.encrypt(target, context=PHONE_CONTEXT)
        return json.dumps(
            {
                "session_id": str(session_id),
                "tenant_id": str(tenant_id),
                "target_enc": base64.b64encode(target_enc).decode(),
            }
        )

    async def allocate(
        self,
        *,
        session_id: uuid.UUID,
        tenant_id: uuid.UUID,
        a: Leg,
        b: Leg,
        candidates: list[str],
        ttl_s: int,
    ) -> str | None:
        """Atomically pick a virtual number free for both callers; None if none is."""
        if not candidates:
            return None
        shuffled = random.sample(
            candidates, len(candidates)
        )  # spread load across the pool
        result = await self.redis.eval(  # type: ignore[misc]
            _ALLOCATE,
            0,
            a.caller_hash,
            b.caller_hash,
            str(ttl_s),
            self._cipher_value(session_id, tenant_id, a.target_e164),
            self._cipher_value(session_id, tenant_id, b.target_e164),
            *shuffled,
        )
        return str(result) if result else None

    async def release(
        self, *, session_id: uuid.UUID, virtual_e164: str, caller_hashes: list[str]
    ) -> int:
        keys = [route_key(virtual_e164, h) for h in caller_hashes]
        removed = await self.redis.eval(_RELEASE, len(keys), *keys, str(session_id))  # type: ignore[misc]
        return int(removed)

    async def resolve(self, *, caller: str, virtual: str) -> RouteDecision:
        """The live call path: who should `caller` be connected to on `virtual`?"""
        caller_e164, virtual_e164 = to_e164(caller), to_e164(virtual)
        if caller_e164 is None or virtual_e164 is None:
            return RouteDecision(target_e164=None)
        raw = await self.redis.get(
            route_key(virtual_e164, self.phone_hash(caller_e164))
        )
        if raw is None:
            return RouteDecision(target_e164=None)
        entry = json.loads(raw)
        cipher = get_cipher(self.settings.field_encryption_key.get_secret_value())
        target = cipher.decrypt(
            base64.b64decode(entry["target_enc"]), context=PHONE_CONTEXT
        )
        return RouteDecision(
            target_e164=target,
            session_id=entry["session_id"],
            tenant_id=entry["tenant_id"],
        )
