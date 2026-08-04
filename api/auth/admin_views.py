import os
import re
import time
import socket
import requests
from urllib.parse import urlparse
from pathlib import Path
from datetime import timedelta, datetime, date as _date
from django.conf import settings
from django.contrib.auth import get_user_model
from django.db.models import Sum, Count, Avg, Q
from django.db.models.functions import TruncDate
from django.utils import timezone
from rest_framework import generics, permissions, status
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.pagination import PageNumberPagination
from api.models import Feedback, TransactionRecord, BannedIP, SurveyResponse, AIGenerationLog
from api.serializers import FeedbackSerializer, AdminUserManageSerializer, SurveySerializer
from api.core.middleware import invalidate_ip_ban_cache
from api.core.ai_scopes import MODULE_ORDER, scope_to_module

User = get_user_model()


class AdminFeedbackPagination(PageNumberPagination):
    page_size = 10
    page_size_query_param = 'page_size'
    max_page_size = 100


class AdminUserPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = 'page_size'
    max_page_size = 100

class IsAdminUser(permissions.BasePermission):
    """
    Admin (is_staff) access only.
    """
    def has_permission(self, request, view):
        return bool(request.user and request.user.is_staff)

class AdminFeedbackListView(generics.ListAPIView):
    """
    Endpoint for an admin to view all feedback (paginated)
    """
    queryset = Feedback.objects.all().order_by('-created_at')
    serializer_class = FeedbackSerializer
    permission_classes = [IsAdminUser]
    pagination_class = AdminFeedbackPagination

class AdminFeedbackUpdateView(generics.UpdateAPIView):
    """
    Admin updates a feedback item's status (marking it resolved, for example)
    """
    queryset = Feedback.objects.all()
    serializer_class = FeedbackSerializer
    permission_classes = [IsAdminUser]
    
    def patch(self, request, *args, **kwargs):
        # Only the is_resolved field may be updated.
        instance = self.get_object()
        is_resolved = request.data.get('is_resolved')
        if is_resolved is not None:
            instance.is_resolved = is_resolved
            instance.save()
            return Response(FeedbackSerializer(instance).data)
        return Response({"error": "Missing is_resolved field"}, status=status.HTTP_400_BAD_REQUEST)

class AdminFeedbackDeleteView(generics.DestroyAPIView):
    """
    Admin deletes a feedback record.
    """
    queryset = Feedback.objects.all()
    serializer_class = FeedbackSerializer
    permission_classes = [IsAdminUser]


class AdminSurveyPagination(PageNumberPagination):
    page_size = 10
    page_size_query_param = 'page_size'
    max_page_size = 100


class AdminSurveyListView(generics.ListAPIView):
    """
    Admin views all survey submissions (paginated).
    """
    queryset = SurveyResponse.objects.all().order_by('-created_at')
    serializer_class = SurveySerializer
    permission_classes = [IsAdminUser]
    pagination_class = AdminSurveyPagination


class AdminSurveyStatsView(APIView):
    """
    Survey aggregate statistics: total submissions + the mean of each Part B item + the Part A distribution.
    Used by the admin charts and overview, so the frontend does not have to aggregate page by page.
    """
    permission_classes = [IsAdminUser]

    RATING_FIELDS = SurveySerializer.RATING_FIELDS

    def get(self, request):
        qs = SurveyResponse.objects.all()
        total = qs.count()

        # Part B means: average only over answered rows (>0), so zeros do not drag the mean down.
        averages = {}
        for f in self.RATING_FIELDS:
            avg = qs.filter(**{f + '__gt': 0}).aggregate(v=Avg(f))['v']
            averages[f] = round(avg, 2) if avg is not None else None

        # Part A distribution (excluding empty values).
        prep_dist = {
            row['prep_duration']: row['n']
            for row in qs.exclude(prep_duration='')
                         .values('prep_duration')
                         .annotate(n=Count('id'))
        }
        band_dist = {
            row['target_band']: row['n']
            for row in qs.exclude(target_band='')
                         .values('target_band')
                         .annotate(n=Count('id'))
        }

        return Response({
            'total': total,
            'averages': averages,
            'prepDurationDist': prep_dist,
            'targetBandDist': band_dist,
        })


class AdminSurveyDeleteView(generics.DestroyAPIView):
    """
    Admin deletes a survey record.
    """
    queryset = SurveyResponse.objects.all()
    serializer_class = SurveySerializer
    permission_classes = [IsAdminUser]


class AdminUserListView(generics.ListAPIView):
    """
    Admin views the user list (paginated).
    """
    queryset = User.objects.all().order_by('-date_joined')
    serializer_class = AdminUserManageSerializer
    permission_classes = [IsAdminUser]
    pagination_class = AdminUserPagination


class AdminUserBanToggleView(APIView):
    """
    Admin bans or unbans a user.
    """
    permission_classes = [IsAdminUser]

    def patch(self, request, pk: int):
        try:
            target_user = User.objects.get(pk=pk)
        except User.DoesNotExist:
            return Response({'error': 'USER_NOT_FOUND'}, status=status.HTTP_404_NOT_FOUND)

        if target_user.is_staff or target_user.is_superuser:
            return Response({'error': 'CANNOT_MODIFY_ADMIN'}, status=status.HTTP_403_FORBIDDEN)

        is_banned = request.data.get('is_banned')
        if is_banned is None:
            return Response({'error': 'MISSING_IS_BANNED'}, status=status.HTTP_400_BAD_REQUEST)

        target_user.is_banned = bool(is_banned)
        target_user.save(update_fields=['is_banned', 'updated_at'])
        return Response(AdminUserManageSerializer(target_user).data, status=status.HTTP_200_OK)


class AdminUserDeleteView(APIView):
    """
    Admin deletes a user.
    """
    permission_classes = [IsAdminUser]

    def delete(self, request, pk: int):
        try:
            target_user = User.objects.get(pk=pk)
        except User.DoesNotExist:
            return Response({'error': 'USER_NOT_FOUND'}, status=status.HTTP_404_NOT_FOUND)

        if target_user.is_staff or target_user.is_superuser:
            return Response({'error': 'CANNOT_MODIFY_ADMIN'}, status=status.HTTP_403_FORBIDDEN)

        target_user.delete()
        return Response({'message': 'USER_DELETED'}, status=status.HTTP_200_OK)


class AdminUserPromoteToggleView(APIView):
    """
    Admin promotes or demotes a user (toggling is_staff).
    - Superusers (is_superuser) may not be modified.
    - You may not act on yourself (to stop an admin demoting themselves).
    """
    permission_classes = [IsAdminUser]

    def patch(self, request, pk: int):
        try:
            target_user = User.objects.get(pk=pk)
        except User.DoesNotExist:
            return Response({'error': 'USER_NOT_FOUND'}, status=status.HTTP_404_NOT_FOUND)

        if target_user.is_superuser:
            return Response({'error': 'CANNOT_MODIFY_SUPERUSER'}, status=status.HTTP_403_FORBIDDEN)

        if target_user.pk == request.user.pk:
            return Response({'error': 'CANNOT_MODIFY_SELF'}, status=status.HTTP_403_FORBIDDEN)

        target_user.is_staff = not target_user.is_staff
        target_user.save(update_fields=['is_staff', 'updated_at'])
        return Response(AdminUserManageSerializer(target_user).data, status=status.HTTP_200_OK)


class AdminUserAdjustATView(APIView):
    """Admin adjusts a user's AT balance."""
    permission_classes = [IsAdminUser]

    def patch(self, request, pk: int):
        try:
            target_user = User.objects.get(pk=pk)
        except User.DoesNotExist:
            return Response({'error': 'USER_NOT_FOUND'}, status=status.HTTP_404_NOT_FOUND)

        amount = request.data.get('amount')
        if amount is None:
            return Response({'error': 'MISSING_AMOUNT'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            delta = int(amount)
        except (ValueError, TypeError):
            return Response({'error': 'INVALID_AMOUNT'}, status=status.HTTP_400_BAD_REQUEST)

        actual_delta = delta
        if target_user.at_balance + delta < 0:
            actual_delta = -target_user.at_balance
            
        from api.models import TransactionRecord
        TransactionRecord.record(target_user, TransactionRecord.Currency.AT_COIN, actual_delta, '管理员手动调整')
        target_user.save(update_fields=['updated_at'])

        return Response({
            'user_id': target_user.id,
            'username': target_user.username,
            'at_balance': target_user.at_balance,
            'delta': delta,
        }, status=status.HTTP_200_OK)


class AdminAIUsageView(APIView):
    """Site-wide AI usage statistics (admin).

    GET /api/admin/ai-usage?mode=all&days=30
        -> Daily AT consumption across the whole site (summed over all users).
    GET /api/admin/ai-usage?mode=user&user_id=13&days=30
        -> Daily AT consumption for a specified user.

    Data source: every AT_COIN transaction in TransactionRecord with amount<0 (that is, spending).
    This covers all AT outflow including AI generation and store purchases (AI generation is the vast majority).
    The description field is returned to the frontend, so a finer breakdown by description can be grouped there later.

    Response format:
    {
        "days": 30,
        "series": [
            {"date": "2026-06-04", "at_consumed": 1234, "call_count": 45},
            ...
        ],
        "totals": {"at_consumed": 45678, "call_count": 890}
    }

    Single-user mode additionally attaches a user summary for the frontend to display.
    """
    permission_classes = [IsAdminUser]

    MAX_DAYS = 365
    DEFAULT_DAYS = 30
    # The earliest date the platform has AI usage data for. Everything before it is empty and would only draw a long
    # flat zero, so any start earlier than this day is clamped to it.
    DATA_START = _date(2026, 6, 4)

    @staticmethod
    def _parse_date(raw):
        """'YYYY-MM-DD' -> date; invalid or empty returns None."""
        try:
            return datetime.strptime((raw or '').strip(), '%Y-%m-%d').date()
        except (ValueError, TypeError):
            return None

    @staticmethod
    def _module_q(module):
        """Module key -> a Q acting on AIGenerationLog.scope.

        'other' = anything matching no known prefix (including an empty scope), so it is the complement of all prefixes.
        """
        from api.core.ai_scopes import MODULE_PREFIXES
        if module == 'other':
            known = Q()
            for prefixes in MODULE_PREFIXES.values():
                for p in prefixes:
                    known |= Q(scope__startswith=p)
            return ~known
        q = Q()
        for p in MODULE_PREFIXES.get(module, ()):
            q |= Q(scope__startswith=p)
        return q if q else Q(pk__in=[])

    def get(self, request):
        mode = request.query_params.get('mode', 'all')
        # Business module filter: 'all' uses the AT transaction table (covering the whole history),
        # while a specific module switches to the generation log (only it records scope) - see use_log_source below.
        module = (request.query_params.get('module') or 'all').strip() or 'all'
        if module != 'all' and module not in MODULE_ORDER:
            module = 'all'

        # Date range: an explicit start/end (custom) wins, otherwise fall back to the days preset.
        # This range affects only the chart and the range subtotal; the cards also show an all-time total.
        start_date = self._parse_date(request.query_params.get('start'))
        end_date = self._parse_date(request.query_params.get('end'))
        today = timezone.localdate()

        if start_date and end_date:
            if start_date > end_date:
                start_date, end_date = end_date, start_date
            # Upper guard: the range may not span more than MAX_DAYS
            if (end_date - start_date).days + 1 > self.MAX_DAYS:
                start_date = end_date - timedelta(days=self.MAX_DAYS - 1)
            days = (end_date - start_date).days + 1
        else:
            try:
                days = int(request.query_params.get('days', self.DEFAULT_DAYS))
            except ValueError:
                days = self.DEFAULT_DAYS
            days = max(1, min(self.MAX_DAYS, days))
            end_date = today
            start_date = end_date - timedelta(days=days - 1)

        # Lower clamp: nothing exists before the data starts, so the start is never earlier than DATA_START.
        # If the whole range predates DATA_START, collapse it to the single day DATA_START (avoiding end < start).
        if start_date < self.DATA_START:
            start_date = self.DATA_START
        if end_date < start_date:
            end_date = start_date
        days = (end_date - start_date).days + 1

        # Count only negative AT_COIN entries (outflow). Income (check-ins, admin grants) is not AI usage.
        # Exclude the admin service self-check's connectivity ping - that is an ops action rather than a user generation,
        # and counting it would stop 'call count' reconciling with AIGenerationLog's generation total.
        base_qs = TransactionRecord.objects.filter(
            currency=TransactionRecord.Currency.AT_COIN,
            amount__lt=0,
        ).exclude(description__startswith='官方模型连通性测试')

        user_summary = None
        if mode == 'user':
            user_id = request.query_params.get('user_id')
            if not user_id:
                return Response({'error': 'MISSING_USER_ID'}, status=status.HTTP_400_BAD_REQUEST)
            try:
                target = User.objects.get(pk=int(user_id))
            except (User.DoesNotExist, ValueError, TypeError):
                return Response({'error': 'USER_NOT_FOUND'}, status=status.HTTP_404_NOT_FOUND)
            base_qs = base_qs.filter(user=target)
            user_summary = {
                'id': target.id,
                'username': target.username,
                'nickname': target.nickname or '',
                'at_balance': target.at_balance,
            }

        # Range filter (inclusive of both endpoints)
        qs = base_qs.filter(created_at__date__gte=start_date, created_at__date__lte=end_date)

        # -- Generation outcome statistics (failure rate) ---------------------------
        # The source is AIGenerationLog, not TransactionRecord: AT is only deducted after a successful parse, so a failed
        # generation leaves no record in the transaction table and can only come from this log.
        log_base = AIGenerationLog.objects.all()
        if mode == 'user' and user_summary:
            log_base = log_base.filter(user_id=user_summary['id'])
        # Per-module view: only the generation log records scope, so selecting a module switches the whole panel to the log.
        # The cost is losing the history from before the log went live - the response's source field tells the frontend that.
        use_log_source = module != 'all'
        if use_log_source:
            log_base = log_base.filter(self._module_q(module))
        log_qs = log_base.filter(created_at__date__gte=start_date, created_at__date__lte=end_date)

        # -- Daily series ----------------------------------------------------------
        # 'all' uses the AT transaction table (covering the whole history); a selected module uses the log's at_cost / success count.
        if use_log_source:
            m_agg = (
                log_qs.annotate(day=TruncDate('created_at'))
                      .values('day')
                      .annotate(
                          at_consumed=Sum('at_cost'),
                          ok=Count('id', filter=~Q(outcome=AIGenerationLog.Outcome.FAILED)),
                      )
                      .order_by('day')
            )
            by_day = {
                r['day'].isoformat(): (int(r['at_consumed'] or 0), int(r['ok'] or 0))
                for r in m_agg
            }
        else:
            agg = (
                qs.annotate(day=TruncDate('created_at'))
                  .values('day')
                  .annotate(at_consumed=Sum('amount'), call_count=Count('id'))
                  .order_by('day')
            )
            by_day = {
                # Outflow is negative, so flip the sign for display
                r['day'].isoformat(): (-int(r['at_consumed'] or 0), int(r['call_count'] or 0))
                for r in agg
            }

        # Fill missing days with zeros so the chart doesn't have gaps.
        series = []
        cursor = start_date
        end = end_date
        while cursor <= end:
            key = cursor.isoformat()
            at_val, cnt = by_day.get(key, (0, 0))
            series.append({'date': key, 'at_consumed': at_val, 'call_count': cnt})
            cursor += timedelta(days=1)

        log_agg = (
            log_qs.annotate(day=TruncDate('created_at'))
                  .values('day', 'outcome')
                  .annotate(n=Count('id'))
        )
        # {date: {outcome: count}}
        log_by_day: dict[str, dict[str, int]] = {}
        for row in log_agg:
            log_by_day.setdefault(row['day'].isoformat(), {})[row['outcome']] = int(row['n'] or 0)

        # Historical successes are now real rows written by backfill_generation_logs (source=derived,
        # outcome=ok_unknown), so the view no longer has to infer them from call_count on the fly.
        #
        # The two definitions must stay separate, because backfilled rows inherently have no failure samples (a failure is not charged and leaves no trace):
        #   display figure   = live + derived, used for the chart and 'total generations', reconciling with call count
        #   statistical figure = live only, used for the success / first-attempt / failure rates - putting backfilled rows
        #             in the denominator would pin the success rate at 100%, which is a tautology of the bookkeeping rather than a measurement
        log_first = log_base.order_by('created_at').values_list('created_at', flat=True).first()
        log_start = timezone.localtime(log_first).date() if log_first else None

        for s in series:
            d = log_by_day.get(s['date'], {})
            ok_first = d.get(AIGenerationLog.Outcome.OK_FIRST, 0)
            ok_repaired = d.get(AIGenerationLog.Outcome.OK_REPAIRED, 0)
            failed = d.get(AIGenerationLog.Outcome.FAILED, 0)
            ok_unknown = d.get(AIGenerationLog.Outcome.OK_UNKNOWN, 0)
            s['ok_first'] = ok_first
            s['ok_repaired'] = ok_repaired
            s['ok_unknown'] = ok_unknown
            s['failed'] = failed
            s['gen_total'] = ok_first + ok_repaired + ok_unknown + failed
            s['derived_ok_first'] = ok_unknown
            s['derived'] = ok_unknown > 0
            # only live instrumentation enters the ratio denominator
            s['measured_gen_total'] = ok_first + ok_repaired + failed
            s['measured_ok_first'] = ok_first
            s['measured_failed'] = failed

        # Display figure (including the inferred part): reconciles with call count, used for the chart and the 'total generations' card
        # Display figure: live + derived, reconciling with call count
        t_ok_first = sum(s['ok_first'] for s in series)
        t_ok_repaired = sum(s['ok_repaired'] for s in series)
        t_failed = sum(s['failed'] for s in series)
        t_derived = sum(s['ok_unknown'] for s in series)
        t_gen = t_ok_first + t_ok_repaired + t_derived + t_failed

        # Statistical figure: live instrumentation only. Backfilled rows have no failure samples, so counting them would
        # pin the success rate at 100% - an artefact of the bookkeeping (failures are not charged), not measured reliability.
        m_ok_first = sum(s['measured_ok_first'] for s in series)
        m_ok_repaired = sum(s['ok_repaired'] for s in series)
        m_failed = sum(s['measured_failed'] for s in series)
        m_gen = m_ok_first + m_ok_repaired + m_failed

        def _pct(part: int, whole: int) -> float:
            return round(part / whole * 100, 1) if whole else 0.0

        totals = {
            'at_consumed': sum(s['at_consumed'] for s in series),
            'call_count': sum(s['call_count'] for s in series),
            # Generation reliability (Table 7.5 of the dissertation, RQ3)
            'gen_total': t_gen,
            'ok_first': t_ok_first,
            'ok_repaired': t_ok_repaired,
            'failed': t_failed,
            'derived_ok_first': t_derived,
            # The ratio denominator - live instrumentation only
            'measured_gen_total': m_gen,
            'measured_ok_first': m_ok_first,
            'measured_ok_repaired': m_ok_repaired,
            'measured_failed': m_failed,
            'success_rate': _pct(m_ok_first + m_ok_repaired, m_gen),   # success rate
            'first_pass_rate': _pct(m_ok_first, m_gen),                # first-attempt compliance rate
            'failure_rate': _pct(m_failed, m_gen),                     # failure rate
        }

        # The most common error type (the 'Most Common Error' column of Table 7.6)
        top_errors = list(
            log_qs.filter(outcome=AIGenerationLog.Outcome.FAILED)
                  .exclude(error_type='')
                  .values('error_type')
                  .annotate(n=Count('id'))
                  .order_by('-n')[:5]
        )

        # Split by business module (Table 7.6's per-module error rate)
        by_scope: dict[str, dict] = {}
        for row in log_qs.values('scope', 'outcome').annotate(n=Count('id')):
            key = row['scope'] or '(unknown)'
            entry = by_scope.setdefault(key, {'scope': key, 'ok_first': 0, 'ok_repaired': 0, 'failed': 0})
            entry[row['outcome']] = int(row['n'] or 0)
        scope_rows = []
        for entry in by_scope.values():
            tot = entry['ok_first'] + entry['ok_repaired'] + entry['failed']
            entry['total'] = tot
            entry['failure_rate'] = _pct(entry['failed'], tot)
            scope_rows.append(entry)
        scope_rows.sort(key=lambda e: e['total'], reverse=True)

        # -- Grouped by business module (speaking/listening/reading/writing/vocabulary...) --
        # Fine-grained scopes are folded into modules, see api/core/ai_scopes.py.
        # Live instrumentation only: backfilled rows have an empty scope (the ledger never recorded the originating module),
        # so including them would pile 800-odd rows into 'other', swamping this table with no information.
        mod_acc: dict[str, dict] = {}
        mod_src = (
            log_base if module == 'all' else AIGenerationLog.objects.all()
        ).filter(
            created_at__date__gte=start_date, created_at__date__lte=end_date,
            source=AIGenerationLog.Source.LIVE,
        )
        if mode == 'user' and user_summary:
            mod_src = mod_src.filter(user_id=user_summary['id'])
        for row in mod_src.values('scope', 'outcome').annotate(n=Count('id'), at=Sum('at_cost')):
            key = scope_to_module(row['scope'])
            e = mod_acc.setdefault(key, {
                'module': key, 'ok_first': 0, 'ok_repaired': 0, 'failed': 0, 'at_consumed': 0,
            })
            e[row['outcome']] = e.get(row['outcome'], 0) + int(row['n'] or 0)
            e['at_consumed'] += int(row['at'] or 0)
        module_rows = []
        for key in MODULE_ORDER:
            e = mod_acc.get(key)
            if not e:
                continue
            tot = e['ok_first'] + e['ok_repaired'] + e['failed']
            e['total'] = tot
            e['call_count'] = e['ok_first'] + e['ok_repaired']
            e['success_rate'] = _pct(e['call_count'], tot)
            e['failure_rate'] = _pct(e['failed'], tot)
            module_rows.append(e)

        # -- Grouped by model (retrospective: parsed straight out of the AT charge descriptions) --
        # Descriptions look like 'AI generation cost (gpt-5.4)' / 'AI image generation cost (FLUX.2-pro 1024x1024)'
        # / 'AI streaming generation cost (gpt-5.4)'. This is the only classification covering the whole history.
        model_acc: dict[tuple, dict] = {}
        for row in qs.values('description').annotate(n=Count('id'), at=Sum('amount')):
            desc = row['description'] or ''
            if '图片生成' in desc:
                kind = 'image'
            elif '流式生成' in desc:
                kind = 'stream'
            else:
                kind = 'text'
            m = re.search(r'\(([^)]+)\)', desc)
            name = (m.group(1) if m else desc).strip()
            # Image descriptions carry a resolution suffix; strip it and keep the model name
            if kind == 'image':
                name = name.split(' ')[0]
            e = model_acc.setdefault((kind, name), {
                'kind': kind, 'model': name, 'call_count': 0, 'at_consumed': 0,
            })
            e['call_count'] += int(row['n'] or 0)
            e['at_consumed'] += -int(row['at'] or 0)
        model_rows = sorted(model_acc.values(), key=lambda e: e['call_count'], reverse=True)

        # -- All-time totals -------------------------------------------------------
        # The date range only affects the chart and the range subtotal; the cards also show this all-time total,
        # so switching the time range still shows how much the platform has run in total.
        log_all = {
            row['outcome']: int(row['n'] or 0)
            for row in log_base.values('outcome').annotate(n=Count('id'))
        }
        a_ok_first = log_all.get(AIGenerationLog.Outcome.OK_FIRST, 0)
        a_ok_repaired = log_all.get(AIGenerationLog.Outcome.OK_REPAIRED, 0)
        a_failed = log_all.get(AIGenerationLog.Outcome.FAILED, 0)
        a_gen = a_ok_first + a_ok_repaired + a_failed

        if use_log_source:
            # Module view: the all-time figure can only come from the log too
            a_at = int(log_base.aggregate(s=Sum('at_cost'))['s'] or 0)
            a_calls = a_ok_first + a_ok_repaired
        else:
            at_all = base_qs.aggregate(s=Sum('amount'), n=Count('id'))
            a_at = -int(at_all['s'] or 0)
            a_calls = int(at_all['n'] or 0)

        # The same rule as the daily series: charges the log cannot account for are topped up into ok_first
        a_derived = max(0, a_calls - a_ok_first - a_ok_repaired)

        all_time = {
            'at_consumed': a_at,
            'call_count': a_calls,
            'gen_total': a_gen + a_derived,
            'ok_first': a_ok_first + a_derived,
            'ok_repaired': a_ok_repaired,
            'failed': a_failed,
            'derived_ok_first': a_derived,
            'measured_gen_total': a_gen,
            'measured_ok_first': a_ok_first,
            'measured_ok_repaired': a_ok_repaired,
            'measured_failed': a_failed,
            'success_rate': _pct(a_ok_first + a_derived + a_ok_repaired, a_gen + a_derived),
            'first_pass_rate': _pct(a_ok_first + a_derived, a_gen + a_derived),
            'failure_rate': _pct(a_failed, a_gen + a_derived),
        }

        return Response({
            'mode': mode,
            'days': days,
            'start': start_date.isoformat(),
            'end': end_date.isoformat(),
            'data_start': self.DATA_START.isoformat(),
            # The day outcome logging went live; ok_first before it is inferred on the basis that a charge means a success
            'log_start': log_start.isoformat() if log_start else None,
            'user': user_summary,
            'series': series,
            'totals': totals,
            'all_time': all_time,
            'top_errors': top_errors,
            'by_scope': scope_rows,
            # -- Grouped statistics --
            'module': module,
            'modules': list(MODULE_ORDER),
            # 'transaction' = covers the whole history; 'log' = only since the log went live
            'source': 'log' if use_log_source else 'transaction',
            'by_module': module_rows,
            'by_model': model_rows,
        })


class AdminUserSearchView(APIView):
    """
    GET /api/admin/users/search?q=xxx&limit=20
    Lightweight user picker for the AI-usage single-user view. Returns id +
    username + nickname only — the paginated /admin/users list is too heavy
    for a live search-as-you-type input.
    """
    permission_classes = [IsAdminUser]

    def get(self, request):
        q = (request.query_params.get('q') or '').strip()
        try:
            limit = min(50, max(1, int(request.query_params.get('limit', 20))))
        except ValueError:
            limit = 20

        qs = User.objects.all()
        if q:
            from django.db.models import Q
            qs = qs.filter(Q(username__icontains=q) | Q(nickname__icontains=q) | Q(email__icontains=q))
        qs = qs.order_by('-date_joined')[:limit]

        return Response({
            'results': [
                {
                    'id': u.id,
                    'username': u.username,
                    'nickname': u.nickname or '',
                    'is_staff': u.is_staff,
                }
                for u in qs
            ],
        })


class AdminRoutesView(APIView):
    """
    Admin only: return every backend URL route live (by introspecting Django's URL resolver).
    The frontend route visualisation page uses this instead of a hand-written static data file.
    """
    permission_classes = [IsAdminUser]

    def get(self, request):
        from django.urls import get_resolver
        import re

        def _method_label(callback) -> str:
            """Guess the supported HTTP methods from the View class."""
            http_methods = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options']
            if hasattr(callback, 'view_class'):
                cls = callback.view_class
                supported = [m.upper() for m in http_methods if hasattr(cls, m)]
                return '|'.join(supported) if supported else 'GET'
            if hasattr(callback, 'actions'):
                # ViewSet
                return '|'.join(v.upper() for v in callback.actions.values())
            return 'GET'

        def _handler_name(callback) -> str:
            if hasattr(callback, 'view_class'):
                return callback.view_class.__name__
            return getattr(callback, '__name__', str(callback))

        def _walk(resolver, prefix=''):
            endpoints = []
            for pattern in resolver.url_patterns:
                try:
                    raw = str(pattern.pattern)
                    # Strip regex anchors from older-style patterns
                    raw = re.sub(r'^\^', '', raw).rstrip('$')
                    path = prefix + raw
                except Exception:
                    continue

                if hasattr(pattern, 'url_patterns'):
                    # URLResolver — recurse
                    endpoints.extend(_walk(pattern, prefix=path))
                else:
                    # URLPattern — leaf endpoint
                    cb = pattern.callback
                    endpoints.append({
                        'method':  _method_label(cb),
                        'path':    '/' + path.lstrip('/'),
                        'handler': _handler_name(cb),
                        'name':    pattern.name or '',
                    })
            return endpoints

        resolver = get_resolver()
        # Only expose routes under /api/
        all_routes = _walk(resolver)
        api_routes = [r for r in all_routes if r['path'].startswith('/api/')]

        # Group by second segment (e.g. /api/auth/…  → "auth")
        groups: dict[str, list] = {}
        for r in api_routes:
            parts = r['path'].lstrip('/').split('/')
            # parts[0] = 'api', parts[1] = module name
            module = parts[1] if len(parts) > 1 else 'root'
            groups.setdefault(module, []).append(r)

        return Response({
            'total': len(api_routes),
            'groups': [
                {
                    'module': mod,
                    'count': len(routes),
                    'endpoints': routes,
                }
                for mod, routes in sorted(groups.items())
            ],
        })


def _serialize_banned_ip(row: BannedIP) -> dict:
    return {
        'id': row.id,
        'ip_address': row.ip_address,
        'reason': row.reason,
        'banned_at': row.banned_at.isoformat() if row.banned_at else None,
        'banned_by': row.banned_by.username if row.banned_by_id else None,
    }


class AdminBannedIPListView(APIView):
    """GET → list all banned IPs; POST → add a new one (idempotent)."""
    permission_classes = [IsAdminUser]

    def get(self, request):
        rows = BannedIP.objects.select_related('banned_by').all()
        return Response({
            'count': rows.count(),
            'items': [_serialize_banned_ip(r) for r in rows],
        })

    def post(self, request):
        ip = str(request.data.get('ip_address') or '').strip()
        reason = str(request.data.get('reason') or '').strip()[:200]
        if not ip:
            return Response({'error': 'MISSING_IP'}, status=status.HTTP_400_BAD_REQUEST)

        # Validate via GenericIPAddressField's built-in cleaner. Reject junk
        # early so the DB doesn't have to.
        from django.core.exceptions import ValidationError
        from django.core.validators import validate_ipv46_address
        try:
            validate_ipv46_address(ip)
        except ValidationError:
            return Response({'error': 'INVALID_IP'}, status=status.HTTP_400_BAD_REQUEST)

        row, created = BannedIP.objects.get_or_create(
            ip_address=ip,
            defaults={'reason': reason, 'banned_by': request.user},
        )
        # If the row already existed but the admin wants to update the reason,
        # let them — it's a small quality-of-life detail so audit trail matches.
        if not created and reason and row.reason != reason:
            row.reason = reason
            row.banned_by = request.user
            row.save(update_fields=['reason', 'banned_by'])

        invalidate_ip_ban_cache(ip)
        return Response(
            _serialize_banned_ip(row),
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class AdminBannedIPDeleteView(APIView):
    """DELETE /admin/banned-ips/<pk> — remove a ban entry."""
    permission_classes = [IsAdminUser]

    def delete(self, request, pk: int):
        try:
            row = BannedIP.objects.get(pk=pk)
        except BannedIP.DoesNotExist:
            return Response({'error': 'NOT_FOUND'}, status=status.HTTP_404_NOT_FOUND)
        ip = row.ip_address
        row.delete()
        invalidate_ip_ban_cache(ip)
        return Response({'message': 'DELETED', 'ip_address': ip})


class AdminUserBanIPView(APIView):
    """POST /admin/users/<pk>/ban-ip — ban the user's `last_ip` in one click.

    Body: {"reason": "optional string"}. If the target user has never logged in
    (no last_ip) we return 400 rather than silently no-op.
    """
    permission_classes = [IsAdminUser]

    def post(self, request, pk: int):
        try:
            target = User.objects.get(pk=pk)
        except User.DoesNotExist:
            return Response({'error': 'USER_NOT_FOUND'}, status=status.HTTP_404_NOT_FOUND)

        if target.is_staff or target.is_superuser:
            return Response({'error': 'CANNOT_MODIFY_ADMIN'}, status=status.HTTP_403_FORBIDDEN)

        ip = (target.last_ip or '').strip()
        if not ip:
            return Response({'error': 'USER_HAS_NO_IP'}, status=status.HTTP_400_BAD_REQUEST)

        reason = str(request.data.get('reason') or f'关联用户 {target.username} (#{target.id})').strip()[:200]
        row, created = BannedIP.objects.get_or_create(
            ip_address=ip,
            defaults={'reason': reason, 'banned_by': request.user},
        )
        invalidate_ip_ban_cache(ip)
        return Response(_serialize_banned_ip(row),
                        status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)

# ══════════════════════════════════════════════════════════════════════════
# Project code statistics (live admin dashboard)
# Scans the frontend/ and backend/ sources under the repository root, aggregating file and line counts by language, layer and directory.
# When the frontend source is not deployed in production, only the backend is counted (degrading gracefully).
# ══════════════════════════════════════════════════════════════════════════

_CODE_LANGUAGES = {
    '.ts': 'TypeScript',
    '.tsx': 'TypeScript React',
    '.js': 'JavaScript',
    '.jsx': 'JavaScript React',
    '.mjs': 'JavaScript',
    '.cjs': 'JavaScript',
    '.py': 'Python',
    '.css': 'CSS',
    '.scss': 'SCSS',
    '.html': 'HTML',
    '.json': 'JSON',
    '.md': 'Markdown',
    '.sql': 'SQL',
    '.sh': 'Shell',
    '.yml': 'YAML',
    '.yaml': 'YAML',
    '.toml': 'TOML',
}

# Directories skipped while scanning (dependencies / build output / caches / static assets / non-source)
# 'public' is mostly static assets and vendored third-party scripts (webgazer.js, for example), which do not count as source.
_SKIP_DIRS = {
    'node_modules', 'dist', 'dist-ssr', 'build', '__pycache__', 'public',
    'venv', 'env', 'staticfiles', 'media', 'evidence', 'coverage',
    '.next', '.turbo', '.cache',
}

# Explicitly skipped huge non-source files
_SKIP_FILES = {'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml'}

_MAX_FILE_BYTES = 3_000_000  # Very large files (usually generated) are skipped so the scan is not slowed down

_CODE_STATS_CACHE = {'ts': 0.0, 'data': None}
_CODE_STATS_TTL = 20  # Seconds; near-real-time, avoiding frequent repeat scans


def _scan_code_stats():
    started = time.time()
    root = Path(settings.BASE_DIR).parent  # Repository root: contains frontend/ and backend/
    layers = [('frontend', root / 'frontend'), ('backend', root / 'backend')]

    by_lang, by_layer, by_dir = {}, {}, {}
    largest = []
    totals = {'files': 0, 'lines': 0, 'blank': 0, 'size_bytes': 0}

    for layer_name, layer_path in layers:
        if not layer_path.exists():
            continue
        for dirpath, dirnames, filenames in os.walk(layer_path):
            # Prune in place: skip dependency, cache and hidden directories
            dirnames[:] = [d for d in dirnames if d not in _SKIP_DIRS and not d.startswith('.')]
            for fn in filenames:
                if fn in _SKIP_FILES:
                    continue
                ext = os.path.splitext(fn)[1].lower()
                lang = _CODE_LANGUAGES.get(ext)
                if not lang:
                    continue

                fpath = Path(dirpath) / fn
                try:
                    size = fpath.stat().st_size
                    if size > _MAX_FILE_BYTES:
                        continue
                    lines = blank = 0
                    with open(fpath, 'r', encoding='utf-8', errors='ignore') as fh:
                        for line in fh:
                            lines += 1
                            if not line.strip():
                                blank += 1
                except OSError:
                    continue

                totals['files'] += 1
                totals['lines'] += lines
                totals['blank'] += blank
                totals['size_bytes'] += size

                lb = by_lang.setdefault(lang, {'files': 0, 'lines': 0})
                lb['files'] += 1
                lb['lines'] += lines

                la = by_layer.setdefault(layer_name, {'files': 0, 'lines': 0})
                la['files'] += 1
                la['lines'] += lines

                rel = fpath.relative_to(root)
                parts = rel.parts
                # Directory bucket: the first 3 segments (layer/subdirectory/sub-subdirectory), detailed enough without fragmenting
                dir_key = '/'.join(parts[:3]) if len(parts) > 3 else '/'.join(parts[:-1])
                db = by_dir.setdefault(dir_key, {'files': 0, 'lines': 0})
                db['files'] += 1
                db['lines'] += lines

                largest.append((lines, rel.as_posix()))

    largest.sort(reverse=True)

    def _rows(mapping, key_name):
        return [
            {key_name: k, 'files': v['files'], 'lines': v['lines']}
            for k, v in sorted(mapping.items(), key=lambda kv: -kv[1]['lines'])
        ]

    return {
        'generated_at': timezone.now().isoformat(),
        'scan_seconds': round(time.time() - started, 3),
        'totals': {
            'files': totals['files'],
            'lines': totals['lines'],
            'blank': totals['blank'],
            'code': totals['lines'] - totals['blank'],
            'size_bytes': totals['size_bytes'],
        },
        'by_language': _rows(by_lang, 'language'),
        'by_layer': _rows(by_layer, 'layer'),
        'by_directory': _rows(by_dir, 'dir')[:12],
        'largest_files': [{'path': p, 'lines': ln} for ln, p in largest[:10]],
    }


class AdminCodeStatsView(APIView):
    """Admin: scan the project source live and return multi-dimensional file and line counts."""
    permission_classes = [IsAdminUser]

    def get(self, request):
        force = str(request.query_params.get('refresh', '')).lower() in ('1', 'true', 'yes')
        now = time.time()
        fresh = (
            _CODE_STATS_CACHE['data'] is not None
            and (now - _CODE_STATS_CACHE['ts']) < _CODE_STATS_TTL
        )
        if force or not fresh:
            _CODE_STATS_CACHE['data'] = _scan_code_stats()
            _CODE_STATS_CACHE['ts'] = now
            fresh = False

        data = dict(_CODE_STATS_CACHE['data'])
        data['cached'] = bool(fresh and not force)
        return Response(data)


# ══════════════════════════════════════════════════════════════════════════
# Service health check (one-click admin assessment)
# Really probes each of database / Redis / each AI text model / AI image / email for availability.
# Probes are not billed to any user; AI text sends a minimal ping, images only check TCP connectivity (generating one is
# too expensive to test for real), and email posts an empty body to Resend to validate the key (without sending anything).
# ══════════════════════════════════════════════════════════════════════════

# AI text probe result -> a unified status
_AI_STATUS_MAP = {
    'ok': 'ok',
    'ratelimited': 'degraded',
    'auth': 'degraded',
    'reqerror': 'degraded',
    'error': 'down',
    'unconfigured': 'unconfigured',
}


class AdminServiceHealthView(APIView):
    """Admin: probe every critical service's availability in one click.

    GET /api/admin/service-health

    Design principle: the backend returns **structured data only**, with no display copy. The service name comes from
    `key` and the explanation from `reason_code` + `reason` (parameters), all rendered by the frontend's i18n,
    so the Chinese and English copy (and any future language) is maintained in one place in `locales/*/profile.ts`.

    Each item of services[] in the response:
    {
        "key": "ai_gemini", "category": "ai", "required": false,
        "status": "degraded", "latency_ms": 490, "method_key": "ai_ping",
        "reason_code": "ai_auth", "reason": {"http": 403, "body": "..."},
        "model": "gemini-3-flash-preview", "tokens": null
    }
    Frontend: name = t.names[key]; detail = interp(t.reasons[reason_code], reason).
    """
    permission_classes = [IsAdminUser]

    def get(self, request):
        started = time.time()
        services = [
            self._check_database(),
            self._check_redis(),
            self._check_ai_text('ai_text_primary', 'deepseek'),
            self._check_ai_text('ai_gemini', 'gemini'),
            self._check_ai_text('ai_gpt5_4', 'gpt5_4'),
            self._check_ai_text('ai_gpt5_mini', 'gpt5_mini'),
            self._check_ai_text('ai_gpt5_6_sol', 'gpt5_6_sol'),
            self._check_ai_text('ai_gpt5_6_terra', 'gpt5_6_terra'),
            self._check_ai_text('ai_gpt5_6_luna', 'gpt5_6_luna'),
            self._check_flux_image(),
            self._check_email(),
        ]

        summary = {'ok': 0, 'degraded': 0, 'down': 0, 'unconfigured': 0, 'total': len(services)}
        for s in services:
            summary[s['status']] = summary.get(s['status'], 0) + 1

        required_down = any(s['status'] == 'down' and s['required'] for s in services)
        any_bad = any(s['status'] in ('down', 'degraded') for s in services)
        overall = 'down' if required_down else ('degraded' if any_bad else 'ok')

        # Cost of this probe: only the AI text ping consumes provider-side tokens (never billed to any user).
        total_tokens = sum(s['tokens'] for s in services if s.get('tokens'))
        cost = {
            'total_tokens': total_tokens,
            'at_equivalent': total_tokens * 2,        # The project rate is 1 token = 2 AT, shown for reference only and not actually charged
            'ai_probe_count': sum(1 for s in services if s.get('method_key') == 'ai_ping'),
        }

        return Response({
            'checked_at': timezone.now().isoformat(),
            'total_ms': int((time.time() - started) * 1000),
            'overall': overall,
            'summary': summary,
            'cost': cost,
            'services': services,
        })

    # ── helpers ─────────────────────────────────────────────────────────────
    @staticmethod
    def _result(key, category, required, status, latency_ms, method_key,
                reason_code, reason=None, tokens=None, model=None):
        """Structured results. Display copy (name / detail) is not produced here and is left to the frontend's i18n."""
        return {
            'key': key, 'category': category, 'required': required,
            'status': status, 'latency_ms': latency_ms, 'method_key': method_key,
            'reason_code': reason_code, 'reason': reason or {},
            'tokens': tokens, 'model': model,
        }

    def _check_database(self):
        from django.db import connection
        t = time.time()
        try:
            with connection.cursor() as cur:
                cur.execute('SELECT 1')
                cur.fetchone()
            ms = int((time.time() - t) * 1000)
            return self._result('database', 'core', True, 'ok', ms, 'db', 'db_ok')
        except Exception as e:
            return self._result('database', 'core', True, 'down', None, 'db',
                                'exception', {'error': f'{type(e).__name__}: {e}'})

    def _check_redis(self):
        url = os.environ.get('REDIS_URL', '').strip()
        token = os.environ.get('REDIS_TOKEN', '').strip()
        if not url or not token:
            return self._result('redis', 'core', True, 'unconfigured', None, 'redis',
                                'unconfigured', {'vars': 'REDIS_URL / REDIS_TOKEN'})
        t = time.time()
        try:
            from api.core.redis_client import get_redis
            r = get_redis()
            probe_key = f'health:probe:{int(time.time() * 1000)}'
            r.set(probe_key, '1', ex=30)
            val = r.get(probe_key)
            r.delete(probe_key)
            ms = int((time.time() - t) * 1000)
            if str(val) == '1':
                return self._result('redis', 'core', True, 'ok', ms, 'redis', 'redis_ok')
            return self._result('redis', 'core', True, 'degraded', ms, 'redis',
                                'redis_bad_value', {'value': repr(val)})
        except Exception as e:
            return self._result('redis', 'core', True, 'down', None, 'redis',
                                'exception', {'error': f'{type(e).__name__}: {e}'})

    def _check_ai_text(self, key, provider):
        try:
            from api.core.ai_client import AIClient
            client = AIClient(provider)
        except Exception as e:
            return self._result(key, 'ai', False, 'down', None, 'ai_ping',
                                'ai_init_fail', {'error': str(e)})
        t = time.time()
        res = client.ping(timeout=20)
        ms = int((time.time() - t) * 1000)
        ping_status = res.get('status')
        status = _AI_STATUS_MAP.get(ping_status, 'down')
        latency = None if status == 'unconfigured' else ms
        model = client.model or None
        http = res.get('http')
        body = res.get('body')

        if ping_status == 'unconfigured':
            reason_code, reason = 'unconfigured', {'vars': 'API key / base URL'}
        elif ping_status == 'ok':
            reason_code, reason = 'ai_ok', {'http': http}
        elif ping_status == 'auth':
            reason_code, reason = 'ai_auth', {'http': http}
        elif ping_status == 'ratelimited':
            reason_code, reason = 'ai_ratelimited', {'http': http}
        elif ping_status == 'reqerror':
            reason_code, reason = 'ai_reqerror', {'http': http, 'body': body}
        elif http is not None:
            reason_code, reason = 'ai_http_error', {'http': http, 'body': body}
        else:
            reason_code, reason = 'exception', {'error': res.get('error') or 'unknown'}

        return self._result(key, 'ai', False, status, latency, 'ai_ping',
                            reason_code, reason, tokens=res.get('tokens'), model=model)

    def _check_flux_image(self):
        url = os.environ.get('FLUX2_PRO_URL', '').strip()
        key_cfg = os.environ.get('FLUX2_PRO_KEY', '').strip()
        if not url or not key_cfg:
            return self._result('ai_image', 'ai', False, 'unconfigured', None, 'tcp',
                                'unconfigured', {'vars': 'FLUX2_PRO_URL / FLUX2_PRO_KEY'})
        parsed = urlparse(url)
        host = parsed.hostname
        port = parsed.port or (443 if parsed.scheme == 'https' else 80)
        if not host:
            return self._result('ai_image', 'ai', False, 'down', None, 'tcp', 'bad_url', {'url': url})
        t = time.time()
        try:
            sock = socket.create_connection((host, port), timeout=8)
            sock.close()
            ms = int((time.time() - t) * 1000)
            return self._result('ai_image', 'ai', False, 'ok', ms, 'tcp',
                                'tcp_ok', {'host': host, 'port': port})
        except Exception as e:
            return self._result('ai_image', 'ai', False, 'down', None, 'tcp',
                                'exception', {'error': f'{type(e).__name__}: {e}'})

    def _check_email(self):
        key_cfg = os.environ.get('RESEND_API_KEY', '').strip()
        if not key_cfg:
            return self._result('email', 'email', False, 'unconfigured', None, 'email_validate',
                                'unconfigured', {'vars': 'RESEND_API_KEY'})
        t = time.time()
        try:
            # Deliberately POST an empty body with no recipient: a valid key gives 422/400 (blocked by validation, so nothing is really sent);
            # an invalid key gives 401/403. That validates the key without sending any mail.
            # GET /domains is not used to probe: a Resend key with send-only permission gets a 401 on /domains, which would be a false negative.
            r = requests.post('https://api.resend.com/emails',
                              headers={'Authorization': f'Bearer {key_cfg}', 'Content-Type': 'application/json'},
                              json={}, timeout=10)
        except requests.exceptions.RequestException as e:
            return self._result('email', 'email', False, 'down', None, 'email_validate',
                                'exception', {'error': f'{type(e).__name__}: {e}'})
        ms = int((time.time() - t) * 1000)
        if r.status_code in (400, 422):
            return self._result('email', 'email', False, 'ok', ms, 'email_validate',
                                'email_ok', {'http': r.status_code})
        if r.status_code < 300:
            return self._result('email', 'email', False, 'ok', ms, 'email_validate',
                                'email_reachable', {'http': r.status_code})
        if r.status_code in (401, 403):
            return self._result('email', 'email', False, 'degraded', ms, 'email_validate',
                                'email_auth', {'http': r.status_code})
        if r.status_code == 429:
            return self._result('email', 'email', False, 'degraded', ms, 'email_validate',
                                'email_ratelimited', {'http': r.status_code})
        return self._result('email', 'email', False, 'degraded', ms, 'email_validate',
                            'email_http', {'http': r.status_code, 'body': r.text[:120]})
