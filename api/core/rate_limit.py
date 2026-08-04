import time
from rest_framework.response import Response
from api.core.redis_client import get_redis


def check_rate_limit(user_id: int, endpoint: str, max_calls: int, window: int) -> Response | None:
    """
    Sliding-window rate limiting (implemented as a fixed window).
    :param user_id:   the current user's ID
    :param endpoint:  an endpoint identifier, such as 'writing_evaluate'
    :param max_calls: the maximum number of calls allowed within the window
    :param window:    the window size in seconds
    :return: None = allow; Response(429) = rate limit triggered
    """
    try:
        r = get_redis()
        bucket = int(time.time()) // window
        key = f"rl:{endpoint}:{user_id}:{bucket}"
        count = r.incr(key)
        if count == 1:
            r.expire(key, window * 2)   # a TTL slightly longer than the window avoids boundary problems
        if count > max_calls:
            return Response(
                {'error': f'请求过于频繁，每 {window} 秒最多 {max_calls} 次，请稍后再试。'},
                status=429,
            )
    except Exception as e:
        # Allow the request when Redis is unavailable, so normal service is unaffected
        print(f'[RateLimit] ⚠️ Redis 不可用，跳过限流: {e}')
    return None
