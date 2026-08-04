"""L1 unit tests: today's study plan is cut by the card's NEXT DUE, not its state.

The bug these pin (found 2026-08-03, reproduced against a real plan):

The study page graduates a card on any rating >= 3, but FSRS only sends a NEW
card straight to REVIEW when it is rated Easy. Rated Good it goes to LEARNING
with a due of tomorrow midnight. `studied_today` used to require `state == 2`,
so three new words rated Good showed 3/3 inside the session and 0/3 the moment
the user left; and because `carryover` only asked for `due > now`, those same
three cards were handed straight back the same day. Rating Good could never
advance today's progress and the words kept coming back forever.

The fix compares against the end of the day, which settles both halves:
a card due tomorrow is done for today whatever its state, and a card due in
five minutes (Review + Again) is not done and correctly returns.
"""
from datetime import timedelta

import pytest
from django.utils import timezone

from api.vocab.learning_plan_views import _build_today_summary, _USER_TZ

NEW, LEARNING, REVIEW, RELEARNING = 0, 1, 2, 3


class FakeCard:
    """Only the fields _build_today_summary reads — no DB needed."""

    def __init__(self, word, state, due, last_review):
        self.word = word
        self.state = state
        self.due = due
        self.last_review = last_review


class FakePlan:
    def __init__(self, daily_count):
        self.daily_count = daily_count


@pytest.fixture
def clock():
    """(now, later_today, tomorrow_midnight).

    `_build_today_summary` reads `timezone.now()` itself, so the anchor has to
    be the real clock — a fabricated "10:00" would sit in the past and turn
    every carryover card into an overdue one. `later_today` is placed halfway
    between now and midnight so it is always in the future AND always still
    today, whatever time the suite happens to run.
    """
    now = timezone.now()
    local_midnight = now.astimezone(_USER_TZ).replace(
        hour=0, minute=0, second=0, microsecond=0
    )
    tomorrow = local_midnight + timedelta(days=1)
    if tomorrow - now < timedelta(minutes=2):
        pytest.skip('within two minutes of midnight; the day boundary is ambiguous')
    later_today = now + (tomorrow - now) / 2
    return now, later_today, tomorrow


def summarise(daily_count, cards):
    return _build_today_summary(FakePlan(daily_count), cards)


class TestGoodOnANewCardCountsAsDone:
    """The exact reported scenario: three new words, all rated Good."""

    def test_counts_toward_today_even_though_state_is_learning(self, clock):
        now, _later, tomorrow = clock
        cards = [FakeCard(w, LEARNING, tomorrow, now) for w in ('a', 'b', 'c')]
        _, _, stats = summarise(3, cards)
        assert stats['studied_today'] == 3
        assert stats['remaining_today'] == 0

    def test_those_cards_are_not_handed_back_the_same_day(self, clock):
        now, _later, tomorrow = clock
        cards = [FakeCard(w, LEARNING, tomorrow, now) for w in ('a', 'b', 'c')]
        _, session, stats = summarise(3, cards)
        assert stats['carryover'] == 0
        assert session == []

    def test_the_session_and_the_plan_page_now_agree(self, clock):
        """3/3 in the session must still read 3/3 after leaving and returning."""
        now, _later, tomorrow = clock
        cards = [FakeCard(w, LEARNING, tomorrow, now) for w in ('a', 'b', 'c')]
        studied, _, stats = summarise(3, cards)
        assert len(studied) == stats['studied_today'] == 3


class TestCardsThatReallyDoComeBackToday:
    """A learning step landing later today must still be re-served."""

    def test_a_relearning_step_landing_later_today_comes_back(self, clock):
        now, later_today, _tomorrow = clock
        card = FakeCard('x', RELEARNING, later_today, now)
        _, session, stats = summarise(10, [card])
        assert stats['carryover'] == 1
        assert stats['studied_today'] == 0, 'not finished — it is due again today'
        assert session == [card]

    def test_a_card_already_overdue_is_due_not_carryover(self, clock):
        now, later_today, _tomorrow = clock
        card = FakeCard('x', REVIEW, now - timedelta(minutes=1), now - timedelta(days=3))
        _, session, stats = summarise(10, [card])
        assert stats['due'] == 1
        assert session == [card]


class TestUnaffectedCases:
    def test_easy_on_a_new_card_still_counts(self, clock):
        now, later_today, _tomorrow = clock
        card = FakeCard('x', REVIEW, now + timedelta(days=15), now)
        _, _, stats = summarise(3, [card])
        assert stats['studied_today'] == 1

    def test_an_untouched_new_card_is_offered(self, clock):
        now, later_today, _tomorrow = clock
        card = FakeCard('x', NEW, now, None)
        _, session, stats = summarise(3, [card])
        assert stats['new'] == 1
        assert stats['studied_today'] == 0
        assert session == [card]

    def test_yesterdays_review_does_not_count_as_studied_today(self, clock):
        now, later_today, _tomorrow = clock
        card = FakeCard('x', REVIEW, now + timedelta(days=5), now - timedelta(days=1))
        _, _, stats = summarise(3, [card])
        assert stats['studied_today'] == 0

    def test_daily_quota_still_caps_the_queue(self, clock):
        now, later_today, _tomorrow = clock
        cards = [FakeCard(f'w{i}', NEW, now, None) for i in range(10)]
        _, session, stats = summarise(3, cards)
        assert stats['remaining_today'] == 3
        assert len(session) == 3


class TestMixedSession:
    def test_progress_and_queue_stay_consistent(self, clock):
        now, _later, tomorrow = clock
        cards = [
            FakeCard('good_new', LEARNING, tomorrow, now),                        # done
            FakeCard('easy_new', REVIEW, now + timedelta(days=15), now),          # done
            FakeCard('again', RELEARNING, _later, now),                            # back today
            FakeCard('untouched', NEW, now, None),                                # not started
        ]
        _, session, stats = summarise(4, cards)
        assert stats['studied_today'] == 2
        assert stats['remaining_today'] == 2
        assert stats['carryover'] == 1
        # the relearning card comes first, then the untouched new card
        assert [c.word for c in session] == ['again', 'untouched']
