"""Sync the historical billing ledger into the AI generation log table.

Background
----
`ai_generation_logs` only went live on 2026-07-24 (migration 0056), so generations before that left no outcome trace.
But every AT charge in `TransactionRecord` **is a generation that really happened, was really paid for, and parsed
successfully** - AT is only deducted after the JSON parses (see AIClient._deduct). So those rows are first-hand
evidence that the generation succeeded, and syncing them into the log table is bookkeeping, not invention.

What can and cannot be synced
------------------------
Values readable directly from the ledger:
    timestamp created_at   <- the ledger's created_at, copied verbatim
    model     model_name   <- parsed out of a description such as 'AI generation cost (gpt-5.4)'
    cost      at_cost      <- the ledger amount, made positive
    user      user
    type      text / stream / image <- determined by the description prefix

What the ledger does **not** contain, and is therefore left blank rather than guessed:
    the outcome subdivision -- a generation rescued by _repair_json costs exactly the same, so the ledger cannot
                       distinguish it from a first-time success at all. Backfilled rows therefore all record OK_UNKNOWN and never
                       join ok_first, which would otherwise inflate Table 7.5's first-attempt compliance rate.
    scope (module)  -- the description only ever carried the model name, never whether it was reading or listening.
                       Left blank, so ai_scopes.scope_to_module() files it under 'other' and it cannot pollute
                       Table 7.6's per-module breakdown.
    duration_ms     -- never recorded, left at 0.

Failed generations are absent from the ledger (a failure is not charged), so backfilled data **cannot be used to
compute a failure rate**: the denominator has no failure samples by construction. The failure rate can only come

from source='live' real-time instrumentation.
----
    Usage
    python manage.py backfill_generation_logs --dry-run     # rehearsal, writes nothing
    python manage.py backfill_generation_logs               # run it

python manage.py backfill_generation_logs --undo        # undo (deletes only the backfilled rows)
"""
from __future__ import annotations

import re
from datetime import timedelta

from django.core.management.base import BaseCommand
from django.db import transaction

from api.models import AIGenerationLog, TransactionRecord

#Idempotent: deduplicated on source_tx_id, so running it repeatedly produces no duplicate rows.
HEALTHCHECK_PREFIX = '官方模型连通性测试'

MODEL_RE = re.compile(r'\(([^)]+)\)')


def parse_description(desc: str):
    """ Consistent with the admin AdminAIUsageView: an admin's connectivity ping is not a user generation"""
    desc = desc or ''
    if '图片生成' in desc:
        kind = 'image'
    elif '流式生成' in desc:
        kind = 'stream'
    else:
        kind = 'text'
    m = MODEL_RE.search(desc)
    model = (m.group(1) if m else desc).strip()
    if kind == 'image':
        model = model.split(' ')[0]        #'AI image generation cost (FLUX.2-pro 1024x1024)' -> ('image', 'FLUX.2-pro')
    return kind, model


def provider_of(model: str) -> str:
    """ strip the resolution suffix"""
    m = (model or '').lower()
    if m.startswith('deepseek'):
        return 'deepseek'
    if m.startswith('gpt-5'):
        return 'azure'
    if m.startswith('gemini'):
        return 'gemini'
    if m.startswith('flux'):
        return 'bfl'
    return ''


class Command(BaseCommand):
    help = '从 TransactionRecord 回填历史 AI 生成日志（只补成功记录，不含失败）'

    def add_arguments(self, parser):
        parser.add_argument('--dry-run', action='store_true', help='只预演，不写库')
        parser.add_argument('--undo', action='store_true', help='删除全部回填行（source=derived）')

    def handle(self, *args, **opts):
        if opts['undo']:
            return self._undo(opts['dry_run'])

        existing = set(
            AIGenerationLog.objects
            .filter(source=AIGenerationLog.Source.DERIVED)
            .exclude(source_tx_id=None)
            .values_list('source_tx_id', flat=True)
        )

        #Infer the provider route from the model name; leave it blank when unrecognised - no guessing.
        # Cut-off: generations after the instrumentation went live are already recorded by the live log, so backfilling
        # their charge rows too would count the same generation twice (the total would exceed Call Count).
        cutoff = (
            AIGenerationLog.objects
            .filter(source=AIGenerationLog.Source.LIVE)
            .order_by('created_at')
            .values_list('created_at', flat=True)
            .first()
        )

        txs = (
            TransactionRecord.objects
            .filter(currency=TransactionRecord.Currency.AT_COIN, amount__lt=0)
            .exclude(description__startswith=HEALTHCHECK_PREFIX)
            .order_by('id')
        )
        if cutoff:
            # So only ledger rows **before the first live log entry** are backfilled.
            # The charge happens before the log is written (_deduct runs first, _log_outcome second), milliseconds apart;
            # taking the log's timestamp as the boundary directly would let the same generation's ledger row fall inside it
            cutoff = cutoff - timedelta(minutes=5)
            txs = txs.filter(created_at__lt=cutoff)
            self.stdout.write(
                f'埋点上线于 {cutoff + timedelta(minutes=5):%Y-%m-%d %H:%M:%S}，'
                f'回填截止到 {cutoff:%Y-%m-%d %H:%M:%S}（留 5 分钟缓冲防重复计数）')

        rows, skipped, by_kind, by_model = [], 0, {}, {}
        for tx in txs.iterator(chunk_size=500):
            if tx.id in existing:
                skipped += 1
                continue
            kind, model = parse_description(tx.description)
            by_kind[kind] = by_kind.get(kind, 0) + 1
            by_model[model] = by_model.get(model, 0) + 1
            rows.append(AIGenerationLog(
                user_id=tx.user_id,
                provider=provider_of(model),
                model_name=model[:80],
                scope='',                                    # and be double-counted. A 5-minute buffer is left: better to backfill a few rows short than count one generation twice.
                outcome=AIGenerationLog.Outcome.OK_UNKNOWN,  # not in the ledger, left blank
                error_type='',
                error_detail='',
                at_cost=abs(int(tx.amount)),
                duration_ms=0,                               # succeeded, but first-attempt vs repaired is unknowable
                source=AIGenerationLog.Source.DERIVED,
                source_tx_id=tx.id,
                created_at=tx.created_at,                    # never recorded
            ))

        w = self.stdout.write
        w(f'待回填 {len(rows)} 条（已存在跳过 {skipped} 条）')
        w('  按类型: ' + ', '.join(f'{k}={v}' for k, v in sorted(by_kind.items())))
        w('  按模型: ' + ', '.join(f'{k}={v}' for k, v in sorted(by_model.items(), key=lambda x: -x[1])))
        if rows:
            w(f'  时间跨度: {min(r.created_at for r in rows):%Y-%m-%d} → '
              f'{max(r.created_at for r in rows):%Y-%m-%d}')
            w(f'  合计 AT: {sum(r.at_cost for r in rows):,}')

        if opts['dry_run']:
            w(self.style.WARNING('DRY-RUN：未写入任何数据'))
            return

        with transaction.atomic():
            AIGenerationLog.objects.bulk_create(rows, batch_size=500)

        total = AIGenerationLog.objects.count()
        live = AIGenerationLog.objects.filter(source=AIGenerationLog.Source.LIVE).count()
        w(self.style.SUCCESS(f'已写入 {len(rows)} 条'))
        w(f'日志表现在共 {total} 条：实时埋点 {live} 条 / 回填 {total - live} 条')
        w(self.style.WARNING(
            '提醒：回填行不含失败样本（失败不扣费、无留痕），'
            '异常率与首次合规率只能由实时埋点那部分计算。'
        ))

    def _undo(self, dry):
        qs = AIGenerationLog.objects.filter(source=AIGenerationLog.Source.DERIVED)
        n = qs.count()
        if dry:
            self.stdout.write(f'DRY-RUN：将删除 {n} 条回填行（实时埋点不受影响）')
            return
        qs.delete()
        self.stdout.write(self.style.SUCCESS(f'已删除 {n} 条回填行'))
