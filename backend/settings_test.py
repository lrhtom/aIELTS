"""Test-only settings - the database exit point for the entire test suite.

**Why it exists**: `backend.settings` has DATABASES pointing at the Aiven production instance. If the tests
used it directly, pytest-django would `CREATE DATABASE test_defaultdb` on the production server and DROP it
afterwards - running DDL against production, which is unacceptable on both risk and latency.

So the tests always run on in-memory SQLite: fast, isolated by construction, and gone the moment the run ends,
so no mistake can ever reach production data. The cost is that MySQL-specific behaviour is not covered
(collations, utf8mb4 edge cases, InnoDB locking semantics); that is recorded under 'known limitations' in backend/tests/README.md.

Usage: pytest.ini already points DJANGO_SETTINGS_MODULE at this module, so plain `pytest` is enough.
"""
from .settings import *  # noqa: F401,F403

# -- Database: in-memory SQLite, never touches Aiven ------------------------
DATABASES = {
    'default': {
        'ENGINE': 'django.db.backends.sqlite3',
        'NAME': ':memory:',
        'TEST': {'NAME': ':memory:'},
    }
}

# -- Speed: the tests do not need PBKDF2's 600,000 iterations --------------
# Note: the TC-FR1 assertions that the password is hashed rather than plaintext still hold - MD5PasswordHasher
# also produces a hash string with an algorithm prefix. To assert PBKDF2 itself, a test must name the hasher explicitly.
PASSWORD_HASHERS = ['django.contrib.auth.hashers.MD5PasswordHasher']

# -- Every external dependency is disconnected ------------------------------
# Redis: rate limiting / AI cache / singleflight use an in-memory backend or the fakeredis fixture in tests
CACHES = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}}

# Email: nothing is really sent, it lands in locmem so tests can assert on mail.outbox
EMAIL_BACKEND = 'django.core.mail.backends.locmem.EmailBackend'

# media files go to a temp directory, so the repository is not polluted
import tempfile  # noqa: E402
MEDIA_ROOT = tempfile.mkdtemp(prefix='aielts-test-media-')

# the DEBUG toolchain is not needed during tests
DEBUG = False
