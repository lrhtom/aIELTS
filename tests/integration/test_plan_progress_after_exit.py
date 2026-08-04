"""L2 integration: today's progress survives leaving the study page.

The reported symptom was "学习中途退出会不会数据丢失 / 进度不一致". Data was never
lost — every rating is POSTed as it happens. What broke was the count.

The study page graduates a card on any rating >= 3, but FSRS only sends a NEW
card straight to REVIEW when it is rated Easy; rated Good it lands in LEARNING
with a due of tomorrow midnight. `studied_today` required `state == 2`, so three
new words rated Good read 3/3 inside the session and 0/3 the moment the user
left — and since `carryover` only asked for `due > now`, the very same cards
were handed back the same day. Rating Good could never move today's progress
and the words returned forever.

This drives the real endpoints (review -> start) so the regression cannot come
back through either half of the fix.
"""
import pytest

from api.models import LearningPlan, LearningPlanEntry

pytestmark = pytest.mark.integration

WORDS = ['zenith', 'quagmire', 'lucid']

AGAIN, HARD, GOOD, EASY = 1, 2, 3, 4


@pytest.fixture
def session(auth_client):
    """(client, plan) for one authenticated learner with a 3-word, 3-a-day plan.

    auth_client is a factory and creates a user per call, so it must be invoked
    exactly once per test or the second call collides on the username.
    """
    client, user = auth_client()
    plan = LearningPlan.objects.create(user=user, name='exit probe', daily_count=3)
    for i, w in enumerate(WORDS):
        LearningPlanEntry.objects.create(plan=plan, word=w, zh=f'meaning-{i}')
    # Opening the plan is what materialises the entries into VocabFSRS cards;
    # reviewing before that 404s, exactly as it would for a real user.
    client.post(f'/api/plans/{plan.pk}/start/')
    return client, plan


def start(client, plan):
    """What the plan page asks for when the user opens/returns to it."""
    r = client.post(f'/api/plans/{plan.pk}/start/')
    assert r.status_code == 200, r.content
    return r.json()


def review(client, plan, word, rating):
    r = client.post(
        '/api/vocab/review',
        {'word': word, 'rating': rating, 'plan_id': plan.pk, 'client_last_review': None},
        format='json',
    )
    assert r.status_code == 200, r.content
    return r.json()


class TestGoodOnNewCards:
    def test_progress_holds_after_leaving(self, session):
        client, plan = session
        assert start(client, plan)['stats']['studied_today'] == 0

        for w in WORDS:
            review(client, plan, w, GOOD)

        # "Leaving" is just the next read of the plan — nothing is persisted
        # client-side, so this is exactly what the user comes back to.
        stats = start(client, plan)['stats']
        assert stats['studied_today'] == 3, 'session showed 3/3; returning must too'
        assert stats['remaining_today'] == 0

    def test_the_same_words_are_not_served_again_today(self, session):
        client, plan = session
        for w in WORDS:
            review(client, plan, w, GOOD)

        again = start(client, plan)
        assert again['stats']['carryover'] == 0
        assert again['cards'] == [], 'cards due tomorrow must not come back today'

    def test_a_partial_session_counts_only_what_was_done(self, session):
        """Exit after two of three words: progress is 2/3, one word still waiting."""
        client, plan = session
        for w in WORDS[:2]:
            review(client, plan, w, GOOD)

        data = start(client, plan)
        assert data['stats']['studied_today'] == 2
        assert data['stats']['remaining_today'] == 1
        assert [c['word'] for c in data['cards']] == [WORDS[2]]


class TestWhenAWordComesBack:
    """"Done for today" follows the schedule FSRS actually wrote, not the rating."""

    def test_again_on_a_new_card_is_scheduled_for_tomorrow_so_it_counts(self, session):
        """A NEW card rated Again goes to LEARNING due tomorrow midnight — FSRS's
        own schedule says it will not reappear today, so it counts toward today
        and must not be re-served. (Only a REVIEW card rated Again comes back in
        five minutes; that case is below.)"""
        client, plan = session
        review(client, plan, WORDS[0], AGAIN)

        data = start(client, plan)
        assert data['stats']['studied_today'] == 1
        assert WORDS[0] not in [c['word'] for c in data['cards']]

    def test_again_on_a_review_card_returns_in_five_minutes_and_does_not_count(self, session):
        """This is the real "comes back today" path: Review + Again -> RELEARNING
        due in 5 minutes. It must stay out of today's total and be re-served."""
        client, plan = session
        review(client, plan, WORDS[0], EASY)     # new -> REVIEW
        assert start(client, plan)['stats']['studied_today'] == 1

        review(client, plan, WORDS[0], AGAIN)    # REVIEW -> RELEARNING, +5 min

        data = start(client, plan)
        assert data['stats']['studied_today'] == 0, 'due again today, so not finished'
        assert data['stats']['carryover'] == 1
        assert WORDS[0] in [c['word'] for c in data['cards']]

    def test_easy_still_counts_as_done(self, session):
        client, plan = session
        review(client, plan, WORDS[0], EASY)

        data = start(client, plan)
        assert data['stats']['studied_today'] == 1
        assert WORDS[0] not in [c['word'] for c in data['cards']]


class TestNoDataLoss:
    def test_every_rating_is_already_persisted_when_the_user_leaves(self, session):
        """The session itself is never saved, so the ratings are the only record —
        they must be durable the moment they are submitted."""
        client, plan = session
        review(client, plan, WORDS[0], GOOD)
        review(client, plan, WORDS[1], EASY)

        from api.models import VocabFSRS
        saved = VocabFSRS.objects.filter(plan_id=plan.pk, word__in=WORDS[:2])
        assert saved.count() == 2
        for card in saved:
            assert card.last_review is not None
            assert card.reps >= 1
