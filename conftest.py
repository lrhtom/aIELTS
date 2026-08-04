"""Root-level conftest.

- Django settings are handled by pytest.ini's DJANGO_SETTINGS_MODULE (pytest-django takes over).
- Fixture definitions live in tests/conftest.py; this file holds only the global policy.
- Any test not marked @pytest.mark.live_ai is forbidden from really calling the AI or Redis upstream.
"""
import pytest


def pytest_collection_modifyitems(config, items):
    """A test without live_ai that accidentally imports `requests` and fires a real request is caught by the
    `mocked_responses` fixture, which tests/conftest.py force-activates."""
    for item in items:
        if 'live_ai' not in item.keywords and 'integration' not in item.keywords:
            item.add_marker(pytest.mark.unit)
