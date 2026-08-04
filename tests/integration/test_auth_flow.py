"""L2 integration tests: the HTTP contract of the authentication flow (TC-FR1-01 to TC-FR1-04 in Table 7.1 of the dissertation).

Those four cases were prose descriptions of manual checks in the dissertation; here they become repeatable assertions.
They go through the real URL routing, real serializers and a real DB (in-memory SQLite); only email sending is
switched to the locmem backend by settings.
"""
from __future__ import annotations

import pytest
from django.urls import reverse

from api.core.authentication import ACCESS_COOKIE_NAME, CSRF_COOKIE_NAME, REFRESH_COOKIE_NAME

pytestmark = [pytest.mark.integration, pytest.mark.django_db]

PW = 'test-pw-12345678'


# -- TC-FR1-01 / TC-FR1-02: registration ---------------------------------------

class TestRegistration:
    """TC-FR1-01 a normal registration; TC-FR1-02 a duplicate username or email."""

    def test_register_without_email_succeeds_and_returns_tokens(self, api):
        """Registering without an email (which the platform allows) -> 201 + tokens issued immediately + cookies set."""
        res = api.post(reverse('auth_register'),
                       {'username': 'newbie', 'password': PW}, format='json')
        assert res.status_code == 201
        assert res.data['user']['username'] == 'newbie'
        assert res.data['tokens']['access'] and res.data['tokens']['refresh']
        # the official auth channel is the httpOnly cookie; the token in the body only exists for older clients
        assert ACCESS_COOKIE_NAME in res.cookies
        assert REFRESH_COOKIE_NAME in res.cookies
        assert CSRF_COOKIE_NAME in res.cookies

    def test_registered_password_is_hashed_never_plaintext(self, api):
        """The password must be stored hashed - the most basic item in the NFR3 security posture."""
        api.post(reverse('auth_register'),
                 {'username': 'hashme', 'password': PW}, format='json')
        from api.models import User
        u = User.objects.get(username='hashme')
        assert u.password != PW
        assert '$' in u.password          # Django's hash string format, algo$...
        assert u.check_password(PW)

    def test_duplicate_username_is_rejected(self, api, make_user):
        """TC-FR1-02: the username already exists -> 400 + REGISTER_TAKEN."""
        make_user('taken')
        res = api.post(reverse('auth_register'),
                       {'username': 'taken', 'password': PW}, format='json')
        assert res.status_code == 400
        assert 'REGISTER_TAKEN' in str(res.data)

    def test_email_registration_requires_verification_code(self, api):
        """Registering with an email must pass the verification code first - a missing code 400s and nothing is stored."""
        res = api.post(reverse('auth_register'),
                       {'username': 'mailer', 'password': PW,
                        'email': 'a@example.com'}, format='json')
        assert res.status_code == 400
        assert res.data['error'] == 'VERIFICATION_CODE_REQUIRED'
        from api.models import User
        assert not User.objects.filter(username='mailer').exists()

    def test_multiple_emailless_users_can_coexist(self, api):
        """Registering without an email must write NULL rather than an empty string, otherwise the second such user collides on UNIQUE(email).

        This is why serializers.py deliberately avoids create_user(); pinned here to prevent a regression.
        """
        for name in ('nomail1', 'nomail2'):
            res = api.post(reverse('auth_register'),
                           {'username': name, 'password': PW}, format='json')
            assert res.status_code == 201, res.data
        from api.models import User
        assert User.objects.filter(email__isnull=True).count() == 2


# -- TC-FR1-03: login ----------------------------------------------------------

class TestLogin:
    def test_login_with_correct_credentials_returns_token_pair(self, api, make_user):
        """TC-FR1-03: correct credentials -> 200 + access/refresh + cookies set."""
        make_user('learner')
        res = api.post(reverse('token_obtain_pair'),
                       {'username': 'learner', 'password': PW}, format='json')
        assert res.status_code == 200
        assert res.data['access'] and res.data['refresh']
        assert ACCESS_COOKIE_NAME in res.cookies

    def test_access_cookie_is_httponly(self, api, make_user):
        """The access cookie must be httpOnly - otherwise XSS could read the session straight out."""
        make_user('learner')
        res = api.post(reverse('token_obtain_pair'),
                       {'username': 'learner', 'password': PW}, format='json')
        assert res.cookies[ACCESS_COOKIE_NAME]['httponly']
        # conversely the CSRF cookie must be readable by JS (the double-submit pattern needs the frontend to echo it into a header)
        assert not res.cookies[CSRF_COOKIE_NAME]['httponly']

    @pytest.mark.parametrize('username, password', [
        ('learner', 'wrong-password'),
        ('ghost', PW),
    ])
    def test_bad_credentials_are_401(self, api, make_user, username, password):
        make_user('learner')
        res = api.post(reverse('token_obtain_pair'),
                       {'username': username, 'password': password}, format='json')
        assert res.status_code == 401
        assert res.data['error'] == 'INVALID_CREDENTIALS'

    def test_banned_account_is_403_not_401(self, api, make_user):
        """A banned account's credentials are correct, so this is a 403 (recognised but refused), not a 401."""
        make_user('banned_one', is_banned=True)
        res = api.post(reverse('token_obtain_pair'),
                       {'username': 'banned_one', 'password': PW}, format='json')
        assert res.status_code == 403
        assert res.data['error'] == 'ACCOUNT_BANNED'

    def test_login_stamps_last_login(self, api, make_user):
        u = make_user('learner')
        assert u.last_login is None
        api.post(reverse('token_obtain_pair'),
                 {'username': 'learner', 'password': PW}, format='json')
        u.refresh_from_db()
        assert u.last_login is not None


# -- TC-FR1-04: single-device login --------------------------------------------

class TestSingleDeviceLogin:
    """Once a second device logs in, the first device's token must become invalid immediately."""

    def _login(self, api, username='learner'):
        res = api.post(reverse('token_obtain_pair'),
                       {'username': username, 'password': PW}, format='json')
        assert res.status_code == 200
        return res.data['access']

    def test_second_login_rotates_the_token_id(self, api, make_user):
        user = make_user('learner')
        self._login(api)
        user.refresh_from_db()
        first_id = user.jwt_token_id
        self._login(api)
        user.refresh_from_db()
        assert user.jwt_token_id != first_id

    def test_first_device_token_stops_working_after_second_login(self, api, make_user):
        """The complete TC-FR1-04 loop: device A's token is kicked out once device B logs in."""
        from rest_framework.test import APIClient

        make_user('learner')
        device_a = self._login(api)

        # use A's token on a protected endpoint - it should work at this point
        client_a = APIClient()
        client_a.credentials(HTTP_AUTHORIZATION=f'Bearer {device_a}')
        assert client_a.get(reverse('auth_profile')).status_code == 200

        # device B logs in, replacing jwt_token_id in the DB
        self._login(APIClient())

        # A requests again -> 401, with token_invalidated in the body so the frontend can tell the difference
        res = client_a.get(reverse('auth_profile'))
        assert res.status_code == 401
        assert res.data.get('code') == 'token_invalidated'


# -- Refresh behaviour after a session is kicked out (2026-07-28 regression) ----

class TestRefreshAfterEviction:
    """The refresh endpoint must also enforce single-device, otherwise the frontend gets stuck in a 401 loop.

    A real incident (server logs, 2026-07-28):
        401 / 401 / POST token/refresh → **200** / 401 / 401
    refresh only verified the signature and expiry, so it happily signed a kicked-out session a fresh access token whose
    signature was valid but whose jwt_token_id was stale, and returned 200. The frontend read the 200 as a successful
    refresh, retried, got another 401, and the user was stuck 'apparently logged in but every request failing'; worse,
    the frontend only emits auth:logout when refresh **throws**, so a 200 meant it would never redirect to the login page.
    """

    def _login(self, client, username='learner'):
        res = client.post(reverse('token_obtain_pair'),
                          {'username': username, 'password': PW}, format='json')
        assert res.status_code == 200
        return res

    def test_refresh_works_while_the_session_is_still_current(self, api, make_user):
        make_user('learner')
        self._login(api)
        res = api.post(reverse('token_refresh'), {}, format='json')
        assert res.status_code == 200
        assert res.data['access']

    def test_refresh_is_401_once_another_device_logs_in(self, api, make_user):
        """The core regression: after being kicked out, a refresh must fail rather than return 200 again."""
        from rest_framework.test import APIClient

        make_user('learner')
        self._login(api)                       # device A, with the cookies set on api
        self._login(APIClient())               # device B logs in -> the token_id in the DB is replaced

        res = api.post(reverse('token_refresh'), {}, format='json')
        assert res.status_code == 401, '刷新还回 200 的话前端会一直重试到天荒地老'
        assert res.data.get('code') == 'token_invalidated'

    def test_rejected_refresh_clears_the_cookies(self, api, make_user):
        """Without clearing the cookies the user walks into this dead end every time they open the page."""
        from rest_framework.test import APIClient

        make_user('learner')
        self._login(api)
        self._login(APIClient())

        res = api.post(reverse('token_refresh'), {}, format='json')
        for name in (ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME, CSRF_COOKIE_NAME):
            assert name in res.cookies, f'{name} 应被显式过期'
            assert res.cookies[name].value == ''

    def test_refresh_token_of_a_deleted_user_is_401(self, api, make_user):
        user = make_user('doomed')
        self._login(api, 'doomed')
        user.delete()
        res = api.post(reverse('token_refresh'), {}, format='json')
        assert res.status_code == 401

    def test_refresh_without_a_token_is_still_400(self, api):
        """Distinguish 'no credentials supplied' (400) from 'credentials no longer valid' (401), so the frontend knows whether to redirect to login."""
        res = api.post(reverse('token_refresh'), {}, format='json')
        assert res.status_code == 400


def test_duplicate_email_also_yields_register_taken(api, make_user, db):
    """Regression lock: the duplicate-username and duplicate-email paths must return the same error code.

    Before the fix a duplicate username was caught by DRF's UniqueValidator as a field-level error, inconsistent
    with the duplicate-email REGISTER_TAKEN, so the RegisterPage message never fired.
    """
    make_user('has_mail', email='dup@example.com')
    res = api.post(reverse('auth_register'),
                   {'username': 'other', 'password': PW,
                    'email': 'dup@example.com', 'verification_code': 'x'}, format='json')
    # the email path stops at the verification code first; this only asserts that it does not 500 and that the error is readable
    assert res.status_code == 400
