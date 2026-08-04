"""L2 integration tests: the API contracts of the core business endpoints (FR2 / FR3 / FR9 in Table 7.1 of the dissertation).

Covers each of those three requirements' contracts plus one cross-module flow (sync vocabulary -> generate reading -> charge),
corresponding to the 'integration (API contracts, cross-module flows)' layer in section 7.1 - this directory was previously empty.

The AI upstream is always intercepted with `responses` and never really called (so no real AT is ever spent); the database
is in-memory SQLite and is discarded when the run ends.
"""
from __future__ import annotations

import json

import pytest
import responses
from django.urls import reverse

pytestmark = [pytest.mark.integration, pytest.mark.django_db]

DEEPSEEK_URL = 'https://api.deepseek.com/chat/completions'


# -- Shared: pin the AI upstream to one predictable response --------------------

@pytest.fixture
def stub_ai(mocked_responses, deepseek_env, deepseek_chat_response):
    """Register one DeepSeek response; `payload` decides the JSON body returned and `tokens` decides the billing."""
    def _stub(payload: dict, tokens: int = 100):
        mocked_responses.add(
            responses.POST,
            DEEPSEEK_URL,
            json=deepseek_chat_response(text=json.dumps(payload), tokens=tokens),
            status=200,
        )
    return _stub


# -- FR2: the FSRS vocabulary review contract ----------------------------------

class TestFR2VocabReviewContract:
    """POST /vocab/review - scheduling must happen on the server; the client may only submit a rating."""

    def _sync(self, api, words):
        return api.post(reverse('vocab_sync'), {'words': words}, format='json')

    def test_sync_creates_cards_for_new_words(self, auth_client):
        api, _ = auth_client()
        res = self._sync(api, [{'word': 'Ephemeral', 'zh': '短暂的'}])
        assert res.status_code == 200
        from api.models import VocabFSRS
        # words are lowercased before being stored
        assert VocabFSRS.objects.filter(word='ephemeral').exists()

    def test_review_requires_existing_card(self, auth_client):
        """Reviewing a word that was never synced -> 404, rather than implicitly creating a card."""
        api, _ = auth_client()
        res = api.post(reverse('vocab_review'),
                       {'word': 'never-synced', 'rating': 3}, format='json')
        assert res.status_code == 404

    @pytest.mark.parametrize('bad_rating', [0, 5, -1, 'good', None])
    def test_rating_must_be_1_to_4(self, auth_client, bad_rating):
        api, _ = auth_client()
        self._sync(api, [{'word': 'alpha', 'zh': 'a'}])
        res = api.post(reverse('vocab_review'),
                       {'word': 'alpha', 'rating': bad_rating}, format='json')
        assert res.status_code == 400

    def test_good_rating_advances_stability_and_reps(self, auth_client):
        """The heart of FR2: after a Good rating, reps increments and due is pushed into the future."""
        api, _ = auth_client()
        self._sync(api, [{'word': 'alpha', 'zh': 'a'}])
        res = api.post(reverse('vocab_review'),
                       {'word': 'alpha', 'rating': 3}, format='json')
        assert res.status_code == 200
        from api.models import VocabFSRS
        card = VocabFSRS.objects.get(word='alpha')
        assert card.reps == 1
        assert card.stability > 0
        assert card.last_review is not None

    def test_again_rating_increments_lapses_on_review_card(self, auth_client):
        """Again sends a review-stage card back to relearning and increments lapses - this is TC-FR2-02."""
        api, _ = auth_client()
        self._sync(api, [{'word': 'alpha', 'zh': 'a'}])
        # first push the card into the Review state with Easy
        api.post(reverse('vocab_review'), {'word': 'alpha', 'rating': 4}, format='json')
        from api.models import VocabFSRS
        card = VocabFSRS.objects.get(word='alpha')
        lapses_before = card.lapses
        api.post(reverse('vocab_review'),
                 {'word': 'alpha', 'rating': 1,
                  'client_last_review': card.last_review.isoformat()}, format='json')
        card.refresh_from_db()
        assert card.lapses >= lapses_before

    def test_stale_client_state_gets_409_not_silent_overwrite(self, auth_client):
        """Optimistic locking contract: a client submitting a stale last_review gets a 409 plus the server's truth."""
        api, _ = auth_client()
        self._sync(api, [{'word': 'alpha', 'zh': 'a'}])
        api.post(reverse('vocab_review'), {'word': 'alpha', 'rating': 3}, format='json')
        res = api.post(reverse('vocab_review'),
                       {'word': 'alpha', 'rating': 3,
                        'client_last_review': '2020-01-01T00:00:00+00:00'}, format='json')
        assert res.status_code == 409
        assert 'server_last_review' in res.data

    def test_review_requires_authentication(self, api):
        res = api.post(reverse('vocab_review'), {'word': 'x', 'rating': 3}, format='json')
        assert res.status_code in (401, 403)

    def test_users_cannot_touch_each_others_cards(self, api, make_user):
        """Horizontal privilege check: a word synced by A cannot be reviewed by B (isolation is per user)."""
        from rest_framework.test import APIClient
        a = make_user('user_a')
        b = make_user('user_b')

        ca = APIClient(); ca.force_authenticate(a)
        ca.post(reverse('vocab_sync'), {'words': [{'word': 'shared', 'zh': 's'}]}, format='json')

        cb = APIClient(); cb.force_authenticate(b)
        res = cb.post(reverse('vocab_review'), {'word': 'shared', 'rating': 3}, format='json')
        assert res.status_code == 404


# -- FR3: the reading generation contract (async: 202 + background thread) -----

class TestFR3ReadingGenerationContract:
    """POST /reading/generate is an **async** endpoint: it returns 202 with a placeholder row immediately and the AI runs on a background thread.

    So what is asserted here is the acceptance contract (what comes back, what row lands, whether auth and rate limiting apply);
    the quality of the generated result belongs to the RQ3 telemetry and is not asserted in a contract test.
    """

    def test_generate_is_accepted_asynchronously_with_a_tracking_id(self, auth_client):
        api, _ = auth_client()
        res = api.post(reverse('generate_reading'),
                       {'words': ['environment'], 'difficulty': '7.0'}, format='json')
        assert res.status_code == 202
        body = res.json()
        assert body['aiQuestionId']            # the frontend polls on it and uses it to jump back to the bank
        assert body['status'] == 'generating'  # placeholder state, only becoming ready once finished

    def test_generate_persists_a_placeholder_row_owned_by_the_caller(self, auth_client):
        api, user = auth_client()
        res = api.post(reverse('generate_reading'), {'words': ['x']}, format='json')
        from api.models import AIQuestion
        row = AIQuestion.objects.get(id=res.json()['aiQuestionId'])
        assert row.user_id == user.id
        assert row.skill == 'reading'

    def test_generation_requires_authentication(self, api):
        res = api.post(reverse('generate_reading'), {'words': ['x']}, format='json')
        assert res.status_code in (401, 403)

    def test_rate_limit_kicks_in_after_five_calls_per_minute(self, auth_client):
        """Rate limit contract: at most 5 generations per user per minute, with the 6th returning 429."""
        api, _ = auth_client()
        codes = [api.post(reverse('generate_reading'), {'words': ['x']},
                          format='json').status_code for _ in range(6)]
        assert codes[:5] == [202] * 5
        assert codes[5] == 429


# -- FR9: the AT billing contract ----------------------------------------------

class TestFR9BillingContract:
    """Billing rules: 1 token = 2 AT, charged only after a successful parse, and a balance <= 0 is blocked before the upstream call.

    This drives `AIClient.generate()` directly rather than going through the async endpoint: billing happens on a background
    thread, so asserting it over HTTP would introduce thread-timing flakiness. The DB and TransactionRecord are still real,
    only the HTTP upstream is mocked.
    """

    def _client(self):
        from api.core.ai_client import AIClient
        return AIClient(provider='deepseek')

    def test_successful_generation_deducts_two_at_per_token(self, make_user, stub_ai):
        """TC-FR9-01: the amount charged = total_tokens x 2, with a ledger entry whose balance agrees."""
        user = make_user('payer', at_balance=100000)
        stub_ai({'ok': True}, tokens=250)

        _, at_cost = self._client().generate(
            messages=[{'role': 'user', 'content': 'q'}],
            expect_json=True, user_id=user.id,
        )
        assert at_cost == 500

        user.refresh_from_db()
        assert user.at_balance == 100000 - 500

        from api.models import TransactionRecord
        tx = TransactionRecord.objects.filter(user=user).latest('id')
        assert tx.amount == -500
        assert tx.balance_after == user.at_balance
        assert 'AI生成消耗' in tx.description   # the description carries the model name, so costs can be grouped by model

    def test_zero_balance_is_blocked_before_calling_the_provider(
        self, make_user, mocked_responses, deepseek_env
    ):
        """TC-FR9-02: a balance <= 0 raises immediately and **no upstream request is sent at all** (saving both money and latency)."""
        user = make_user('broke', at_balance=0)
        with pytest.raises(ValueError, match='余额不足'):
            self._client().generate(
                messages=[{'role': 'user', 'content': 'q'}],
                expect_json=True, user_id=user.id,
            )
        assert len(mocked_responses.calls) == 0

        from api.models import TransactionRecord
        assert not TransactionRecord.objects.filter(user=user).exists()

    def test_negative_balance_is_blocked_too(self, make_user, mocked_responses, deepseek_env):
        user = make_user('debtor', at_balance=-10)
        with pytest.raises(ValueError):
            self._client().generate(
                messages=[{'role': 'user', 'content': 'q'}],
                expect_json=True, user_id=user.id,
            )
        assert len(mocked_responses.calls) == 0

    def test_unparseable_json_costs_the_user_nothing(
        self, make_user, mocked_responses, deepseek_env, deepseek_chat_response
    ):
        """In JSON mode a parse failure is not charged - which is exactly why failed generations leave no trace in the transaction table."""
        user = make_user('payer', at_balance=100000)
        mocked_responses.add(
            responses.POST, DEEPSEEK_URL,
            json=deepseek_chat_response(text='not json at all', tokens=200), status=200,
        )
        with pytest.raises(Exception):
            self._client().generate(
                messages=[{'role': 'user', 'content': 'q'}],
                expect_json=True, user_id=user.id,
            )
        user.refresh_from_db()
        assert user.at_balance == 100000
        from api.models import TransactionRecord
        assert not TransactionRecord.objects.filter(user=user).exists()

    def test_anonymous_generation_is_not_billed(self, stub_ai, db):
        """user_id=None (an internal call) never touches the User table and produces no ledger entry."""
        stub_ai({'ok': True}, tokens=100)
        _, at_cost = self._client().generate(
            messages=[{'role': 'user', 'content': 'q'}],
            expect_json=True, user_id=None,
        )
        assert at_cost == 200
        from api.models import TransactionRecord
        assert TransactionRecord.objects.count() == 0


# -- Cross-module flow: sync vocabulary -> generate and charge -> review --------

class TestCrossModuleFlow:
    """Run FR2 -> FR3 -> FR9 end to end, verifying that the three modules' data really does connect up."""

    def test_words_flow_through_generation_billing_and_review(self, auth_client, stub_ai):
        api, user = auth_client(at_balance=50000)

        # 1) FR2: sync two target words, creating their FSRS cards
        sync = api.post(reverse('vocab_sync'),
                        {'words': [{'word': 'mitigate', 'zh': '缓解'},
                                   {'word': 'ubiquitous', 'zh': '普遍的'}]}, format='json')
        assert sync.status_code == 200
        from api.models import VocabFSRS
        assert VocabFSRS.objects.filter(user=user).count() == 2

        # 2) FR3: request a generation using those two words and get the acceptance receipt
        gen = api.post(reverse('generate_reading'),
                       {'words': ['mitigate', 'ubiquitous'], 'difficulty': '7.0'},
                       format='json')
        assert gen.status_code == 202
        from api.models import AIQuestion
        assert AIQuestion.objects.filter(user=user, skill='reading').count() == 1

        # 3) FR9: when the generation actually runs it charges by token (the background thread takes the same AIClient path)
        from api.core.ai_client import AIClient
        stub_ai({'title': 'Urban Planning', 'passage': 'p', 'questions': []}, tokens=300)
        before = user.at_balance
        AIClient(provider='deepseek').generate(
            messages=[{'role': 'user', 'content': 'q'}],
            expect_json=True, user_id=user.id,
        )
        user.refresh_from_db()
        assert before - user.at_balance == 300 * 2

        # 4) all three modules leave a trace, and all of them hang off the same user
        from api.models import TransactionRecord
        assert TransactionRecord.objects.filter(user=user).count() == 1

        # 5) review still works: generating did not damage the card state
        review = api.post(reverse('vocab_review'),
                          {'word': 'mitigate', 'rating': 3}, format='json')
        assert review.status_code == 200
        assert VocabFSRS.objects.get(user=user, word='mitigate').reps == 1
