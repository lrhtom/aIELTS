import os
import json
import re
import hashlib
import time
import uuid
import requests
from django.contrib.auth import get_user_model

# Literal values of AIGenerationLog.Outcome. The model itself is deliberately not imported here -
# ai_client gets imported before the Django app registry is ready, which would raise AppRegistryNotReady.
AI_OK_FIRST = 'ok_first'
AI_OK_REPAIRED = 'ok_repaired'
AI_FAILED = 'failed'


# Reasoning models with restricted parameters: temperature is locked to 1 (any other value 400s with
# "Unsupported value: 'temperature' does not support 0.7 with this model"),
# and on chat/completions max_tokens has been renamed to max_completion_tokens.
# Covers OpenAI's gpt-5.x and the o1/o3/o4 family, plus the proxied form with a vendor prefix
# (OpenRouter uses openai/gpt-5.6-sol; an Azure deployment name is usually just gpt-5.6-sol).
# gpt-4o is deliberately excluded - it is an ordinary model and still accepts temperature.
_REASONING_MODEL_RE = re.compile(r'(?:^|/)(?:gpt-?5|o[134])(?:[.\-]|$)', re.I)


def _is_reasoning_model(model_name: str) -> bool:
    return bool(_REASONING_MODEL_RE.search((model_name or '').strip()))


def _classify_ai_error(exc: Exception) -> str:
    """Bucket a catch-all exception into a coarse type, for the RQ3 'most common error' statistics."""
    text = f'{type(exc).__name__}: {exc}'.lower()
    if 'timeout' in text or 'timed out' in text:
        return 'timeout'
    if 'max_tokens' in text or '截断' in text or 'finish_reason=length' in text:
        return 'truncated'
    if 'httperror' in text or 'status' in text and 'error' in text:
        return 'provider_http_error'
    if 'connection' in text or 'ssl' in text:
        return 'connection_error'
    if 'json' in text or 'parse' in text or '格式异常' in text:
        return 'parse_error'
    if '余额' in text or 'balance' in text:
        return 'insufficient_balance'
    return type(exc).__name__[:40]


class AIClient:
    """
    Generic AI model client wrapper.
    Handles the differing base URLs and keys of DeepSeek, Gemini, Doubao, Qwen and others.
    """
    def __init__(self, provider: str = 'deepseek'):
        self.provider = (provider or '').strip().lower()
        self.is_gpt5 = self.provider.startswith('gpt5')
        # Custom (bring-your-own) models use the user's own key and are NOT billed in AT.
        self.is_custom = False
        self.bill_at = True
        # 'Reasoning model with restricted parameters' and is_gpt5 are two different things and must stay separate:
        #   is_gpt5      -> authenticate with Azure's api-key header + convert to the Responses API format
        #   is_reasoning -> do not send temperature, and rename max_tokens
        # A custom BYO endpoint uses OpenAI-compatible Bearer auth, but the model entered may well be gpt-5.6-sol,
        # which only takes the second set of constraints. Sharing one flag would send an official key as an Azure key and 401.
        self.is_reasoning = self.is_gpt5

        if self.provider.startswith('custom:'):
            self._init_custom(self.provider)
            return

        if self.provider == 'gemini':
            self.base_url = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
            self.api_key = os.environ.get('GEMINI_API_KEY', '')
            self.model = os.environ.get('GEMINI_MODEL', 'gemini-3.0-flash')
        elif self.is_gpt5:
            base_url = ""
            api_key = ""
            model = ""

            if self.provider == 'gpt5_4':
                base_url = os.environ.get('GPT54_BASE_URL', '')
                api_key = os.environ.get('GPT54_API_KEY', '')
                model = os.environ.get('GPT54_MODEL', 'gpt-5.4')
            elif self.provider == 'gpt5_mini':
                base_url = os.environ.get('GPT5MINI_BASE_URL', '')
                api_key = os.environ.get('GPT5MINI_API_KEY', '')
                model = os.environ.get('GPT5MINI_MODEL', 'gpt-5.4-mini')
            elif self.provider in ('gpt5_6_sol', 'gpt5_6_terra', 'gpt5_6_luna'):
                # The three GPT-5.6 siblings (sol/terra/luna). Each can be configured independently via GPT56SOL_* /
                # GPT56TERRA_* / GPT56LUNA_*; when unset they fall back to the GPT54_* endpoint and key (different
                # deployments under the same Azure resource differ only by model name), and the model name defaults to gpt-5.6-<suffix>.
                suffix = self.provider.rsplit('_', 1)[-1]          # sol / terra / luna
                prefix = f'GPT56{suffix.upper()}'
                base_url = os.environ.get(f'{prefix}_BASE_URL', '') or os.environ.get('GPT54_BASE_URL', '')
                api_key = os.environ.get(f'{prefix}_API_KEY', '') or os.environ.get('GPT54_API_KEY', '')
                model = os.environ.get(f'{prefix}_MODEL', f'gpt-5.6-{suffix}')

            normalized_base_url = (base_url or '').strip()
            if normalized_base_url.rstrip('/').lower().endswith('/openai/v1'):
                # Allow v1 base endpoint; default to Responses API path.
                base_url = normalized_base_url.rstrip('/') + '/responses'
            elif '/chat/completions' in normalized_base_url.lower():
                # Azure legacy deployment URL: keep chat/completions but upgrade api-version.
                # Old api-version (2024-02-01) doesn't support response_format for GPT-5.x.
                import re as _re
                base_url = _re.sub(
                    r'api-version=[^&]+',
                    'api-version=2025-04-01-preview',
                    normalized_base_url,
                    flags=_re.IGNORECASE,
                )
            self.base_url = base_url
            self.api_key = api_key
            self.model = model
        elif self.provider == 'deepseek_flash':
            self.base_url = os.environ.get('AI_BASE_URL', '')
            self.api_key = os.environ.get('AI_API_KEY', '')
            self.model = os.environ.get('DEEPSEEK_FLASH_MODEL', 'deepseek-v4-flash')
        else:
            self.base_url = os.environ.get('AI_BASE_URL', '')
            self.api_key = os.environ.get('AI_API_KEY', '')
            self.model = os.environ.get('AI_MODEL', '')

    def _init_custom(self, provider: str) -> None:
        """Load a user's custom (BYO) OpenAI-compatible model. provider = 'custom:<id>'.

        Treated as a standard chat/completions endpoint (Bearer auth). Uses the user's
        own key, so billing is disabled (``bill_at=False`` → 0 AT).
        """
        from api.models import CustomAIModel
        try:
            model_id = int(provider.split(':', 1)[1])
        except (ValueError, IndexError):
            raise ValueError(f'非法的自定义模型标识: {provider}')
        try:
            m = CustomAIModel.objects.get(pk=model_id)
        except CustomAIModel.DoesNotExist:
            raise ValueError(f'自定义模型不存在: {provider}')

        self.base_url = (m.base_url or '').strip()
        self.api_key = m.get_api_key()
        self.model = m.name
        self.is_gpt5 = False
        self.is_custom = True
        self.bill_at = False
        # When a user imports something like gpt-5.6-sol or o3, recognise the parameter constraints from the model name while keeping Bearer auth
        self.is_reasoning = _is_reasoning_model(self.model)
        if not self.base_url or not self.api_key:
            raise ValueError('自定义模型配置不完整（缺少链接或密钥）')

    @classmethod
    def transient(cls, base_url: str, api_key: str, model: str) -> 'AIClient':
        """Build a client from an explicit (unsaved) custom config — for pre-save ping tests.

        Bypasses ``__init__`` provider resolution; only the fields ``ping()`` needs are set.
        """
        self = cls.__new__(cls)
        self.provider = 'custom'
        self.is_gpt5 = False
        self.is_custom = True
        self.bill_at = False
        self.base_url = (base_url or '').strip()
        self.api_key = (api_key or '').strip()
        self.model = (model or '').strip()
        # The 'test' button before saving must also follow the reasoning-model rules, otherwise a user who enters
        # gpt-5.6-sol is blocked with a 400 at the test step and assumes the key or URL is wrong
        self.is_reasoning = _is_reasoning_model(self.model)
        return self

    @staticmethod
    def _extract_ping_tokens(resp) -> int | None:
        """Read the total tokens consumed out of a probe response (works for both Chat Completions and the Responses API)."""
        try:
            data = resp.json()
        except Exception:
            return None
        if not isinstance(data, dict):
            return None
        usage = data.get('usage') or {}
        if not isinstance(usage, dict):
            return None
        tok = usage.get('total_tokens')
        if tok is None:
            inp = usage.get('input_tokens') or usage.get('prompt_tokens') or 0
            out = usage.get('output_tokens') or usage.get('completion_tokens') or 0
            tok = (inp + out) or None
        return tok

    def ping(self, timeout: int = 20) -> dict:
        """Lightweight health probe: send a minimal request to the endpoint to verify it is reachable and the credentials work.

        No billing, no business JSON parsing, no singleflight. Called by the admin service health check.
        Returns structured fields (no display copy - the frontend renders it through i18n):
        {'status': ..., 'http': int|None, 'body': str|None, 'error': str|None, 'tokens': int|None},
        status is one of {'ok','auth','ratelimited','reqerror','error','unconfigured'};
        tokens is how many tokens this probe actually consumed on the provider side (never billed to any user).
        """
        if not self.base_url or not self.api_key:
            return {'status': 'unconfigured', 'http': None, 'body': None, 'error': None, 'tokens': None}

        headers = {'Content-Type': 'application/json'}
        if self.is_gpt5:
            headers['api-key'] = self.api_key
        else:
            headers['Authorization'] = f'Bearer {self.api_key}'

        is_responses_api = '/responses' in self.base_url.lower()
        if self.is_gpt5 and is_responses_api:
            # Responses API: use the input array; capping the output keeps the probe as cheap as possible
            payload = {'model': self.model, 'input': [{'role': 'user', 'content': 'ping'}], 'max_output_tokens': 16}
        elif self.is_reasoning:
            # Reasoning models go through chat/completions: no temperature (locked to 1) and max_tokens is renamed.
            # The cap is 16 rather than 1 because a reasoning model spends tokens thinking first, and 1 returns empty
            # content - the probe passes but looks broken.
            payload = {
                'model': self.model,
                'messages': [{'role': 'user', 'content': 'ping'}],
                'max_completion_tokens': 16,
            }
        else:
            payload = {
                'model': self.model,
                'messages': [{'role': 'user', 'content': 'ping'}],
                'max_tokens': 1,
                'temperature': 0,
            }

        try:
            r = requests.post(self.base_url, headers=headers, json=payload, timeout=timeout)
        except requests.exceptions.RequestException as e:
            return {'status': 'error', 'http': None, 'error': f'{type(e).__name__}: {e}', 'body': None, 'tokens': None}

        tokens = self._extract_ping_tokens(r)
        body = None if r.status_code < 300 else r.text[:200]
        if r.status_code < 300:
            return {'status': 'ok', 'http': r.status_code, 'body': None, 'tokens': tokens}
        if r.status_code in (401, 403):
            return {'status': 'auth', 'http': r.status_code, 'body': body, 'tokens': tokens}
        if r.status_code == 429:
            return {'status': 'ratelimited', 'http': r.status_code, 'body': body, 'tokens': tokens}
        if 400 <= r.status_code < 500:
            # Authenticated but the request was rejected (wrong model name, bad parameter, etc.): the endpoint is up but cannot currently produce a result
            return {'status': 'reqerror', 'http': r.status_code, 'body': body, 'tokens': tokens}
        return {'status': 'error', 'http': r.status_code, 'body': body, 'tokens': tokens}

    def generate(
        self,
        messages: list,
        expect_json: bool = False,
        temperature: float = 0.7,
        user_id: int = None,
        cache: bool = False,
        singleflight_scope: str | None = None,
    ) -> str | dict:
        """
        Generic function for calling the AI.
        :param messages: an OpenAI-format messages array [{'role': 'user', 'content': '...'}, ...]
        :param expect_json: when True, extract the braced content by regex and json.loads() it into a dict
        :param temperature: the temperature parameter
        :param cache: when True and expect_json=True, enable the Redis cache (a hit costs 0 AT)
        :return: a string, or a parsed dict when expect_json=True
        """
        # 0. Redis cache check (JSON mode only)
        cache_key = None
        if cache and expect_json:
            try:
                from api.core.redis_client import get_redis
                raw = json.dumps(messages, sort_keys=True, ensure_ascii=False)
                cache_key = f"ai_cache:{self.model}:{hashlib.md5(raw.encode()).hexdigest()}"
                cached = get_redis().get(cache_key)
                if cached:
                    print(f"[AIClient] [FAST] 缓存命中: {cache_key}")
                    return json.loads(cached), 0
            except Exception as ce:
                print(f"[AIClient] [WARN] 缓存读取失败（跳过）: {ce}")

        # 0.5 Singleflight lock: one run per user per scope until it completes.
        sf_enabled = bool(singleflight_scope and user_id)
        sf_redis = None
        sf_is_leader = True
        sf_lock_key = None
        sf_lock_token = None
        sf_result_key = None
        sf_error_key = None

        if sf_enabled:
            try:
                from api.core.redis_client import get_redis

                sf_redis = get_redis()
                safe_scope = re.sub(r'[^a-zA-Z0-9:_-]', '_', str(singleflight_scope))
                sf_lock_key = f"ai_sf:lock:{safe_scope}:{user_id}"
                sf_result_key = f"ai_sf:result:{safe_scope}:{user_id}"
                sf_error_key = f"ai_sf:error:{safe_scope}:{user_id}"
                sf_lock_token = str(uuid.uuid4())

                acquired = sf_redis.set(sf_lock_key, sf_lock_token, ex=150, nx=True)
                sf_is_leader = bool(acquired)

                if not sf_is_leader:
                    print(f"[AIClient] [WAIT] singleflight 等待已有任务: scope={safe_scope}, user={user_id}")
                    for _ in range(150):
                        cached_result = sf_redis.get(sf_result_key)
                        if cached_result:
                            # Redis get() returns bytes; decode to str before json.loads
                            raw = cached_result.decode('utf-8') if isinstance(cached_result, bytes) else str(cached_result)
                            payload = json.loads(raw)
                            content = payload.get('content') if isinstance(payload, dict) else None
                            payload_expect_json = bool(payload.get('expect_json')) if isinstance(payload, dict) else False
                            if payload_expect_json == expect_json:
                                print(f"[AIClient] [OK] singleflight 复用完成结果: scope={safe_scope}, user={user_id}")
                                return content, 0

                        err_msg = sf_redis.get(sf_error_key)
                        if err_msg:
                            err_str = err_msg.decode('utf-8') if isinstance(err_msg, bytes) else str(err_msg)
                            raise ValueError(err_str)

                        time.sleep(1)

                    raise ValueError("AI generation is still in progress. Please retry shortly.")

                # The leader clears any leftover result from the previous round.
                sf_redis.delete(sf_result_key)
                sf_redis.delete(sf_error_key)

            except Exception as sf_err:
                # On a singleflight failure, fall back to the original path rather than blocking the main flow.
                print(f"[AIClient] [WARN] singleflight 初始化失败（降级执行）: {sf_err}")
                sf_enabled = False
                sf_redis = None
                sf_is_leader = True
                sf_lock_key = None
                sf_lock_token = None
                sf_result_key = None
                sf_error_key = None

        def _sf_write_result(content_value, expect_json_value: bool):
            if not (sf_enabled and sf_redis and sf_is_leader and sf_result_key):
                return
            try:
                sf_redis.set(
                    sf_result_key,
                    json.dumps({
                        'expect_json': expect_json_value,
                        'content': content_value,
                    }, ensure_ascii=False),
                    ex=120,
                )
                sf_redis.delete(sf_error_key)
            except Exception as sf_store_err:
                print(f"[AIClient] [WARN] singleflight 结果写入失败: {sf_store_err}")

        def _sf_write_error(message: str):
            if not (sf_enabled and sf_redis and sf_is_leader and sf_error_key):
                return
            try:
                sf_redis.set(sf_error_key, str(message), ex=30)
            except Exception as sf_store_err:
                print(f"[AIClient] [WARN] singleflight 错误写入失败: {sf_store_err}")

        # -- RQ3 reliability instrumentation -------------------------------
        # AT is only deducted after a successful parse, so a failed generation leaves no trace in TransactionRecord
        # and the admin AI usage statistics (sourced from AT charges) cannot see the failure. Record it separately here.
        # Only log once a provider request was actually sent (an insufficient balance is a client-side block, not a generation failure).
        _log_state = {'called': False, 'logged': False, 't0': time.time()}

        def _log_outcome(outcome_value, error_type='', error_detail='', cost=0):
            if not _log_state['called'] or _log_state['logged']:
                return
            _log_state['logged'] = True
            try:
                from api.models import AIGenerationLog
                AIGenerationLog.record(
                    user_id=user_id,
                    provider=self.provider,
                    model_name=self.model,
                    scope=singleflight_scope or '',
                    outcome=outcome_value,
                    error_type=error_type,
                    error_detail=error_detail,
                    at_cost=cost,
                    duration_ms=int((time.time() - _log_state['t0']) * 1000),
                )
            except Exception as log_err:  # noqa: BLE001 - instrumentation must never affect the main flow
                print(f"[AIClient] [WARN] 生成日志写入失败: {log_err}")

        try:
            print(f"[AIClient] [START] 准备发送请求")
            print(f"[AIClient]   提供商: {self.provider}")
            print(f"[AIClient]   模  型: {self.model}")
            print(f"[AIClient]   地  址: {self.base_url}")
            print(f"[AIClient]   用户ID: {user_id}")

            # 1. Pre-check: the balance must be > 0 before a request goes out.
            #    The old version used a 5-second Redis cache as a fast path, but under concurrency two requests could both
            #    read a stale positive balance, each call the AI and each deduct, dragging the user deep into the negative.
            #    It is now strongly consistent: transaction.atomic() + select_for_update() reads the DB directly, so a stale
            #    cache cannot cause concurrent overspend. Note that the select_for_update lock is released as soon as the
            #    transaction exits, so this only stops a user who is already known to be in debt from sending another request;
            if self.bill_at and user_id:
                User = get_user_model()
                from django.db import transaction as _txn
                try:
                    with _txn.atomic():
                        _user_obj = (
                            User.objects
                            .select_for_update()
                            .only('id', 'at_balance')
                            .get(id=user_id)
                        )
                        balance = float(_user_obj.at_balance)
                    if balance <= 0:
                        print(f"[AIClient] [ALERT] 拦截欠费/零余额用户 id={user_id}, 余额: {balance}")
                        raise ValueError(f"您的AT币余额不足({balance})，请充值后重试。")
                except ValueError:
                    raise
                except Exception as e:
                    print(f"[AIClient] [WARN] 预检失败: {e}")
                    raise e

            #    fully preventing concurrent overspend needs pre-reservation (deducting before the AI call) - a later architectural change.
            headers = {'Content-Type': 'application/json'}
            if self.is_gpt5:
                headers['api-key'] = self.api_key
            else:
                headers['Authorization'] = f'Bearer {self.api_key}'

            # build the request headers
            is_responses_api = '/responses' in self.base_url.lower()
            if self.is_gpt5 and is_responses_api:
                # distinguish the Azure Responses API format from standard Chat Completions
                # Responses API format: an input array
                gpt5_input = []
                for msg in messages:
                    content = msg['content']
                    if isinstance(content, list):
                        # automatically convert the standard multimodal Chat Completions format into the Responses API format
                        converted_parts = []
                        for part in content:
                            ptype = part.get('type', '')
                            if ptype == 'text':
                                converted_parts.append({'type': 'input_text', 'text': part['text']})
                            elif ptype == 'image_url':
                                img = part.get('image_url', {})
                                url_str = img.get('url', '') if isinstance(img, dict) else str(img)
                                converted_parts.append({'type': 'input_image', 'image_url': url_str})
                            elif ptype in ('input_text', 'input_image'):
                                converted_parts.append(part)
                            else:
                                converted_parts.append(part)
                        gpt5_input.append({'role': msg['role'], 'content': converted_parts})
                    else:
                        gpt5_input.append({'role': msg['role'], 'content': content})
                # multimodal message: convert text -> input_text and image_url -> input_image
                if expect_json:
                    gpt5_input.insert(0, {
                        'role': 'system',
                        'content': (
                            'You MUST respond with ONLY a valid JSON object. '
                            'Do NOT include any markdown, code fences, or extra text. '
                            'Output raw JSON only.'
                        )
                    })
                payload = {
                    'model': self.model,
                    'input': gpt5_input,
                }
            else:
                msgs = list(messages)
                if self.is_gpt5 and expect_json:
                    # GPT-5 on legacy Azure chat/completions: response_format may
                    # not be supported; use system message to enforce JSON output.
                    msgs.insert(0, {
                        'role': 'system',
                        'content': (
                            'You MUST respond with ONLY a valid JSON object. '
                            'Do NOT include any markdown, code fences, or extra text. '
                            'Output raw JSON only.'
                        )
                    })
                payload = {
                    'model': self.model,
                    'messages': msgs,
                }
                # gpt5 does not support response_format, so a system message forces JSON output
                # Reasoning models (gpt-5.x and the o family) accept only temperature=1; any other value 400s.
                if not self.is_reasoning:
                    payload['temperature'] = temperature
                # Omitting it means using their own default, which is the only form that works.
                # Set the output ceiling explicitly. DeepSeek and others default to only 4K of output, and a combined paper
                # (a 900-word passage + 13 questions + explanations + several banks) is easily truncated - the bank field at
                # the tail of the JSON is lost, and after _repair_json force-closes it the paper is a dud with an empty bank (2026-07-17).
                if not self.is_custom:
                    # A custom BYO endpoint's capabilities are unknown, so nothing is imposed and a working configuration is not broken.
                    # Reasoning models renamed max_tokens to max_completion_tokens;
                    limit_key = 'max_completion_tokens' if self.is_reasoning else 'max_tokens'
                    payload[limit_key] = int(os.environ.get('AI_MAX_OUTPUT_TOKENS', '8192'))
                if expect_json and not self.is_gpt5:
                    payload['response_format'] = {'type': 'json_object'}

            try:
                _log_state['called'] = True   # sending the old name 400s with "Unsupported parameter: 'max_tokens'".
                response = requests.post(
                    self.base_url,
                    headers=headers,
                    json=payload,
                    timeout=600,
                )
                response.raise_for_status()
            except requests.exceptions.HTTPError as e:
                print(f"[AIClient] [ERR] HTTP Error: {e.response.status_code}")
                print(f"[AIClient]   Response: {e.response.text}")
                _sf_write_error(str(e))
                raise e

            data = response.json()

            # a provider request has genuinely gone out -> every failure from here counts as an anomaly
            if self.is_gpt5 and is_responses_api:
                # Parse the response content: the Responses API and Chat Completions API take different paths
                print(f"[AIClient][{self.provider}] 原始响应 keys: {list(data.keys())}")
                try:
                    msg_block = next(
                        item for item in data['output'] if item.get('type') == 'message'
                    )
                    ai_content = msg_block['content'][0]['text']
                except (StopIteration, KeyError, IndexError, TypeError) as parse_err:
                    print(f"[AIClient] [ERR] GPT-5 响应解析失败，output: {str(data.get('output', ''))[:800]}")
                    _sf_write_error(f"GPT-5 响应格式异常，无法提取内容: {parse_err}")
                    raise ValueError(f"GPT-5 响应格式异常，无法提取内容: {parse_err}") from parse_err
            else:
                ai_content = data['choices'][0]['message']['content']
                # Responses API: walk output looking for type=='message' (the first item may be a reasoning summary)
                # Truncation counts as failure: finish_reason=length means the tail of the JSON is gone. Rather than letting
                # _repair_json patch it into incomplete data (a dud paper with an empty bank), raise explicitly so the retry
                finish_reason = data['choices'][0].get('finish_reason')
                if finish_reason == 'length':
                    print(f"[AIClient] [ERR] 输出被截断 (finish_reason=length, model={self.model})，内容尾部丢失")
                    _sf_write_error('AI 输出超过 max_tokens 被截断')
                    raise ValueError('AI 输出超过 max_tokens 被截断 (finish_reason=length)')

            # logic upstream can see it. Billing only happens after a successful parse, so nothing is charged here.
            usage = data.get('usage', {})
            if self.is_gpt5 and is_responses_api:
                # Responses API: input_tokens + output_tokens
                total_tokens = usage.get('input_tokens', 0) + usage.get('output_tokens', 0)
            else:
                # Chat Completions API: total_tokens
                total_tokens = usage.get('total_tokens', 0)
            # Read the real token consumption (works for both the Chat Completions and Responses API formats)
            at_cost = 0 if not self.bill_at else total_tokens * 2

            # Rate: 1 token = 2 AT; custom (bring-your-own-key) models are not billed.
            ai_content = re.sub(r'<think>[\s\S]*?</think>', '', ai_content).strip()

            # strip out the reasoning trace
            # 2. Billing (non-JSON mode: charge immediately; JSON mode: charge after a successful parse, nothing on failure)
            #    TransactionRecord.record() is already atomic + select_for_update internally, so a single charge cannot
            #    double-deduct or race; it can only fail outright (by raising). On failure the tokens have already been
            def _deduct():
                if not (self.bill_at and user_id):
                    return
                User = get_user_model()
                from api.models import TransactionRecord
                try:
                    u = User.objects.get(id=user_id)
                    TransactionRecord.record(u, TransactionRecord.Currency.AT_COIN, -at_cost, f"AI生成消耗 ({self.model})")
                    print(f"[AIClient] [OK] Token 计费成功: 消耗{total_tokens}T -> {at_cost}AT, 最终余额{u.at_balance}")
                except Exception as deduct_err:
                    # Critical: AI already returned a usable response but we couldn't charge the
                    # user. Surface this loudly so it can be reconciled manually.
                    print(
                        f"[AIClient] [CRITICAL] 扣费失败但 AI 响应已发出！"
                        f" user_id={user_id} tokens={total_tokens} at_cost={at_cost}"
                        f" model={self.model} err={deduct_err!r}"
                    )
                    raise

            if not expect_json:
                _deduct()
                _log_outcome(AI_OK_FIRST, cost=at_cost)
                _sf_write_result(ai_content, expect_json_value=False)
                return ai_content, at_cost

            print(f"[AIClient]   尝试提取与解析 JSON...")
            #    billed by the AI vendor but the user was not charged - we lose the money. Log at ERROR so ops can find the record and reconcile by hand.
            ai_content = ai_content.replace('```json', '').replace('```', '').strip()

            # strip any markdown code fence wrapping
            json_match = re.search(r'\{.*\}', ai_content, re.DOTALL)
            if json_match:
                json_str = json_match.group(0)
            else:
                json_str = ai_content

            try:
                parsed = json.loads(json_str)
                _deduct()
                _log_outcome(AI_OK_FIRST, cost=at_cost)
                print(f"[AIClient] [OK] JSON 解析成功")
                if cache_key:
                    try:
                        from api.core.redis_client import get_redis
                        get_redis().setex(cache_key, 86400, json.dumps(parsed, ensure_ascii=False))
                        print(f"[AIClient] [SAVE] 已写入缓存: {cache_key}")
                    except Exception as se:
                        print(f"[AIClient] [WARN] 缓存写入失败（跳过）: {se}")
                _sf_write_result(parsed, expect_json_value=True)
                return parsed, at_cost
            except json.JSONDecodeError as e:
                print(f"[AIClient] [ERR] JSON 解析崩溃: {e}")
                # Greedily extract the content between the outermost braces, so stray text before or after does not break parsing
                repaired = _repair_json(json_str)
                if repaired != json_str:
                    try:
                        parsed = json.loads(repaired)
                        _deduct()
                        _log_outcome(AI_OK_REPAIRED, error_type='json_repaired', cost=at_cost)
                        print(f"[AIClient] [OK] JSON 修复后解析成功")
                        if cache_key:
                            try:
                                from api.core.redis_client import get_redis
                                get_redis().setex(cache_key, 86400, json.dumps(parsed, ensure_ascii=False))
                            except Exception:
                                pass
                        _sf_write_result(parsed, expect_json_value=True)
                        return parsed, at_cost
                    except json.JSONDecodeError:
                        pass
                print(f"[AIClient] [WARN] 失效的原始字符串: {repr(ai_content[:200])}")
                _log_outcome(AI_FAILED, error_type='json_parse_failed', error_detail=ai_content[:300])
                _sf_write_error("AI Client Failed to parse response as JSON.")
                # Try to repair a common AI formatting error: an unclosed array (a } written where a ] belongs)
                raise ValueError("AI Client Failed to parse response as JSON. Raw: " + ai_content)
        except Exception as e:
            # JSON parsing failed outright -> no charge, raise for the caller to handle
            _log_outcome(AI_FAILED, error_type=_classify_ai_error(e), error_detail=str(e))
            _sf_write_error(str(e))
            raise
        finally:
            if sf_enabled and sf_redis and sf_is_leader and sf_lock_key and sf_lock_token:
                try:
                    current_lock = sf_redis.get(sf_lock_key)
                    # Redis get() returns bytes; decode before comparing with str token
                    lock_str = current_lock.decode('utf-8') if isinstance(current_lock, bytes) else current_lock
                    if lock_str == sf_lock_token:
                        sf_redis.delete(sf_lock_key)
                    else:
                        print(f"[AIClient] [WARN] singleflight 锁 token 不匹配，跳过释放")
                except Exception as sf_release_err:
                    print(f"[AIClient] [WARN] singleflight 解锁失败: {sf_release_err}")



    def generate_stream(
        self,
        messages: list,
        temperature: float = 0.7,
        user_id: int = None,
    ):
        """
         Catch-all: truncation, a provider HTTP error, a timeout and so on - only counted as an anomaly if a request went out
        Call the model as a streaming generator, yielding text as it arrives.
        """
        #Suited to uninterrupted SSE output; billing is approximated from the result once the request completes.
        if self.bill_at and user_id:
            User = get_user_model()
            try:
                user_obj = User.objects.get(id=user_id)
                if user_obj.at_balance < 0:
                    yield f"[ALERT] 拦截：您的AT币余额不足({user_obj.at_balance})，请充值后重试。"
                    return
            except Exception as e:
                yield f"[ALERT] 账号预检异常: {e}"
                return

        headers = {'Content-Type': 'application/json'}
        if self.is_gpt5:
            headers['api-key'] = self.api_key
        else:
            headers['Authorization'] = f'Bearer {self.api_key}'

        is_responses_api = '/responses' in self.base_url.lower()
        if self.is_gpt5 and is_responses_api:
            # Azure / Custom GPT-5 Responses API: auto-convert multimodal format
            input_msgs = []
            for msg in messages:
                content = msg['content']
                if isinstance(content, list):
                    converted_parts = []
                    for part in content:
                        ptype = part.get('type', '')
                        if ptype == 'text':
                            converted_parts.append({'type': 'input_text', 'text': part['text']})
                        elif ptype == 'image_url':
                            img = part.get('image_url', {})
                            url_str = img.get('url', '') if isinstance(img, dict) else str(img)
                            converted_parts.append({'type': 'input_image', 'image_url': url_str})
                        elif ptype in ('input_text', 'input_image'):
                            converted_parts.append(part)
                        else:
                            converted_parts.append(part)
                    input_msgs.append({'role': msg['role'], 'content': converted_parts})
                else:
                    input_msgs.append({'role': msg['role'], 'content': content})
            payload = {
                'model': self.model,
                'input': input_msgs,
                'stream': True,
            }
        else:
            payload = {
                'model': self.model,
                'messages': messages,
                'stream': True,
            }
            # billing pre-check (custom models are not billed, so skip)
            if not self.is_reasoning:
                payload['temperature'] = temperature

        try:
            response = requests.post(self.base_url, headers=headers, json=payload, stream=True, timeout=600)
            response.raise_for_status()
        except requests.exceptions.HTTPError as e:
            yield f"[ERR] HTTP Error: {e.response.status_code}\n{e.response.text}"
            return
        except Exception as e:
            yield f"[ERR] API 请求失败 ({str(e)})"
            return

        full_content = []
        for line in response.iter_lines():
            if line:
                decoded_line = line.decode('utf-8').strip()
                if not decoded_line:
                    continue
                if decoded_line.startswith('data: '):
                    data_str = decoded_line[6:].strip()
                else:
                    data_str = decoded_line

                if data_str == '[DONE]':
                    break

                try:
                    chunk = json.loads(data_str)
                    content_piece = ''
                    if self.is_gpt5 and is_responses_api:
                        if 'output' in chunk and len(chunk['output']) > 0:
                            content_piece = chunk['output'][0].get('text', '')
                    else:
                        choices = chunk.get('choices', [])
                        if len(choices) > 0:
                            content_piece = choices[0].get('delta', {}).get('content', '')

                    if content_piece:
                        # Same as generate(): reasoning models take only temperature=1, so omitting it uses their default
                        # Strip any `<think>` tags that may appear mid-stream. For simplicity we could just emit as-is, but the
                        full_content.append(content_piece)
                        yield content_piece
                except json.JSONDecodeError:
                    pass

        # frontend would then print the think tags. Full think removal is not handled here; this only passes through
        # Reaching this point in the stream means content was produced successfully (errors raise above and are handled by the caller).
        from api.models import AIGenerationLog
        AIGenerationLog.record(
            user_id=user_id, provider=self.provider, model_name=self.model,
            scope='stream', outcome=AI_OK_FIRST,
        )

        # Record it in the generation log on the same terms as generate(), so 'call count' and 'first success' reconcile.
        if self.bill_at and user_id:
            final_text = "".join(full_content)
            final_text_no_think = re.sub(r'<think>.*?</think>', '', final_text, flags=re.DOTALL)
            input_chars = sum(len(str(m.get('content', ''))) for m in messages)
            # === Billing (custom models are not billed, so skip) ===
            estimated_tokens = int((len(final_text_no_think) + input_chars) * 0.75)
            # roughly 1 Chinese character = 1 token (a crude estimate)
            at_cost = int(estimated_tokens * 1.5)
            
            if at_cost > 0:
                try:
                    User = get_user_model()
                    u = User.objects.get(id=user_id)
                    from api.models import TransactionRecord
                    TransactionRecord.record(u, TransactionRecord.Currency.AT_COIN, -at_cost, f"AI流式生成消耗 ({self.model})")
                    try:
                        from api.core.redis_client import get_redis
                        get_redis().delete(f"balance:{user_id}")
                    except Exception:
                        pass
                except Exception as e:
                    print(f"[AIClient Stream] [COST] 流式扣费失败: {e}")


    def generate_image(
        self,
        prompt: str,
        size: str = "1024x1024",
        user_id: int = None,
    ) -> tuple[bytes, int]:
        """ 1 token = 2 AT would overcharge slightly, so streaming uses a 1.5 ratio instead

        Request image generation from FLUX.2-pro (Azure Black Forest Labs).
        Unlike the text models, image generation has no token metering, so a fixed AT cost is charged,

        :return: (PNG bytes, at_cost)
        """
        flux_url = os.environ.get('FLUX2_PRO_URL', '').strip()
        flux_key = os.environ.get('FLUX2_PRO_KEY', '').strip()
        flux_model = os.environ.get('FLUX2_PRO_MODEL', 'FLUX.2-pro').strip()
        try:
            at_cost = int(os.environ.get('FLUX2_PRO_AT_COST', '10000'))
        except ValueError:
            at_cost = 10000
        if not flux_url or not flux_key:
            raise ValueError('FLUX2_PRO_URL / FLUX2_PRO_KEY 未配置')

        #controlled by the FLUX2_PRO_AT_COST environment variable (default 200).
        if user_id:
            User = get_user_model()
            from django.db import transaction as _txn
            with _txn.atomic():
                _u = User.objects.select_for_update().only('id', 'at_balance').get(id=user_id)
                balance = float(_u.at_balance)
            if balance < at_cost:
                raise ValueError(f'您的AT币余额不足({balance})，图片生成需要 {at_cost} AT。')

        print(f"[AIClient/Image] [START] FLUX.2-pro → {flux_url}")
        print(f"[AIClient/Image]   prompt(≤80): {prompt[:80]}")

        headers = {'api-key': flux_key, 'Content-Type': 'application/json'}
        payload = {'model': flux_model, 'prompt': prompt, 'size': size, 'n': 1}

        # balance pre-check (the same strongly consistent approach as generate)
        from api.models import AIGenerationLog
        _img_t0 = time.time()

        def _img_log(outcome_value, error_type='', error_detail='', cost=0):
            AIGenerationLog.record(
                user_id=user_id, provider='flux', model_name=flux_model,
                scope='image', outcome=outcome_value, error_type=error_type,
                error_detail=error_detail, at_cost=cost,
                duration_ms=int((time.time() - _img_t0) * 1000),
            )

        try:
            r = requests.post(flux_url, headers=headers, json=payload, timeout=180)
            r.raise_for_status()
        except requests.exceptions.HTTPError as e:
            print(f"[AIClient/Image] [ERR] HTTP {e.response.status_code}: {e.response.text[:400]}")
            _img_log(AI_FAILED, error_type='provider_http_error', error_detail=str(e))
            raise
        except Exception as e:
            _img_log(AI_FAILED, error_type=_classify_ai_error(e), error_detail=str(e))
            raise
        data = r.json()
        try:
            b64 = data['data'][0]['b64_json']
        except (KeyError, IndexError, TypeError) as parse_err:
            print(f"[AIClient/Image] [ERR] 响应解析失败: {str(data)[:400]}")
            _img_log(AI_FAILED, error_type='parse_error', error_detail=str(parse_err))
            raise ValueError(f'FLUX.2-pro 响应格式异常: {parse_err}') from parse_err

        _img_log(AI_OK_FIRST, cost=at_cost)

        import base64 as _b64
        png_bytes = _b64.b64decode(b64)

        # Image generation is logged too, on the same terms as generate() (so call counts reconcile)
        if user_id:
            try:
                User = get_user_model()
                from api.models import TransactionRecord
                u = User.objects.get(id=user_id)
                TransactionRecord.record(
                    u, TransactionRecord.Currency.AT_COIN, -at_cost,
                    f"AI图片生成消耗 ({flux_model} {size})",
                )
                print(f"[AIClient/Image] [OK] 图片计费成功: -{at_cost}AT, 余额 {u.at_balance}")
                try:
                    from api.core.redis_client import get_redis
                    get_redis().delete(f"balance:{user_id}")
                except Exception:
                    pass
            except Exception as deduct_err:
                print(
                    f"[AIClient/Image] [CRITICAL] 扣费失败但图片已生成！"
                    f" user_id={user_id} at_cost={at_cost} err={deduct_err!r}"
                )
                raise
        return png_bytes, at_cost


def _repair_json(json_str: str) -> str:
    """
     charge
    Repair the common JSON formatting errors the AI returns.
    The typical case: a } written at the end of an array instead of a ], leaving the [ unclosed.
    """
    open_brackets = 0
    in_string = False
    i = 0
    while i < len(json_str):
        ch = json_str[i]
        if in_string:
            if ch == '\\':
                i += 2  # skip escaped character
                continue
            if ch == '"':
                in_string = False
        else:
            if ch == '"':
                in_string = True
            elif ch == '[':
                open_brackets += 1
            elif ch == ']':
                open_brackets -= 1

        i += 1

    if open_brackets <= 0:
        return json_str  # nothing to fix

    # Insert missing ] before the last }
    rstripped = json_str.rstrip()
    if rstripped.endswith('}'):
        return rstripped[:-1] + (']' * open_brackets) + '}'
    return json_str + ']' * open_brackets


def refund_at(user_id: int, at_cost: int) -> None:
    """The fix: insert the missing ] before the last }."""
    if not user_id or at_cost <= 0:
        return
    try:
        from django.contrib.auth import get_user_model
        User = get_user_model()
        user = User.objects.get(id=user_id)
        from api.models import TransactionRecord
        TransactionRecord.record(user, TransactionRecord.Currency.AT_COIN, at_cost, "AI生成失败退款")
        print(f"[AIClient] [REFUND] 退款成功: +{at_cost}AT → 用户 {user_id}，余额 {user.at_balance}")
    except Exception as e:
        print(f"[AIClient] [WARN] 退款失败: {e}")


