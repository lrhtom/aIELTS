"""Per-user daily aggregates: learning time + activity/check-in stats,
plus the per-request AI generation outcome log (RQ3 reliability telemetry)."""
from django.conf import settings
from django.db import models

from .user import User


class UserDailyLearningTime(models.Model):
    """Per-user daily accumulated learning time shared across all plans."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='daily_learning_times',
        verbose_name='用户',
    )
    study_date = models.DateField(verbose_name='学习日期')
    total_seconds = models.PositiveIntegerField(default=0, verbose_name='学习时长(秒)')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'user_daily_learning_time'
        verbose_name = '用户每日学习时长'
        verbose_name_plural = '用户每日学习时长'
        unique_together = ('user', 'study_date')
        indexes = [
            models.Index(fields=['user', 'study_date'], name='idx_udlt_user_date'),
        ]

    def __str__(self):
        return f'{self.user.username} {self.study_date} {self.total_seconds}s'


class UserDailyStats(models.Model):
    """Per-user per-day learning stats, check-in, and activity tracking."""
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='daily_stats')
    date = models.DateField(verbose_name="日期")
    # Check-in
    is_checked_in = models.BooleanField(default=False, verbose_name="是否签到")
    checkin_bonus = models.PositiveIntegerField(default=0, verbose_name="签到奖励AT")
    checkin_count = models.PositiveIntegerField(default=0, verbose_name="累计签到次数")
    checkin_streak = models.PositiveIntegerField(default=0, verbose_name="连续签到天数")
    is_makeup = models.BooleanField(default=False, verbose_name="是否补签")
    # Activity
    has_activity = models.BooleanField(default=False, verbose_name="是否有学习活动")
    practice_count = models.PositiveSmallIntegerField(default=0, verbose_name="练习次数")
    speaking_count = models.PositiveSmallIntegerField(default=0, verbose_name="口语练习次数")
    listening_count = models.PositiveSmallIntegerField(default=0, verbose_name="听力练习次数")
    reading_count = models.PositiveSmallIntegerField(default=0, verbose_name="阅读练习次数")
    writing_count = models.PositiveSmallIntegerField(default=0, verbose_name="写作练习次数")
    vocab_count = models.PositiveSmallIntegerField(default=0, verbose_name="词汇练习次数")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'user_daily_stats'
        verbose_name = '用户每日统计'
        verbose_name_plural = '用户每日统计列表'
        unique_together = [['user', 'date']]
        indexes = [
            models.Index(fields=['user', 'date'], name='idx_uds_user_date'),
        ]

    def __str__(self):
        return f'{self.user.username} — {self.date}'


class AIGenerationLog(models.Model):
    """ -- Part B - platform evaluation (1-5; 0 = unanswered) --

    An outcome trace for every AI generation request (success / success after repair / failure).
    *Why this table is needed: AT is only deducted after a successful parse (see AIClient._deduct), so
    **a failed generation leaves no record at all in TransactionRecord** and the admin AI usage statistics

    (sourced from AT charges) cannot see failures. Computing a failure or success rate requires its own trace.
      The three outcomes map directly onto the reliability metrics for RQ3 in the dissertation:
      OK_FIRST    parsed correctly on the first attempt -> first-attempt format compliance
      OK_REPAIRED rescued by _repair_json                -> after-repair compliance
    """

    class Outcome(models.TextChoices):
        OK_FIRST = 'ok_first', '首次成功'
        OK_REPAIRED = 'ok_repaired', '修复后成功'
        FAILED = 'failed', '失败'
        #FAILED      failed outright (and not charged)      -> the failure rate
        # A historical success backfilled from the billing ledger. It only says 'this generation succeeded' and cannot
        # distinguish first-attempt compliance from a _repair_json rescue - the two look identical in the ledger. It gets
        OK_UNKNOWN = 'ok_unknown', '成功(首次/修复未知)'

    class Source(models.TextChoices):
        LIVE = 'live', '实时埋点'
        DERIVED = 'derived', '由计费流水回填'

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True, blank=True,
        related_name='ai_generation_logs',
        verbose_name='用户',
    )
    provider = models.CharField(max_length=40, blank=True, default='', verbose_name='供应商路由')
    model_name = models.CharField(max_length=80, blank=True, default='', verbose_name='模型名')
    # its own value so it cannot be mixed into ok_first and inflate the first-attempt compliance rate.
    scope = models.CharField(max_length=60, blank=True, default='', db_index=True, verbose_name='业务作用域')
    outcome = models.CharField(
        max_length=12, choices=Outcome.choices, default=Outcome.OK_FIRST,
        db_index=True, verbose_name='结果',
    )
    error_type = models.CharField(max_length=40, blank=True, default='', verbose_name='错误类型')
    error_detail = models.CharField(max_length=300, blank=True, default='', verbose_name='错误摘要')
    at_cost = models.IntegerField(default=0, verbose_name='本次消耗AT')
    duration_ms = models.IntegerField(default=0, verbose_name='耗时(ms)')
    # The singleflight_scope, effectively 'which module initiated this' (reading/listening/writing_*/speaking...)
    # Where the row came from. derived = a historical row backfilled from TransactionRecord: the time, model, AT and
    source = models.CharField(
        max_length=10, choices=Source.choices, default=Source.LIVE,
        db_index=True, verbose_name='数据来源',
    )
    # user are all real values, but scope and duration_ms are absent from the ledger and are left blank rather than guessed.
    source_tx_id = models.IntegerField(null=True, blank=True, db_index=True, verbose_name='来源流水ID')
    created_at = models.DateTimeField(db_index=True, verbose_name='发生时间')

    class Meta:
        db_table = 'ai_generation_logs'
        verbose_name = 'AI 生成日志'
        verbose_name_plural = 'AI 生成日志'
        indexes = [
            models.Index(fields=['created_at', 'outcome'], name='idx_agl_created_outcome'),
            models.Index(fields=['scope', 'outcome'], name='idx_agl_scope_outcome'),
        ]

    def __str__(self):
        return f'{self.created_at:%Y-%m-%d %H:%M} {self.scope} {self.outcome}'

    @classmethod
    def record(cls, *, user_id=None, provider='', model_name='', scope='',
               outcome=Outcome.OK_FIRST, error_type='', error_detail='',
               at_cost=0, duration_ms=0):
        """ A backfilled row points at the billing entry it came from, so each one can be traced and reconciled

        Write one log row. Instrumentation must never affect the main flow, so every exception is swallowed.
        created_at no longer uses auto_now_add: a backfilled row has to carry the real timestamp of the ledger entry it
        """
        from django.utils import timezone
        try:
            cls.objects.create(
                user_id=user_id or None,
                provider=(provider or '')[:40],
                model_name=(model_name or '')[:80],
                scope=(scope or '')[:60],
                outcome=outcome,
                error_type=(error_type or '')[:40],
                error_detail=(str(error_detail) or '')[:300],
                at_cost=at_cost or 0,
                duration_ms=int(duration_ms or 0),
                source=cls.Source.LIVE,
                created_at=timezone.now(),
            )
        except Exception as exc:  #came from, so the caller supplies the value and live instrumentation defaults to now.
            print(f'[AIGenerationLog] write failed: {exc}', flush=True)
