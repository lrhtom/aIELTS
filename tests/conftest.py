"""tests/-level conftest: shared fixtures.

Shared facilities available to every test:
- `mocked_responses`: a RequestsMock instance from the responses library (for HTTP mocking)
- `frozen_now`: a fixed time anchor, for time-sensitive tests such as FSRS
- `fake_redis`: a fakeredis instance plus a monkeypatch of the global redis client
- AI response templates for each provider (as fixtures)
"""
from __future__ import annotations

from datetime import datetime, timezone

import pytest
import responses


# ── HTTP mock ────────────────────────────────────────────────────────────────

@pytest.fixture
def mocked_responses():
    """Every test that needs HTTP mocking depends on this fixture.

    Usage:
        def test_xxx(mocked_responses):
            mocked_responses.add(
                responses.POST,
                'https://api.deepseek.com/chat/completions',
                json={'choices': [{'message': {'content': 'hi'}}]},
                status=200,
            )
            ...
    """
    with responses.RequestsMock(assert_all_requests_are_fired=False) as rsps:
        yield rsps


# -- Time ---------------------------------------------------------------------

@pytest.fixture
def frozen_now():
    """The shared time anchor: 2026-06-27 12:00:00 UTC.

    The FSRS tests derive due / elapsed_days from it, so they never depend on datetime.now().
    """
    return datetime(2026, 6, 27, 12, 0, 0, tzinfo=timezone.utc)


# ── Redis mock ───────────────────────────────────────────────────────────────

@pytest.fixture
def fake_redis(monkeypatch):
    """Replace api.core.redis_client.get_redis() with a fakeredis instance.

    The rate_limit / ai_cache / singleflight tests use it to isolate the upstream Upstash.
    """
    import fakeredis
    r = fakeredis.FakeStrictRedis(decode_responses=False)

    def _factory():
        return r

    monkeypatch.setattr('api.core.redis_client.get_redis', _factory)
    return r


# -- AI response templates per provider --------------------------------------

@pytest.fixture
def deepseek_chat_response():
    """Skeleton of a DeepSeek / standard Chat Completions response. `text` is substituted by each test."""
    def _build(text: str = '示例输出', tokens: int = 100):
        return {
            'id': 'chat-cmpl-test',
            'object': 'chat.completion',
            'choices': [
                {'index': 0, 'message': {'role': 'assistant', 'content': text}, 'finish_reason': 'stop'},
            ],
            'usage': {'prompt_tokens': 50, 'completion_tokens': 50, 'total_tokens': tokens},
        }
    return _build


@pytest.fixture
def deepseek_env(monkeypatch):
    """Inject the minimal env variables for the DeepSeek provider."""
    monkeypatch.setenv('AI_BASE_URL', 'https://api.deepseek.com/chat/completions')
    monkeypatch.setenv('AI_API_KEY', 'test-deepseek-key')
    monkeypatch.setenv('AI_MODEL', 'deepseek-v4-pro')


@pytest.fixture
def gpt5_mini_env(monkeypatch):
    """Minimal env variables for the Azure GPT-5.4-mini provider (the legacy Chat Completions path)."""
    monkeypatch.setenv(
        'GPT5MINI_BASE_URL',
        'https://aieltsai.openai.azure.com/openai/deployments/gpt-5.4-mini/'
        'chat/completions?api-version=2024-02-01',
    )
    monkeypatch.setenv('GPT5MINI_API_KEY', 'test-azure-key')
    monkeypatch.setenv('GPT5MINI_MODEL', 'gpt-5.4-mini')
