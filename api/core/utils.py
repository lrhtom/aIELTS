"""
AI API call wrapper - sends a prompt to a third-party AI and returns the parsed JSON
"""
import os
import json
import re
from .ai_client import AIClient


def call_ai_api(
    prompt: str,
    provider: str = 'deepseek',
    user_id: int = None,
    singleflight_scope: str | None = None,
) -> dict:
    """Call the AI API and return the parsed JSON object, delegating internally to AIClient"""
    client = AIClient(provider=provider)
    messages = [{'role': 'user', 'content': prompt}]
    
    try:
        # expect_json=True will make generate() return a parsed dict AND the at_cost
        result, at_cost = client.generate(
            messages,
            expect_json=True,
            temperature=0.7,
            user_id=user_id,
            singleflight_scope=singleflight_scope,
        )
        # Force an atConsumed field in so the interceptor upstream picks it up
        result['atConsumed'] = at_cost
        return result
    except ValueError as e:
        print(f"[AI] ❌ JSON 解析失败: {e}", flush=True)
        # The caller expects a dict and may have its own error handling or tolerance
        # The original logic raised or printed on a parse error and caught Exception in the view
        # Here the exception is raised directly, which matches that behaviour
        raise # Raise and let the caller decide what to do, but wrap it with a clear message
        # The original instruction had a duplicate raise statement, keeping the first one.
        # raise ValueError(f"Failed to parse AI response as JSON: {e}")
