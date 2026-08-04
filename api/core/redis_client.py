import os
from upstash_redis import Redis

_client: Redis | None = None


def get_redis() -> Redis:
    """Return the global Redis singleton (the Upstash HTTP REST protocol, so no persistent socket is needed)."""
    global _client
    if _client is None:
        _client = Redis(
            url=os.environ.get('REDIS_URL', ''),
            token=os.environ.get('REDIS_TOKEN', ''),
        )
    return _client
