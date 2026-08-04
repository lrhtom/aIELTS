"""
FSRS-4.5 spaced repetition algorithm - pure Python, no external dependencies
Reference: https://github.com/open-spaced-repetition/fsrs4anki/wiki/The-Algorithm
"""
import math
from datetime import datetime, timedelta, timezone

# User timezone: UTC+0 (the international date line at 0), used for calendar-day boundaries
_USER_TZ = timezone.utc

# -- FSRS-4.5 default weights ---------------------------------------------
W = [
    0.4072, 1.1829, 3.1262, 15.4722,   # w[0-3] initial stability for the four ratings of a new card
    7.2102,                              # w[4]  initial difficulty baseline (at rating 3)
    0.5316,                              # w[5]  initial difficulty slope
    1.0651,                              # w[6]  difficulty change coefficient
    0.0589,                              # w[7]  difficulty mean-reversion weight
    1.4330,                              # w[8]  recall stability gain (exponential factor)
    0.1544,                              # w[9]  recall stability S exponent
    1.0070,                              # w[10] recall stability R exponent
    1.9741,                              # w[11] forget stability base
    0.1000,                              # w[12] forget stability difficulty exponent
    0.2975,                              # w[13] forget stability S exponent
    0.2414,                              # w[14] forget stability R exponent
    0.2047,                              # w[15] Hard penalty factor
    2.9898,                              # w[16] Easy bonus factor
    0.5100,                              # w[17] short-term stability coefficient
    0.0, 0.0, 0.0,                       # w[18-20] unused
]

# Forgetting curve decay parameters: R(t,S) = (1 + FACTOR * t / S) ^ DECAY
DECAY = -0.5
FACTOR = 0.9 ** (1.0 / DECAY) - 1      # ≈ 0.2346

# -- State constants -------------------------------------------------------
NEW        = 0
LEARNING   = 1
REVIEW     = 2
RELEARNING = 3


# -- Helpers: calendar-day boundaries --------------------------------

def _calendar_days(now: datetime, last_review: datetime) -> int:
    """
    Compute elapsed days as a calendar-day difference in the user timezone (_USER_TZ, currently UTC).
    For example, studying at 23:00 counts as 1 day once midnight has passed.
    """
    today_local = now.astimezone(_USER_TZ).date()
    lr_local    = last_review.astimezone(_USER_TZ).date()
    return (today_local - lr_local).days


def _next_day_midnight(now: datetime, days: int = 1) -> datetime:
    """
    Return midnight +days days out in the user timezone (converted to UTC).
    The user timezone is _USER_TZ (currently UTC), so this is simply midnight UTC.
    """
    local_now = now.astimezone(_USER_TZ)
    local_midnight = local_now.replace(hour=0, minute=0, second=0, microsecond=0)
    target = local_midnight + timedelta(days=days)
    return target.astimezone(timezone.utc)


# -- Core formulas ---------------------------------------------------------

def _retrievability(elapsed: float, s: float) -> float:
    """Current retrievability R (0-1)"""
    if s <= 0:
        return 0.0
    return (1.0 + FACTOR * elapsed / s) ** DECAY


def _init_stability(rating: int) -> float:
    return max(W[rating - 1], 0.1)


def _init_difficulty(rating: int) -> float:
    d = W[4] - math.exp(W[5] * (rating - 1)) + 1
    return min(max(d, 1.0), 10.0)


def _next_difficulty(d: float, rating: int) -> float:
    """Update difficulty from the rating, with mean reversion toward the optimal difficulty"""
    raw = d - W[6] * (rating - 3)
    # mean reversion (toward the initial difficulty of an Easy rating)
    opt = _init_difficulty(4)
    reverted = W[7] * opt + (1 - W[7]) * raw
    return min(max(reverted, 1.0), 10.0)


def _short_term_stability(s: float, rating: int) -> float:
    """Short-term stability adjustment during the learning and relearning stages"""
    return max(s * math.exp(W[17] * (rating - 3 + W[18])), 0.1)


def _recall_stability(d: float, s: float, r: float, rating: int) -> float:
    """Stability growth after a successful recall"""
    s = max(s, 0.1)  # defensive: avoid a ZeroDivisionError when s=0
    hard_penalty = W[15] if rating == 2 else 1.0
    easy_bonus   = W[16] if rating == 4 else 1.0
    gain = (
        math.exp(W[8]) * (11 - d) * (s ** -W[9])
        * (math.exp((1 - r) * W[10]) - 1)
        * hard_penalty * easy_bonus
    )
    return max(s * (gain + 1.0), 0.1)


def _forget_stability(d: float, s: float, r: float) -> float:
    """Stability after forgetting (the starting point for relearning)"""
    return max(
        W[11] * (d ** -W[12]) * ((s + 1) ** W[13] - 1) * math.exp((1 - r) * W[14]),
        0.1,
    )


# -- Public interface ------------------------------------------------------

def fsrs_schedule(card: dict, rating: int, now: datetime) -> dict:
    """
    Given the card's current state and this rating, return the new card state.

    Parameters
    ----
    card    : dict with the fields state, stability, difficulty, reps, lapses, last_review (ISO str or None)
    rating  : int (1=Again / 2=Hard / 3=Good / 4=Easy)
    now     : timezone-aware datetime

    Returns
    ----
    dict with the fields due(datetime), stability, difficulty, elapsed_days,
               scheduled_days, reps, lapses, state
    """
    if rating not in (1, 2, 3, 4):
        raise ValueError(f'rating 必须为 1-4，收到：{rating}')

    state   = int(card.get('state', 0))
    s       = float(card.get('stability') or 0)
    d       = float(card.get('difficulty') or 0)
    reps    = int(card.get('reps') or 0)
    lapses  = int(card.get('lapses') or 0)

    # parse last_review
    raw_lr = card.get('last_review')
    if isinstance(raw_lr, str) and raw_lr:
        lr = datetime.fromisoformat(raw_lr.replace('Z', '+00:00'))
        if lr.tzinfo is None:
            lr = lr.replace(tzinfo=timezone.utc)
    elif isinstance(raw_lr, datetime):
        lr = raw_lr.astimezone(timezone.utc) if raw_lr.tzinfo else raw_lr.replace(tzinfo=timezone.utc)
    else:
        lr = None

    elapsed = float(_calendar_days(now, lr)) if lr else 0.0

    # fallback: when d is 0, use the initial difficulty of rating 3
    if d <= 0:
        d = _init_difficulty(3)

    # -- New card (first time studied) ------------------------------------
    if state == NEW:
        new_s      = _init_stability(rating)
        new_d      = _init_difficulty(rating)
        new_lapses = lapses
        new_reps   = reps + 1

        if rating == 1:    # Again -> midnight tomorrow
            new_state  = LEARNING
            sched_days = 1
            due        = _next_day_midnight(now, 1)
        elif rating == 2:  # Hard -> midnight tomorrow
            new_state  = LEARNING
            sched_days = 1
            due        = _next_day_midnight(now, 1)
        elif rating == 3:  # Good -> midnight tomorrow
            new_state  = LEARNING
            sched_days = 1
            due        = _next_day_midnight(now, 1)
        else:              # Easy -> straight into the review stage
            new_state  = REVIEW
            sched_days = max(1, round(new_s))
            due        = _next_day_midnight(now, sched_days)

    # -- Learning / relearning --------------------------------------------
    elif state in (LEARNING, RELEARNING):
        base_s = s if s > 0 else _init_stability(rating)
        new_s  = _short_term_stability(base_s, rating)
        new_d  = _next_difficulty(d, rating)
        new_lapses = lapses
        new_reps   = reps + 1

        if rating == 1:    # Again -> start over at midnight tomorrow
            new_state  = state
            new_s      = _init_stability(1)
            sched_days = 1
            due        = _next_day_midnight(now, 1)
        elif rating in (2, 3):  # Hard / Good -> midnight tomorrow
            new_state  = state
            sched_days = 1
            due        = _next_day_midnight(now, 1)
        else:              # Easy -> graduate into review
            new_state  = REVIEW
            sched_days = max(1, round(new_s))
            due        = _next_day_midnight(now, sched_days)

    # -- Review stage -----------------------------------------------------
    else:  # REVIEW
        r      = _retrievability(elapsed, s)
        new_d  = _next_difficulty(d, rating)
        new_reps = reps + 1

        if rating == 1:    # Again -> relearn
            new_s      = _forget_stability(d, s, r)
            new_state  = RELEARNING
            new_lapses = lapses + 1
            sched_days = 0              # 0 means 'later today' (the actual due time is 5 minutes out)
            due        = now + timedelta(minutes=5)
        else:
            new_s      = _recall_stability(d, s, r, rating)
            new_state  = REVIEW
            new_lapses = lapses
            sched_days = max(1, round(new_s))
            due        = _next_day_midnight(now, sched_days)

    return {
        'due':            due,
        'stability':      round(new_s, 4),
        'difficulty':     round(new_d, 4),
        'elapsed_days':   round(elapsed, 4),
        'scheduled_days': sched_days,
        'reps':           new_reps,
        'lapses':         new_lapses,
        'state':          new_state,
    }
