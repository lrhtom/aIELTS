"""L2 integration: deleting words keeps today's accounting honest.

Two cases, both raised on 2026-08-04:

1. deleting a word ALREADY STUDIED today
2. deleting a word NOT scheduled for today

Plus the one that was actually broken: `VocabFSRS.plan_id` is a plain integer,
not a foreign key, so nothing cascades. Both delete endpoints clean the card up
explicitly, but rows orphaned before that cleanup existed are still in the
database (338 of them in production on 2026-08-04). `_plan_dict` counted every
card with a matching plan_id, so those ghosts inflated today's progress and
could put a deleted word into the session preview — while PlanStartView, which
filters to words still in the plan, served a different set.
"""
from datetime import timedelta

import pytest
from django.utils import timezone

from api.models import LearningPlan, LearningPlanEntry, VocabFSRS

pytestmark = pytest.mark.integration

WORDS = ['alpha', 'bravo', 'charlie']
GOOD, EASY = 3, 4


@pytest.fixture
def session(auth_client):
    client, user = auth_client()
    plan = LearningPlan.objects.create(user=user, name='deletion probe', daily_count=3)
    for i, w in enumerate(WORDS):
        LearningPlanEntry.objects.create(plan=plan, word=w, zh=f'meaning-{i}')
    client.post(f'/api/plans/{plan.pk}/start/')      # materialise the cards
    return client, plan, user


def plan_meta(client, plan):
    """What the plan list/detail page shows."""
    r = client.get(f'/api/plans/{plan.pk}/')
    assert r.status_code == 200, r.content
    return r.json()['plan']


def review(client, plan, word, rating):
    r = client.post('/api/vocab/review',
                    {'word': word, 'rating': rating, 'plan_id': plan.pk,
                     'client_last_review': None}, format='json')
    assert r.status_code == 200, r.content


def entry_id(plan, word):
    return LearningPlanEntry.objects.get(plan=plan, word=word).pk


class TestDeletingAWordStudiedToday:
    def test_todays_count_drops_with_it(self, session):
        client, plan, _ = session
        review(client, plan, 'alpha', GOOD)
        review(client, plan, 'bravo', EASY)
        assert plan_meta(client, plan)['studied_today'] == 2

        client.delete(f'/api/plans/{plan.pk}/words/{entry_id(plan, "alpha")}/')

        # The word is gone from the plan, so it can no longer be one of the
        # plan's words finished today.
        assert plan_meta(client, plan)['studied_today'] == 1

    def test_its_card_is_removed_not_orphaned(self, session):
        client, plan, user = session
        review(client, plan, 'alpha', GOOD)
        client.delete(f'/api/plans/{plan.pk}/words/{entry_id(plan, "alpha")}/')

        assert not VocabFSRS.objects.filter(
            user=user, plan_id=plan.pk, word='alpha').exists()

    def test_the_freed_quota_is_offered_again(self, session):
        """Removing a finished word frees its slot, so today can take another."""
        client, plan, _ = session
        for w in WORDS:
            review(client, plan, w, GOOD)
        assert client.post(f'/api/plans/{plan.pk}/start/').json()['stats']['remaining_today'] == 0

        client.delete(f'/api/plans/{plan.pk}/words/{entry_id(plan, "alpha")}/')

        assert client.post(f'/api/plans/{plan.pk}/start/').json()['stats']['remaining_today'] == 1


class TestDeletingAWordNotStudiedToday:
    def test_todays_count_is_untouched(self, session):
        client, plan, _ = session
        review(client, plan, 'alpha', GOOD)
        assert plan_meta(client, plan)['studied_today'] == 1

        client.delete(f'/api/plans/{plan.pk}/words/{entry_id(plan, "charlie")}/')

        assert plan_meta(client, plan)['studied_today'] == 1

    def test_it_disappears_from_the_queue(self, session):
        client, plan, _ = session
        client.delete(f'/api/plans/{plan.pk}/words/{entry_id(plan, "charlie")}/')

        served = [c['word'] for c in client.post(f'/api/plans/{plan.pk}/start/').json()['cards']]
        assert 'charlie' not in served
        assert set(served) == {'alpha', 'bravo'}


class TestOrphanedCardsAreIgnored:
    """A card left behind by an older delete must not count or be served."""

    def test_a_ghost_reviewed_today_does_not_inflate_progress(self, session):
        client, plan, user = session
        review(client, plan, 'alpha', GOOD)

        # Simulate the historical leak: entry gone, card left behind. The card is
        # made to look genuinely finished today (reviewed today, next due beyond
        # today) so it WOULD be counted if it were not filtered out — otherwise
        # this test passes for the wrong reason.
        LearningPlanEntry.objects.get(plan=plan, word='bravo').delete()
        ghost = VocabFSRS.objects.get(user=user, plan_id=plan.pk, word='bravo')
        ghost.state = 2
        ghost.last_review = timezone.now()
        ghost.due = timezone.now() + timedelta(days=3)
        ghost.save(update_fields=['state', 'last_review', 'due'])

        assert plan_meta(client, plan)['studied_today'] == 1, 'the ghost must not be counted'

    def test_a_ghost_is_never_offered_for_study(self, session):
        client, plan, _ = session
        LearningPlanEntry.objects.get(plan=plan, word='bravo').delete()

        meta = plan_meta(client, plan)
        assert 'bravo' not in [w['word'] for w in meta.get('today_words', [])]
        served = [c['word'] for c in client.post(f'/api/plans/{plan.pk}/start/').json()['cards']]
        assert 'bravo' not in served

    def test_the_plan_page_and_the_study_page_agree(self, session):
        """The bug was these two disagreeing: the card counted ghosts, the
        session did not."""
        client, plan, _ = session
        LearningPlanEntry.objects.get(plan=plan, word='bravo').delete()

        from_meta = plan_meta(client, plan)['studied_today']
        from_start = client.post(f'/api/plans/{plan.pk}/start/').json()['stats']['studied_today']
        assert from_meta == from_start


class TestDeletingAWholePlan:
    def test_its_cards_go_too(self, session):
        client, plan, user = session
        review(client, plan, 'alpha', GOOD)
        client.delete(f'/api/plans/{plan.pk}/')

        assert not VocabFSRS.objects.filter(user=user, plan_id=plan.pk).exists()
