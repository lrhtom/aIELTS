""" the skeleton sentence is assembled deterministically by the backend and the AI should not supply its own

 index is only unique within its own round, so merging across rounds must remember the source directory,
    otherwise the #7 of two rounds overwrite each other
    Stratified sampling: a quota per module, spread evenly across that module's task templates, so all four skills are covered

Why this is not 'replaying the real rating sequence'
----------------------------
`VocabFSRS` stores only each card's **current state** (stability / difficulty / reps / lapses); the per-review
rating sequence was never persisted and there is no ReviewLog table. So 'take the real ratings and re-run them at
a fixed interval' is impossible - that would need (card, timestamp, rating) triples.

So what is actually being simulated
----------------------
Each card's `stability` S **is itself the product of a real review history** (3,403 cards in the REVIEW state,
spanning 2026-04-16 to 07-24). Taking those real parameters together with the platform's own forgetting curve
`R(t) = (1 + FACTOR*t/S)^DECAY` (api/core/fsrs_utils.py), this compares two **scheduling policies** over the same
cards under the same memory model:

    Arm A (FSRS)            each card gets an interval from its own S
    Arm B (fixed interval)  every card is reviewed every N days

At a target retention of 0.9 the FSRS interval is exactly S days (solving R(t)=0.9 gives t=S, which is precisely
why FACTOR is defined the way it is), so both arms have closed-form solutions: there is **no need to simulate
whether the user got it right**, and not a single invented rating is introduced.

Three limitations that must go into the dissertation
----------------------
1. **Circularity**: both arms are judged by FSRS's own forgetting curve, and FSRS schedules against that very
      curve, so the retention column inherently favours FSRS. The **review count** column is the robust one - it
      merely counts, and does not depend on the memory model being correct.
2. **Conservative bias**: S is held constant in the simulation, whereas real FSRS raises S on every success and
      lengthens the interval. So this **understates** FSRS's advantage rather than overstating it.
3. **Single-subject data**: the great majority of the 3,403 cards belong to one user, which limits generalisation.

Usage
----
    python manage.py simulate_rq2                        # default 14-day window, fixed arms at 1/3/7 days
    python manage.py simulate_rq2 --horizon 14 --fixed 1,3,7
    python manage.py simulate_rq2 --out ../evidence/rq2_simulation
"""
from __future__ import annotations

import json
import os
import statistics
from datetime import datetime

from django.core.management.base import BaseCommand

from api.core.fsrs_utils import DECAY, FACTOR, REVIEW
from api.models import VocabFSRS


def retrievability(elapsed_days: float, stability: float) -> float:
    """The same formula as fsrs_utils._retrievability, implemented separately so changes there cannot affect this simulation."""
    if stability <= 0:
        return 0.0
    return (1.0 + FACTOR * elapsed_days / stability) ** DECAY


def simulate_card(stability: float, interval: float, horizon: int) -> dict:
    """How one card performs over a horizon-day window under a 'review every interval days' policy.

    Reviews happen on days interval, 2*interval, ...; each review resets elapsed to zero.
    Returns the per-day retrievability and the cumulative review count.
    """
    iv = max(1.0, float(interval))
    daily_r, reviews_by_day = [], []
    for day in range(horizon + 1):
        n_reviews = int(day // iv)              # how many reviews have happened by day `day`
        since_last = day - n_reviews * iv       # days since the most recent review
        daily_r.append(retrievability(since_last, stability))
        reviews_by_day.append(n_reviews)
    return {'daily_r': daily_r, 'reviews': reviews_by_day}


class Command(BaseCommand):
    help = 'RQ2 反事实模拟：FSRS 排程 vs 固定间隔排程（模拟，非实测）'

    def add_arguments(self, parser):
        parser.add_argument('--horizon', type=int, default=14, help='模拟窗口天数')
        parser.add_argument('--fixed', default='1,3,7', help='固定间隔臂的天数，逗号分隔')
        parser.add_argument('--out', default='../evidence/rq2_simulation',
                            help='结果输出目录')
        parser.add_argument('--measure', default='1,7,14', help='测量点（第几天）')

    def handle(self, *args, **opts):
        w = self.stdout.write
        horizon = opts['horizon']
        fixed_arms = [int(x) for x in opts['fixed'].split(',') if x.strip()]
        measure_days = [int(x) for x in opts['measure'].split(',') if x.strip()]

        # Take only cards genuinely reviewed and in the REVIEW state: new and learning cards have no trustworthy S yet
        cards = list(
            VocabFSRS.objects
            .filter(reps__gt=0, state=REVIEW, stability__gt=0)
            .values_list('stability', 'difficulty', 'reps', 'lapses')
        )
        if not cards:
            w(self.style.ERROR('没有可用卡片（需要 reps>0 且 state=REVIEW）'))
            return

        stabilities = [c[0] for c in cards]
        w(self.style.WARNING('⚠️  这是模拟，不是实测。固定间隔臂下没有任何真人复习发生过。'))
        w('')
        w(f'卡片样本 : {len(cards)} 张（reps>0 且处于 REVIEW 态）')
        w(f'  stability 中位 {statistics.median(stabilities):.1f} 天，'
          f'均值 {statistics.mean(stabilities):.1f}，'
          f'范围 {min(stabilities):.1f}–{max(stabilities):.1f}')
        w(f'  复习次数合计 {sum(c[2] for c in cards):,}，遗忘(lapses)合计 {sum(c[3] for c in cards):,}')
        w(f'模拟窗口 : {horizon} 天；测量点 第 {measure_days} 天')
        w('')

        # -- Arm A: FSRS - each card gets an interval from its own S ---------
        arms: dict[str, dict] = {}
        arms['FSRS-4.5'] = self._run_arm(cards, horizon, interval_fn=lambda s: s)

        # -- Arm B: fixed interval - one interval for every card -------------
        for n in fixed_arms:
            arms[f'Fixed-{n}d'] = self._run_arm(cards, horizon, interval_fn=lambda s, n=n: n)

        # -- Output --------------------------------------------------------
        w(f'{"策略":13s}{"均值保留":>10s}{"最低保留":>10s}{"低于0.9占比":>13s}'
          f'{"累计复习":>12s}{"每卡复习":>10s}')
        for name, res in arms.items():
            w(f'{name:13s}{res["mean_r"][horizon] * 100:9.1f}%'
              f'{res["mean_min_r"] * 100:9.1f}%'
              f'{res["under_target_rate"] * 100:12.1f}%'
              f'{res["total_reviews"]:12,d}{res["reviews_per_card"]:10.2f}')

        w('')
        w('「均值保留」会被大量高稳定性卡拉高，且每天全刷必得 100%，单看它没有意义；')
        w('要看的是**同样的复习量下谁保留得更好**，以及最差的卡掉到多低。')
        w('')

        # -- Equal-budget comparison: find the fixed interval whose review volume is closest to FSRS's --
        base = arms['FSRS-4.5']
        matched = min(
            ((nm, r) for nm, r in arms.items() if nm != 'FSRS-4.5'),
            key=lambda kv: abs(kv[1]['total_reviews'] - base['total_reviews']),
            default=None,
        )
        if matched:
            nm, res = matched
            w(f'等预算对比（复习量最接近的固定臂 = {nm}）：')
            w(f'  复习量      FSRS {base["total_reviews"]:,} vs {nm} {res["total_reviews"]:,}'
              f'（差 {(res["total_reviews"] - base["total_reviews"]) / base["total_reviews"] * 100:+.0f}%）')
            w(f'  最低保留    FSRS {base["mean_min_r"] * 100:.1f}% vs {nm} {res["mean_min_r"] * 100:.1f}%')
            w(f'  低于 0.9    FSRS {base["under_target_rate"] * 100:.1f}% vs {nm} {res["under_target_rate"] * 100:.1f}%')

        w('')
        w(self.style.WARNING(
            '解读边界：两臂都用 FSRS 自己的遗忘曲线评判，而 FSRS 正是照它排程的，\n'
            '所以任何保留率指标对 FSRS 都天然有利，不能当作独立证据。「复习次数」\n'
            '只是数数、不依赖记忆模型，是这份模拟里最站得住的一项。'))

        out_dir = os.path.abspath(opts['out'])
        os.makedirs(out_dir, exist_ok=True)
        payload = {
            'kind': 'counterfactual_simulation',
            'not_an_experiment': True,
            'generated_at': datetime.now().isoformat(timespec='seconds'),
            'card_sample': {
                'n': len(cards),
                'stability_median_days': round(statistics.median(stabilities), 2),
                'stability_mean_days': round(statistics.mean(stabilities), 2),
                'stability_min': round(min(stabilities), 2),
                'stability_max': round(max(stabilities), 2),
                'total_reps': sum(c[2] for c in cards),
                'total_lapses': sum(c[3] for c in cards),
            },
            'horizon_days': horizon,
            'measure_days': measure_days,
            'forgetting_curve': {'formula': 'R(t) = (1 + FACTOR*t/S)^DECAY',
                                 'DECAY': DECAY, 'FACTOR': FACTOR,
                                 'source': 'api/core/fsrs_utils.py'},
            'arms': {name: {'mean_retrievability_by_day': [round(x, 5) for x in r['mean_r']],
                            'cumulative_reviews_by_day': r['reviews_by_day'],
                            'total_reviews': r['total_reviews']}
                     for name, r in arms.items()},
            'caveats': [
                'Both arms are scored with FSRS own forgetting curve; FSRS schedules to that '
                'curve, so the retention column favours FSRS by construction. Review count is '
                'the model-independent result.',
                'Stability is held constant across the horizon. Real FSRS raises stability on '
                'each successful review, so this simulation understates the FSRS advantage.',
                'No per-review rating log exists, so no rating sequence was replayed; the '
                'simulation uses each card empirically fitted stability only.',
                'The card sample is dominated by a single user, which limits generalisation.',
            ],
        }
        path = os.path.join(out_dir, 'rq2_simulation.json')
        with open(path, 'w', encoding='utf-8') as f:
            json.dump(payload, f, ensure_ascii=False, indent=2)
        w(f'\n结果已写入 {path}')

    @staticmethod
    def _run_arm(cards, horizon, interval_fn, target=0.90):
        """Run one arm: decide each card's interval with interval_fn(S) and aggregate the per-day means.

        Besides mean retention, it reports two metrics that 'just review more and win' cannot skew:

          under_target_rate  the fraction of (card, day) pairs falling below the target retention
          mean_min_r         the lowest retention each card reaches within the window, averaged over cards

        Why they are needed: mean retention has a degenerate solution - review every card every day and retention is
        necessarily 100%. That only says 'more reviewing is better', which is vacuous and cannot separate scheduling
        policies. What spaced repetition really has to answer is 'how much retention per unit of reviewing', so the review
        cost must be read alongside it, and attention must stay on the **worst case** (how low a card falls before its
        next review) rather than on an average inflated by a large number of high-stability cards.
        """
        n = len(cards)
        sum_r = [0.0] * (horizon + 1)
        sum_reviews = [0] * (horizon + 1)
        under = 0
        sum_min_r = 0.0
        for stability, _d, _reps, _lapses in cards:
            res = simulate_card(stability, interval_fn(stability), horizon)
            for i in range(horizon + 1):
                sum_r[i] += res['daily_r'][i]
                sum_reviews[i] += res['reviews'][i]
            under += sum(1 for r in res['daily_r'] if r < target)
            sum_min_r += min(res['daily_r'])
        return {
            'mean_r': [s / n for s in sum_r],
            'reviews_by_day': sum_reviews,
            'total_reviews': sum_reviews[horizon],
            'under_target_rate': under / (n * (horizon + 1)),
            'mean_min_r': sum_min_r / n,
            'reviews_per_card': sum_reviews[horizon] / n,
        }
