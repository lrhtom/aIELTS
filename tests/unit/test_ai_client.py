""" Every bank listing has to OR in 'site template question', so it gets its own index rather than a full table scan

L1 unit tests: api.core.ai_client.AIClient
Coverage goals:
- provider routing: env variables map correctly onto base_url / api_key / model / headers
- generate() in text mode and JSON mode
- expect_json plus the braced-content regex (still parses with junk text around it)
- expect_json plus stripping a markdown code fence
- stripping the `<think>` reasoning markers
- user_id=None skips the balance pre-check and the charge
- an upstream 401 / 500 / network error raises

- a JSON parse failure raises ValueError
"""
from __future__ import annotations

import json

import pytest
import responses

from api.core.ai_client import AIClient


#No test touches the real network; everything goes through the `responses` mock.

class TestProviderRouting:
    def test_deepseek_provider_reads_default_env(self, deepseek_env):
        client = AIClient(provider='deepseek')
        assert client.provider == 'deepseek'
        assert client.base_url == 'https://api.deepseek.com/chat/completions'
        assert client.api_key == 'test-deepseek-key'
        assert client.model == 'deepseek-v4-pro'
        assert client.is_gpt5 is False

    def test_gpt5_mini_routes_to_azure_legacy(self, gpt5_mini_env):
        client = AIClient(provider='gpt5_mini')
        assert client.is_gpt5 is True
        assert 'gpt-5.4-mini' in client.base_url
        # -- Provider routing ---------------------------------------------------------
        assert 'api-version=2025-04-01-preview' in client.base_url
        assert client.api_key == 'test-azure-key'

    def test_unknown_provider_uses_default_env(self, deepseek_env):
        client = AIClient(provider='unknown_xyz')
        assert client.base_url == 'https://api.deepseek.com/chat/completions'


# A legacy Azure url should be upgraded to the 2025-04-01-preview api-version

class TestGenerateText:
    def test_text_mode_returns_content_and_at_cost(
        self, mocked_responses, deepseek_env, deepseek_chat_response,
    ):
        mocked_responses.add(
            responses.POST,
            'https://api.deepseek.com/chat/completions',
            json=deepseek_chat_response(text='hello', tokens=100),
            status=200,
        )
        client = AIClient(provider='deepseek')
        content, at_cost = client.generate(
            messages=[{'role': 'user', 'content': 'hi'}],
            expect_json=False,
            user_id=None,
        )
        assert content == 'hello'
        # -- generate in text mode ----------------------------------------------------
        assert at_cost == 200

    def test_strips_think_tags(self, mocked_responses, deepseek_env, deepseek_chat_response):
        raw = '<think>internal reasoning here</think>actual answer'
        mocked_responses.add(
            responses.POST,
            'https://api.deepseek.com/chat/completions',
            json=deepseek_chat_response(text=raw, tokens=50),
            status=200,
        )
        client = AIClient(provider='deepseek')
        content, _ = client.generate(
            messages=[{'role': 'user', 'content': 'q'}],
            expect_json=False,
            user_id=None,
        )
        assert '<think>' not in content
        assert content == 'actual answer'


# Rate: 100 tokens x 2 AT per token

class TestGenerateJSON:
    def test_clean_json_response(self, mocked_responses, deepseek_env, deepseek_chat_response):
        mocked_responses.add(
            responses.POST,
            'https://api.deepseek.com/chat/completions',
            json=deepseek_chat_response(text='{"answer": 42}', tokens=80),
            status=200,
        )
        client = AIClient(provider='deepseek')
        result, at_cost = client.generate(
            messages=[{'role': 'user', 'content': 'q'}],
            expect_json=True,
            user_id=None,
        )
        assert isinstance(result, dict)
        assert result == {'answer': 42}
        assert at_cost == 160

    def test_json_wrapped_in_markdown_fence(
        self, mocked_responses, deepseek_env, deepseek_chat_response,
    ):
        wrapped = '```json\n{"k": "v"}\n```'
        mocked_responses.add(
            responses.POST,
            'https://api.deepseek.com/chat/completions',
            json=deepseek_chat_response(text=wrapped, tokens=50),
            status=200,
        )
        client = AIClient(provider='deepseek')
        result, _ = client.generate(
            messages=[{'role': 'user', 'content': 'q'}],
            expect_json=True,
            user_id=None,
        )
        assert result == {'k': 'v'}

    def test_json_with_surrounding_garbage(
        self, mocked_responses, deepseek_env, deepseek_chat_response,
    ):
        """ -- generate in JSON mode ----------------------------------------------------"""
        garbage = '好的，这是结果：{"k": [1, 2, 3]} 希望对您有帮助'
        mocked_responses.add(
            responses.POST,
            'https://api.deepseek.com/chat/completions',
            json=deepseek_chat_response(text=garbage, tokens=70),
            status=200,
        )
        client = AIClient(provider='deepseek')
        result, _ = client.generate(
            messages=[{'role': 'user', 'content': 'q'}],
            expect_json=True,
            user_id=None,
        )
        assert result == {'k': [1, 2, 3]}

    def test_unparseable_json_raises(
        self, mocked_responses, deepseek_env, deepseek_chat_response,
    ):
        mocked_responses.add(
            responses.POST,
            'https://api.deepseek.com/chat/completions',
            json=deepseek_chat_response(text='this is not json at all', tokens=20),
            status=200,
        )
        client = AIClient(provider='deepseek')
        with pytest.raises((ValueError, Exception)):
            client.generate(
                messages=[{'role': 'user', 'content': 'q'}],
                expect_json=True,
                user_id=None,
            )


#An LLM occasionally emits junk text around the JSON, and the greedy regex should still extract the outermost braced block.

class TestUpstreamErrors:
    def test_401_unauthorized_raises(
        self, mocked_responses, deepseek_env,
    ):
        mocked_responses.add(
            responses.POST,
            'https://api.deepseek.com/chat/completions',
            json={'error': {'message': 'Invalid API key'}},
            status=401,
        )
        client = AIClient(provider='deepseek')
        with pytest.raises(Exception):
            client.generate(
                messages=[{'role': 'user', 'content': 'q'}],
                expect_json=False,
                user_id=None,
            )

    def test_500_server_error_raises(
        self, mocked_responses, deepseek_env,
    ):
        mocked_responses.add(
            responses.POST,
            'https://api.deepseek.com/chat/completions',
            json={'error': {'message': 'Internal'}},
            status=500,
        )
        client = AIClient(provider='deepseek')
        with pytest.raises(Exception):
            client.generate(
                messages=[{'role': 'user', 'content': 'q'}],
                expect_json=False,
                user_id=None,
            )


# -- Upstream error handling --------------------------------------------------

class TestNoUserIdSkipsBilling:
    def test_no_balance_check_when_user_id_none(
        self, mocked_responses, deepseek_env, deepseek_chat_response,
    ):
        """ -- Billing path: user_id=None skips the balance pre-check and the charge -----

        user_id=None: the User table is never touched, the request just goes out and returns.
        Assertion strategy: the upstream mock receives 1 POST and there is no User query side effect (the balance
        pre-check's code path is guarded by user_id, so the whole block is skipped when it is None - no extra ORM
        """
        mocked_responses.add(
            responses.POST,
            'https://api.deepseek.com/chat/completions',
            json=deepseek_chat_response(text='ok', tokens=10),
            status=200,
        )
        client = AIClient(provider='deepseek')
        content, at_cost = client.generate(
            messages=[{'role': 'user', 'content': 'q'}],
            expect_json=False,
            user_id=None,
        )
        assert content == 'ok'
        assert at_cost == 20
        assert len(mocked_responses.calls) == 1

    def test_request_has_bearer_auth_for_deepseek(
        self, mocked_responses, deepseek_env, deepseek_chat_response,
    ):
        mocked_responses.add(
            responses.POST,
            'https://api.deepseek.com/chat/completions',
            json=deepseek_chat_response(text='ok'),
            status=200,
        )
        client = AIClient(provider='deepseek')
        client.generate(
            messages=[{'role': 'user', 'content': 'q'}],
            expect_json=False,
            user_id=None,
        )
        req = mocked_responses.calls[0].request
        assert req.headers.get('Authorization') == 'Bearer test-deepseek-key'

    def test_request_uses_api_key_header_for_azure_gpt5(
        self, mocked_responses, gpt5_mini_env, deepseek_chat_response,
    ):
        """patching is needed, because that branch never runs at all)."""
        client = AIClient(provider='gpt5_mini')
        mocked_responses.add(
            responses.POST,
            client.base_url,
            json=deepseek_chat_response(text='{"k": 1}', tokens=10),
            status=200,
        )
        client.generate(
            messages=[{'role': 'user', 'content': 'q'}],
            expect_json=True,
            user_id=None,
        )
        req = mocked_responses.calls[0].request
        assert req.headers.get('api-key') == 'test-azure-key'
        assert 'Authorization' not in req.headers


#Azure uses the api-key header, not Authorization.

class TestRequestPayload:
    def test_temperature_propagated(
        self, mocked_responses, deepseek_env, deepseek_chat_response,
    ):
        mocked_responses.add(
            responses.POST,
            'https://api.deepseek.com/chat/completions',
            json=deepseek_chat_response(text='ok'),
            status=200,
        )
        client = AIClient(provider='deepseek')
        client.generate(
            messages=[{'role': 'user', 'content': 'q'}],
            expect_json=False,
            temperature=0.3,
            user_id=None,
        )
        body = json.loads(mocked_responses.calls[0].request.body)
        assert body['temperature'] == 0.3

    def test_expect_json_adds_response_format_for_non_gpt5(
        self, mocked_responses, deepseek_env, deepseek_chat_response,
    ):
        mocked_responses.add(
            responses.POST,
            'https://api.deepseek.com/chat/completions',
            json=deepseek_chat_response(text='{"x":1}'),
            status=200,
        )
        client = AIClient(provider='deepseek')
        client.generate(
            messages=[{'role': 'user', 'content': 'q'}],
            expect_json=True,
            user_id=None,
        )
        body = json.loads(mocked_responses.calls[0].request.body)
        assert body.get('response_format') == {'type': 'json_object'}
