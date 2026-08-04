"""L1 unit tests: the pure decision logic of the single-device login policy (`SingleDeviceJWTAuthentication`).

Only the parts that **need no database** are tested here: comparing the token's `jwt_token_id` against the value
on the user row, the CSRF double-submit check, and the fallback when the cookie is missing. The real
registration and login HTTP flows live in `tests/integration/test_auth_flow.py` (covering TC-FR1-01 to TC-FR1-04).

Fake user objects are used instead of ORM instances to keep this layer free of DB and network -
`backend/conftest.py` automatically applies the `unit` marker to any test not marked integration.
"""
from __future__ import annotations

from types import SimpleNamespace

import pytest
from rest_framework.exceptions import AuthenticationFailed

from api.core import authentication as auth_mod
from api.core.authentication import (
    ACCESS_COOKIE_NAME,
    CSRF_COOKIE_NAME,
    CSRF_HEADER_NAME,
    SingleDeviceJWTAuthentication,
)


class _FakeRequest:
    """Minimal request stand-in: exposes only the three attributes authenticate() reads."""

    def __init__(self, *, method='GET', cookies=None, meta=None):
        self.method = method
        self.COOKIES = cookies or {}
        self.META = meta or {}


@pytest.fixture
def authn():
    return SingleDeviceJWTAuthentication()


# -- get_user: the single-device consistency check -----------------------------

class TestSingleDeviceTokenMatch:
    """The jwt_token_id inside the token must match the value on the user row, otherwise the session is treated as logged in elsewhere."""

    def _patch_super_get_user(self, monkeypatch, user):
        # bypass simplejwt's DB query and return the constructed user directly
        monkeypatch.setattr(
            'rest_framework_simplejwt.authentication.JWTAuthentication.get_user',
            lambda self, validated_token: user,
        )

    def test_matching_token_id_returns_user(self, authn, monkeypatch):
        user = SimpleNamespace(jwt_token_id='tok-abc')
        self._patch_super_get_user(monkeypatch, user)
        assert authn.get_user({'jwt_token_id': 'tok-abc'}) is user

    def test_mismatched_token_id_is_rejected(self, authn, monkeypatch):
        """The core assertion of TC-FR1-04: once a second device logs in, the first device's token is invalid immediately."""
        user = SimpleNamespace(jwt_token_id='tok-NEW')  # the value on the DB changed when the new device logged in
        self._patch_super_get_user(monkeypatch, user)
        with pytest.raises(AuthenticationFailed) as exc:
            authn.get_user({'jwt_token_id': 'tok-OLD'})  # the old device still holds the old value
        # simplejwt's AuthenticationFailed goes through DetailDictMixin: the code is not the exception's own
        # code but is placed into the detail dict, and ends up verbatim as the response body's `code` field -
        # which is exactly how the frontend distinguishes 'kicked out by another login' from an ordinary auth failure.
        assert exc.value.detail['code'] == 'token_invalidated'

    def test_token_without_token_id_is_rejected(self, authn, monkeypatch):
        """A token with no jwt_token_id (a hand-signed bare token, say) must not be let through."""
        self._patch_super_get_user(monkeypatch, SimpleNamespace(jwt_token_id='tok-abc'))
        with pytest.raises(AuthenticationFailed) as exc:
            authn.get_user({})
        # simplejwt's AuthenticationFailed goes through DetailDictMixin: the code is not the exception's own
        # code but is placed into the detail dict, and ends up verbatim as the response body's `code` field -
        # which is exactly how the frontend distinguishes 'kicked out by another login' from an ordinary auth failure.
        assert exc.value.detail['code'] == 'token_invalidated'

    def test_comparison_is_string_based(self, authn, monkeypatch):
        """A UUID object in the DB and a string in the token must still compare as equal (the implementation normalises with str())."""
        import uuid
        tok = uuid.uuid4()
        self._patch_super_get_user(monkeypatch, SimpleNamespace(jwt_token_id=tok))
        assert authn.get_user({'jwt_token_id': str(tok)}) is not None


# -- authenticate: the cookie channel plus CSRF double-submit -------------------

class TestCookieChannelAndCsrf:
    def _stub_validation(self, monkeypatch, authn, user):
        monkeypatch.setattr(authn, 'get_validated_token', lambda raw: {'jwt_token_id': 'x'})
        monkeypatch.setattr(authn, 'get_user', lambda vt: user)

    def test_no_cookie_falls_back_to_header_path(self, authn, monkeypatch):
        """With no access cookie it must fall back to the parent class's Authorization header parsing."""
        called = {}
        monkeypatch.setattr(
            'rest_framework_simplejwt.authentication.JWTAuthentication.authenticate',
            lambda self, request: called.setdefault('hit', True),
        )
        authn.authenticate(_FakeRequest(cookies={}))
        assert called.get('hit') is True

    def test_safe_method_skips_csrf(self, authn, monkeypatch):
        user = SimpleNamespace(jwt_token_id='x')
        self._stub_validation(monkeypatch, authn, user)
        req = _FakeRequest(method='GET', cookies={ACCESS_COOKIE_NAME: 'jwt'})
        assert authn.authenticate(req)[0] is user

    def test_unsafe_method_requires_matching_csrf(self, authn, monkeypatch):
        user = SimpleNamespace(jwt_token_id='x')
        self._stub_validation(monkeypatch, authn, user)
        req = _FakeRequest(
            method='POST',
            cookies={ACCESS_COOKIE_NAME: 'jwt', CSRF_COOKIE_NAME: 'csrf-1'},
            meta={CSRF_HEADER_NAME: 'csrf-1'},
        )
        assert authn.authenticate(req)[0] is user

    @pytest.mark.parametrize(
        'cookie_csrf, header_csrf',
        [
            ('csrf-1', 'csrf-2'),   # header and cookie disagree
            ('', 'csrf-2'),         # cookie missing
            ('csrf-1', ''),         # header missing
        ],
    )
    def test_unsafe_method_without_valid_csrf_is_anonymous(
        self, authn, monkeypatch, cookie_csrf, header_csrf
    ):
        """A failed CSRF check returns None (anonymous) rather than raising a 401 -
        so AllowAny endpoints such as /auth/login still work when the cookie goes stale, while protected endpoints
        are still stopped by IsAuthenticated."""
        self._stub_validation(monkeypatch, authn, SimpleNamespace(jwt_token_id='x'))
        req = _FakeRequest(
            method='POST',
            cookies={ACCESS_COOKIE_NAME: 'jwt', CSRF_COOKIE_NAME: cookie_csrf},
            meta={CSRF_HEADER_NAME: header_csrf},
        )
        assert authn.authenticate(req) is None

    def test_invalid_cookie_token_is_anonymous_not_401(self, authn, monkeypatch):
        """An expired or corrupted cookie means 'not authenticated', not a hard 401 - the browser attaches cookies automatically."""
        from rest_framework_simplejwt.exceptions import InvalidToken

        def _boom(raw):
            raise InvalidToken('expired')

        monkeypatch.setattr(authn, 'get_validated_token', _boom)
        req = _FakeRequest(cookies={ACCESS_COOKIE_NAME: 'stale'})
        assert authn.authenticate(req) is None


def test_safe_methods_are_the_read_only_verbs():
    """SAFE_METHODS decides which requests skip CSRF - a write must never slip into that set."""
    assert set(auth_mod.SAFE_METHODS) == {'GET', 'HEAD', 'OPTIONS'}
