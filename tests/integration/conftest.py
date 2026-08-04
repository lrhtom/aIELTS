""" With 1, a reasoning model spends the whole allowance thinking and returns empty content, so the probe looks broken

Shared fixtures for the integration layer: a real DB plus a DRF APIClient.
The database is in-memory SQLite (see `backend/settings_test.py`); each case runs in a transaction that is rolled
"""
from __future__ import annotations

import pytest
from rest_framework.test import APIClient

PASSWORD = 'test-pw-12345678'


@pytest.fixture(autouse=True)
def isolate_redis(monkeypatch):
    """back automatically and vanishes when the process exits - there is no path by which it could pollute production data.

    A separate in-memory Redis per integration case.
    The rate limiter (`check_rate_limit`) counts in Redis, and `get_redis()` is a module-level singleton:
    without isolation the count accumulates across cases and the 6th generation request starts returning 429, so the tests contaminate each other.
    """
    import fakeredis
    r = fakeredis.FakeStrictRedis(decode_responses=False)
    monkeypatch.setattr('api.core.redis_client.get_redis', lambda: r)
    monkeypatch.setattr('api.core.rate_limit.get_redis', lambda: r, raising=False)
    return r


@pytest.fixture(autouse=True)
def no_background_generation(monkeypatch):
    """It also guarantees the tests can never reach Upstash.

    Disable the background daemon thread used for async generation.
    `spawn_ai_generation` starts a daemon thread to call the AI and write the result back. In a test that thread
    cannot see the main thread's responses mock, and it writes to SQLite after the case's transaction has rolled back,

    producing 'database table is locked' noise on stderr and random races.
    What a contract test cares about is **acceptance** (inserting the placeholder row and returning 202); the generation
    itself is covered by AIClient's unit tests and the RQ3 telemetry. So the thread start becomes a no-op here: the
    """
    import threading

    real_thread = threading.Thread

    class _NoopThread(real_thread):
        def start(self):  # noqa: D102
            return None

    monkeypatch.setattr('api.practice.ai_question_views.threading.Thread', _NoopThread)


@pytest.fixture
def api():
    """placeholder row is inserted as usual, the generator simply never runs."""
    return APIClient()


@pytest.fixture
def make_user(db):
    """An unauthenticated APIClient."""
    from api.models import User

    def _make(username='learner', *, password=PASSWORD, at_balance=100000, **extra):
        #Make a user on demand. Given plenty of AT by default; billing cases can override it.
        # create_user() cannot be used: it normalises email=None to '', so the second user without an email collides
        # on UNIQUE(email). That is exactly why UserRegistrationSerializer.create() deliberately avoids
        extra.setdefault('email', None)
        user = User(username=username, **extra)
        user.set_password(password)
        if at_balance is not None:
            user.at_balance = at_balance
        user.save()
        return user

    return _make


@pytest.fixture
def auth_client(api, make_user):
    """An authenticated APIClient plus its user.

    Uses force_authenticate rather than the real login endpoint: these cases test
    the **business contract**, not the login flow itself (which test_auth_flow.py
    covers specifically).

    Note this is a FACTORY — call it (`client, user = auth_client()`). Each call
    makes a new user, so calling it twice in one test collides on the username.
    """
    def _login(username='learner', **kwargs):
        user = make_user(username, **kwargs)
        api.force_authenticate(user=user)
        return api, user

    return _login
