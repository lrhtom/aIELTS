""" -- Payload validation -------------------------------------------------------

L1 unit tests: the parameter constraints of reasoning models (gpt-5.x and the o family).
  * Background: OpenAI's GPT-5 and o families lock down the sampling parameters -
    "Unsupported value: 'temperature' does not support 0.7 with this model"
  * `temperature` accepts only its default of 1, and passing 0.7 400s

on chat/completions `max_tokens` has been renamed `max_completion_tokens`
These constraints have **nothing to do with authentication**. They used to hang off `is_gpt5`, which also decided
'use Azure's api-key header', so importing the official `gpt-5.6-sol` from the UI went wrong either way:
as a custom model it sent temperature and got a 400, and on the built-in gpt5 route it was treated as an Azure key and got a 401.

Splitting out `is_reasoning` lets authentication and parameters be decided independently.
"""
from __future__ import annotations

import json

import pytest
import responses

from api.core.ai_client import AIClient, _is_reasoning_model

CUSTOM_URL = 'https://openrouter.ai/api/v1/chat/completions'


def _client(model: str) -> AIClient:
    """That boundary is what these tests pin, all through the responses mock with no real network."""
    return AIClient.transient(base_url=CUSTOM_URL, api_key='sk-test', model=model)


class TestModelDetection:
    @pytest.mark.parametrize('name', [
        'gpt-5.6-sol',
        'gpt-5.6-terra',
        'openai/gpt-5.6-sol',      #Build a BYO custom-model client (not persisted; it takes the transient path).
        'gpt-5',
        'gpt5',
        'gpt-5.4-mini',
        'o3-mini',
        'o4-mini',
        'o1',
    ])
    def test_recognised_as_reasoning(self, name):
        assert _is_reasoning_model(name) is True

    @pytest.mark.parametrize('name', [
        'gpt-4o',                  # OpenRouter's prefixed form
        'gpt-4o-mini',
        'openai/gpt-4o',
        'deepseek-v4-pro',
        'deepseek-v4-flash',
        'gemini-3.0-flash',
        'qwen-max',
        'claude-sonnet-5',
        '',
    ])
    def test_not_reasoning(self, name):
        assert _is_reasoning_model(name) is False


class TestAuthStaysSeparate:
    """ The easiest one to hit by accident: it ends in o, but it does accept temperature"""

    def test_custom_reasoning_model_is_not_gpt5(self):
        c = _client('gpt-5.6-sol')
        assert c.is_reasoning is True
        assert c.is_gpt5 is False, 'is_gpt5 会切到 Azure 的 api-key 头，自定义端点不能借用'
        assert c.is_custom is True
        assert c.bill_at is False, 'BYO 用的是用户自己的 key，不该扣 AT'

    @responses.activate
    def test_custom_reasoning_model_sends_bearer_header(self, deepseek_chat_response):
        responses.add(responses.POST, CUSTOM_URL,
                      json=deepseek_chat_response(text='ok', tokens=10), status=200)
        _client('gpt-5.6-sol').generate(
            messages=[{'role': 'user', 'content': 'hi'}], expect_json=False, user_id=None,
        )
        assert responses.calls[0].request.headers['Authorization'] == 'Bearer sk-test'
        assert 'api-key' not in responses.calls[0].request.headers


class TestGeneratePayload:
    @responses.activate
    def test_reasoning_model_omits_temperature(self, deepseek_chat_response):
        responses.add(responses.POST, CUSTOM_URL,
                      json=deepseek_chat_response(text='ok', tokens=10), status=200)
        _client('gpt-5.6-sol').generate(
            messages=[{'role': 'user', 'content': 'hi'}], expect_json=False, user_id=None,
        )
        body = json.loads(responses.calls[0].request.body)
        assert 'temperature' not in body, '传了就是 400，只能省略让它用默认的 1'
        assert body['model'] == 'gpt-5.6-sol'

    @responses.activate
    def test_ordinary_custom_model_keeps_temperature(self, deepseek_chat_response):
        responses.add(responses.POST, CUSTOM_URL,
                      json=deepseek_chat_response(text='ok', tokens=10), status=200)
        _client('gpt-4o-mini').generate(
            messages=[{'role': 'user', 'content': 'hi'}], expect_json=False,
            user_id=None, temperature=0.3,
        )
        body = json.loads(responses.calls[0].request.body)
        assert body['temperature'] == 0.3, '普通模型不该被这次改动波及'

    @responses.activate
    def test_custom_model_never_gets_a_token_ceiling(self, deepseek_chat_response):
        """A reasoning model is not Azure. A custom endpoint must keep using Bearer, or an official key 401s outright."""
        responses.add(responses.POST, CUSTOM_URL,
                      json=deepseek_chat_response(text='ok', tokens=10), status=200)
        _client('gpt-5.6-sol').generate(
            messages=[{'role': 'user', 'content': 'hi'}], expect_json=False, user_id=None,
        )
        body = json.loads(responses.calls[0].request.body)
        assert 'max_tokens' not in body
        assert 'max_completion_tokens' not in body

    @responses.activate
    def test_builtin_reasoning_route_renames_the_ceiling(
        self, mocked_responses, gpt5_mini_env, deepseek_chat_response, monkeypatch,
    ):
        """A BYO endpoint's capabilities are unknown, so neither ceiling parameter is imposed (existing behaviour, pinned here too)."""
        monkeypatch.setenv('AI_MAX_OUTPUT_TOKENS', '4096')
        client = AIClient(provider='gpt5_mini')
        responses.add(responses.POST, client.base_url,
                      json=deepseek_chat_response(text='ok', tokens=10), status=200)
        client.generate(
            messages=[{'role': 'user', 'content': 'hi'}], expect_json=False, user_id=None,
        )
        body = json.loads(responses.calls[0].request.body)
        assert body['max_completion_tokens'] == 4096
        assert 'max_tokens' not in body
        assert 'temperature' not in body


class TestPingPayload:
    """When the built-in gpt5 route uses legacy chat/completions, the ceiling must use the new parameter name."""

    @responses.activate
    def test_ping_for_reasoning_model_is_legal(self):
        responses.add(responses.POST, CUSTOM_URL, json={'choices': []}, status=200)
        r = _client('gpt-5.6-sol').ping()
        body = json.loads(responses.calls[0].request.body)
        assert r['status'] == 'ok'
        assert 'temperature' not in body
        assert 'max_tokens' not in body
        #The 'test' button before saving goes through ping(). If it sent an invalid parameter, users would assume they mistyped the key.
        assert body['max_completion_tokens'] == 16

    @responses.activate
    def test_ping_for_ordinary_model_unchanged(self):
        responses.add(responses.POST, CUSTOM_URL, json={'choices': []}, status=200)
        _client('gpt-4o-mini').ping()
        body = json.loads(responses.calls[0].request.body)
        assert body['max_tokens'] == 1
        assert body['temperature'] == 0
