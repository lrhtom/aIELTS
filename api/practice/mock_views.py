"""Full mock exam - generation orchestration plus the exam state machine endpoints.

Data structures (AIQuestion is reused, no new tables):
  Parent row AIQuestion(skill='mock')
    content_json     = {'kind': 'mock', 'config': {...snapshot of the generation config...},
                        'parts': {slot: {'questionId': int|None}}}
    user_answer_json = {'exam': {part: {'status', 'startedAt', 'deadline', ...}}}
                       -- exam progress, with the server as the authoritative wall clock (the basis for resuming after a refresh and scoring 0 on exit)
    ai_feedback_json = the score report (written by finalize: four skill bands plus the overall)
  Child rows = full listening / full reading / Task 1 chart / Task 2 / speaking session (parent FK, cascade delete).

Generation slots : listening / reading / writingTask1 / writingTask2 (+ speaking, created lazily)
Exam parts       : listening -> reading -> writing (T1+T2 share one timer) -> speaking, order enforced.

Exam rules (user specification, 2026-07):
  listening 32min / reading 60min / writing 60min (both essays on one timer); speaking has no overall limit (the frontend enforces the 5-second reaction rule);
  each skill can be attempted once; a refresh resumes an in-progress attempt (the deadline is a server wall clock); exiting scores 0 (the forfeit endpoint).
"""
import random
from datetime import timedelta

from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from api.core.rate_limit import check_rate_limit
from api.models import AIQuestion
from api.practice.ai_question_views import _cleanup_question_files
from api.practice.listening_views import spawn_full_listening
from api.practice.reading_views import spawn_full_reading
from api.practice.writing_chart_views import spawn_chart_task1
from api.practice.writing_task2_views import spawn_task2

MOCK_PART_ORDER = ['listening', 'reading', 'writing', 'speaking']

# Duration of each part in seconds; speaking is None = no overall limit (only the frontend's 5-second reaction rule)
MOCK_PART_DURATION_SEC = {
    'listening': 32 * 60,
    'reading': 60 * 60,
    'writing': 60 * 60,
    'speaking': None,
}
# Submission grace: how long after the deadline a submission is still accepted (headroom for the frontend's auto-submit plus network latency)
MOCK_DEADLINE_GRACE_SEC = 60

MOCK_GEN_SLOTS = ['listening', 'reading', 'writingTask1', 'writingTask2']

# Task 1 random pool: ordinary charts dominate, with map/flowchart rare (matching the real exam's distribution)
_TASK1_RANDOM_POOL = ['line', 'bar', 'pie', 'horizontal', 'table', 'mixed'] * 2 + ['flowchart', 'map']
_TASK1_VALID_TYPES = {'line', 'bar', 'pie', 'horizontal', 'table', 'mixed', 'flowchart', 'map'}

TERMINAL_STATES = {'submitted', 'forfeited', 'expired'}

# child row skill -> exam part
_SKILL_TO_PART = {
    AIQuestion.SKILL_LISTENING: 'listening',
    AIQuestion.SKILL_READING: 'reading',
    AIQuestion.SKILL_WRITING: 'writing',
    AIQuestion.SKILL_SPEAKING: 'speaking',
}


# -- Internal helpers ---------------------------------

def _get_parent(user, pk: int, *, for_update: bool = False) -> AIQuestion:
    qs = AIQuestion.objects.select_for_update() if for_update else AIQuestion.objects
    return qs.get(pk=pk, user=user, skill=AIQuestion.SKILL_MOCK)


def _children_map(parent: AIQuestion) -> dict[str, AIQuestion | None]:
    """slot -> child row, resolved through the questionId recorded in content_json.parts."""
    parts = ((parent.content_json or {}).get('parts') or {})
    rows = {r.id: r for r in AIQuestion.objects.filter(parent=parent)}
    out: dict[str, AIQuestion | None] = {}
    for slot, meta in parts.items():
        qid = (meta or {}).get('questionId')
        out[slot] = rows.get(qid)
    return out


def _gen_status_for_part(part: str, children: dict) -> str:
    """Generation state of an exam part: writing needs both T1 and T2 ready; speaking draws its questions at start time and is always ready."""
    if part == 'listening':
        rows = [children.get('listening')]
    elif part == 'reading':
        rows = [children.get('reading')]
    elif part == 'writing':
        rows = [children.get('writingTask1'), children.get('writingTask2')]
    else:
        return AIQuestion.STATUS_READY
    statuses = [r.status if r else AIQuestion.STATUS_FAILED for r in rows]
    if any(s == AIQuestion.STATUS_FAILED for s in statuses):
        return AIQuestion.STATUS_FAILED
    if all(s == AIQuestion.STATUS_READY for s in statuses):
        return AIQuestion.STATUS_READY
    return AIQuestion.STATUS_GENERATING


def _aggregate_parent_status(children: dict) -> str:
    statuses = [children[s].status if children.get(s) else AIQuestion.STATUS_FAILED for s in MOCK_GEN_SLOTS]
    if any(s == AIQuestion.STATUS_FAILED for s in statuses):
        return AIQuestion.STATUS_FAILED
    if all(s == AIQuestion.STATUS_READY for s in statuses):
        return AIQuestion.STATUS_READY
    return AIQuestion.STATUS_GENERATING


def _part_fully_answered(part: str, children: dict) -> bool:
    if part == 'listening' or part == 'reading':
        child = children.get(part)
        return bool(child and child.user_answer_json is not None)
    if part == 'writing':
        t1, t2 = children.get('writingTask1'), children.get('writingTask2')
        return bool(t1 and t1.user_answer_json is not None and t2 and t2.user_answer_json is not None)
    if part == 'speaking':
        child = children.get('speaking')
        return bool(child and child.ai_feedback_json is not None)
    return False


def _part_partially_answered(part: str, children: dict) -> bool:
    if part == 'writing':
        t1, t2 = children.get('writingTask1'), children.get('writingTask2')
        return bool((t1 and t1.user_answer_json is not None) or (t2 and t2.user_answer_json is not None))
    return _part_fully_answered(part, children)


def _settle_exam(parent: AIQuestion, children: dict) -> tuple[dict, bool]:
    """Settle on read:
    - in_progress with every child row submitted -> submitted (children submit through their own endpoints, so the parent can only converge on read)
    - in_progress and past deadline + grace -> submitted if anything was answered (unanswered counts as 0), expired if entirely blank
    speaking has no deadline and only advances via 'a summary exists -> submitted'.
    Returns (exam, changed).
    """
    exam = dict(((parent.user_answer_json or {}).get('exam')) or {})
    changed = False
    now = timezone.now()
    for part in MOCK_PART_ORDER:
        st = dict(exam.get(part) or {})
        if st.get('status') != 'in_progress':
            continue
        if _part_fully_answered(part, children):
            st['status'] = 'submitted'
            st['submittedAt'] = now.isoformat()
            exam[part] = st
            changed = True
            continue
        deadline_raw = st.get('deadline')
        deadline = parse_datetime(deadline_raw) if deadline_raw else None
        if deadline and now > deadline + timedelta(seconds=MOCK_DEADLINE_GRACE_SEC):
            if _part_partially_answered(part, children):
                st['status'] = 'submitted'
                st['submittedAt'] = now.isoformat()
            else:
                st['status'] = 'expired'
                st['expiredAt'] = now.isoformat()
            exam[part] = st
            changed = True
    return exam, changed


def _write_exam(parent: AIQuestion, exam: dict) -> None:
    ua = dict(parent.user_answer_json or {})
    ua['exam'] = exam
    parent.user_answer_json = ua
    parent.save(update_fields=['user_answer_json'])


def _effective_part_status(part: str, exam: dict, children: dict) -> str:
    """Part status, ready for the frontend hub to use directly:
    in_progress / submitted / forfeited / expired (existing exam states)
    generating / gen_failed (generation incomplete or failed)
    locked (an earlier part has not finished) / ready (can be started)
    """
    st = (exam.get(part) or {}).get('status')
    if st in TERMINAL_STATES or st == 'in_progress':
        return st
    gen = _gen_status_for_part(part, children)
    if gen == AIQuestion.STATUS_FAILED:
        return 'gen_failed'
    if gen != AIQuestion.STATUS_READY:
        return 'generating'
    idx = MOCK_PART_ORDER.index(part)
    prev_done = all(
        (exam.get(p) or {}).get('status') in TERMINAL_STATES
        for p in MOCK_PART_ORDER[:idx]
    )
    return 'ready' if prev_done else 'locked'


def _child_view(child: AIQuestion | None) -> dict | None:
    if child is None:
        return None
    band = None
    fb = child.ai_feedback_json
    if isinstance(fb, dict):
        # Each skill uses a different feedback key: listening/reading mock submissions store band, writing corrections store Overall_Band, speaking summaries store overall
        raw_band = fb.get('band') or fb.get('Overall_Band') or fb.get('overallBand') or fb.get('overall')
        try:
            band = float(raw_band) if raw_band is not None else None
        except (TypeError, ValueError):
            band = None
    return {
        'id': child.id,
        'skill': child.skill,
        'subtype': child.subtype,
        'title': child.title,
        'status': child.status,
        'errorMessage': child.error_message or '',
        'isAnswered': child.user_answer_json is not None,
        'hasFeedback': child.ai_feedback_json is not None,
        'band': band,
    }


def _sanitize_config(data) -> dict:
    """Snapshot of the generation config (whitelisted fields). A random task1Type is resolved and fixed here,
    so regenerating a single skill gets the same chart type as the first attempt."""
    difficulty = str(data.get('difficulty') or '7.0')
    absurd = 'true' if str(data.get('absurdMode', 'false')).lower() == 'true' else 'false'
    task1_type = str(data.get('task1Type') or 'random').strip().lower()
    if task1_type not in _TASK1_VALID_TYPES:
        task1_type = random.choice(_TASK1_RANDOM_POOL)
    config = {
        'difficulty': difficulty,
        'absurdMode': absurd,
        'customPrompt': str(data.get('customPrompt') or '')[:2000],
        'readingTopic': str(data.get('readingTopic') or 'random').strip().lower(),
        'task1Type': task1_type,
        'task2Type': str(data.get('task2Type') or 'opinion').strip().lower(),
        'task2TopicCategory': str(data.get('task2TopicCategory') or 'all').strip().lower(),
    }
    for i in (1, 2, 3, 4):
        config[f'scenarioS{i}'] = str(data.get(f'scenarioS{i}') or 'random').strip().lower()
    return config


def _child_params_from_config(config: dict) -> dict[str, dict]:
    base = {
        'difficulty': config.get('difficulty', '7.0'),
        'absurdMode': config.get('absurdMode', 'false'),
        'customPrompt': config.get('customPrompt') or '',
    }
    listening = dict(base)
    for i in (1, 2, 3, 4):
        listening[f'scenarioS{i}'] = config.get(f'scenarioS{i}') or 'random'
    reading = dict(base) | {'topic': config.get('readingTopic') or 'random'}
    writing1 = {'type': config.get('task1Type') or 'line', 'customPrompt': base['customPrompt']}
    writing2 = {
        'type': config.get('task2Type') or 'opinion',
        'topic_category': config.get('task2TopicCategory') or 'all',
        'customPrompt': base['customPrompt'],
    }
    return {'listening': listening, 'reading': reading, 'writingTask1': writing1, 'writingTask2': writing2}


_SLOT_SPAWNERS = {
    'listening': spawn_full_listening,
    'reading': spawn_full_reading,
    'writingTask1': spawn_chart_task1,
    'writingTask2': spawn_task2,
}


def check_mock_child_submittable(child: AIQuestion) -> str | None:
    """Submission gate for a full-mock child row (called by submit_ai_question).

    Returns None to allow; returns a string with the reason to reject (the caller turns it into a 403).
    - part in_progress and within deadline + grace -> allow
    - in_progress but timed out -> settle it while we are here, then reject
    - part already finished: only allow AI feedback to be attached to already-submitted content (late writing corrections / speaking summaries)
    - part not started -> reject (it cannot be attempted early)
    """
    parent = child.parent
    if parent is None or parent.skill != AIQuestion.SKILL_MOCK:
        return None
    part = _SKILL_TO_PART.get(child.skill)
    if part is None:
        return None
    children = _children_map(parent)
    exam, changed = _settle_exam(parent, children)
    if changed:
        _write_exam(parent, exam)
    st = exam.get(part) or {}
    status = st.get('status')
    if status == 'in_progress':
        deadline_raw = st.get('deadline')
        deadline = parse_datetime(deadline_raw) if deadline_raw else None
        if deadline and timezone.now() > deadline + timedelta(seconds=MOCK_DEADLINE_GRACE_SEC):
            exam2, _ = _settle_exam(parent, children)
            _write_exam(parent, exam2)
            return '该部分已超时，无法提交。'
        return None
    if status in TERMINAL_STATES:
        # Late AI feedback (a writing correction or a speaking summary) may be attached to already-submitted content
        return None if child.user_answer_json is not None else '该部分已结束，不能再作答。'
    return '该部分尚未开始，不能作答。'


def mock_list_snapshot(parent: AIQuestion) -> dict:
    """Lightweight snapshot for the bank card: per-slot generation state, the four parts' exam progress, and a derived overall status."""
    children = _children_map(parent)
    exam = dict(((parent.user_answer_json or {}).get('exam')) or {})
    slots = {
        slot: (children[slot].status if children.get(slot) else AIQuestion.STATUS_FAILED)
        for slot in MOCK_GEN_SLOTS
    }
    fb = parent.ai_feedback_json
    return {
        'derivedStatus': _aggregate_parent_status(children),
        'slots': slots,
        'parts': {p: _effective_part_status(p, exam, children) for p in MOCK_PART_ORDER},
        'hasReport': fb is not None,
        'overall': fb.get('overall') if isinstance(fb, dict) else None,
    }


# -- Endpoints ----------------------------------------

@api_view(['POST'])
@permission_classes([IsAuthenticated])
def mock_generate(request):
    """POST /api/mock/generate - create a full mock: the parent row plus 4 AI generations fired off (202).

    Speaking is not generated here: drawing from the real question bank is free and instant, so the session-creation flow handles it when the speaking part starts.
    """
    try:
        limit = check_rate_limit(request.user.id, 'mock_full', max_calls=2, window=600)
        if limit:
            return limit
        # Rough balance pre-check: one paper = 4 generations, so block a user in debt rather than producing half a paper
        if float(request.user.at_balance) <= 0:
            return Response({'error': f'AT 币余额不足({request.user.at_balance})，无法生成全套模拟。'}, status=400)

        provider = request.headers.get('X-AI-Provider', 'deepseek')
        config = _sanitize_config(request.data)
        custom_title = (request.data.get('customName') or request.data.get('customTitle') or '').strip()
        title = custom_title[:300] or f'IELTS 全套模拟 · {timezone.localdate().isoformat()}'

        parent = AIQuestion.objects.create(
            user=request.user,
            skill=AIQuestion.SKILL_MOCK,
            subtype='full',
            title=title,
            content_json={
                'kind': 'mock',
                'config': config,
                'parts': {slot: {'questionId': None} for slot in MOCK_GEN_SLOTS + ['speaking']},
            },
            status=AIQuestion.STATUS_GENERATING,
        )

        params_by_slot = _child_params_from_config(config)
        parts: dict[str, dict] = {}
        try:
            for slot in MOCK_GEN_SLOTS:
                row = _SLOT_SPAWNERS[slot](
                    user=request.user, provider=provider,
                    params=params_by_slot[slot], parent=parent,
                )
                parts[slot] = {'questionId': row.id}
        except Exception as exc:
            # Firing failed: mark the parent failed (already-fired children are left to finish and are cleaned up by the cascade when the set is deleted)
            AIQuestion.objects.filter(pk=parent.pk).update(
                status=AIQuestion.STATUS_FAILED,
                error_message=f'生成点火失败: {exc}'[:2000],
            )
            return Response({'error': f'生成启动失败: {exc}'}, status=500)

        parts['speaking'] = {'questionId': None}
        content = dict(parent.content_json or {})
        content['parts'] = parts
        parent.content_json = content
        parent.save(update_fields=['content_json'])

        return Response({'mockId': parent.id, 'status': parent.status, 'title': parent.title}, status=202)
    except Exception as e:
        return Response({'error': str(e)}, status=500)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def mock_detail(request, pk: int):
    """GET /api/mock/<id> - hub data: generation progress, exam state machine, and each part's entry information.

    Converges on read: the aggregate generation state is written back to the parent row, and timed-out in_progress parts settle to submitted/expired.
    """
    try:
        parent = _get_parent(request.user, pk)
    except AIQuestion.DoesNotExist:
        return Response({'error': '模拟考不存在'}, status=404)

    children = _children_map(parent)

    # write back the generation aggregate (a parent row that failed to fire keeps its hand-written error_message)
    agg = _aggregate_parent_status(children)
    if agg != parent.status:
        AIQuestion.objects.filter(pk=parent.pk).update(status=agg)
        parent.status = agg

    exam, changed = _settle_exam(parent, children)
    if changed:
        _write_exam(parent, exam)

    parts_view: dict[str, dict] = {}
    for part in MOCK_PART_ORDER:
        st = dict(exam.get(part) or {})
        entry: dict = {
            'status': _effective_part_status(part, exam, children),
            'genStatus': _gen_status_for_part(part, children),
            'startedAt': st.get('startedAt'),
            'deadline': st.get('deadline'),
            'submittedAt': st.get('submittedAt'),
        }
        if part == 'writing':
            entry['task1'] = _child_view(children.get('writingTask1'))
            entry['task2'] = _child_view(children.get('writingTask2'))
        else:
            slot = part  # the listening / reading / speaking slots share a name with their part
            entry['child'] = _child_view(children.get(slot))
        parts_view[part] = entry

    return Response({
        'id': parent.id,
        'title': parent.title,
        'status': parent.status,
        'errorMessage': parent.error_message or '',
        'createdAt': parent.created_at.isoformat() if parent.created_at else None,
        'config': (parent.content_json or {}).get('config') or {},
        'order': MOCK_PART_ORDER,
        'durations': MOCK_PART_DURATION_SEC,
        'graceSec': MOCK_DEADLINE_GRACE_SEC,
        'now': timezone.now().isoformat(),
        'parts': parts_view,
        'report': parent.ai_feedback_json,
    })


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def mock_part_start(request, pk: int, part: str):
    """POST /api/mock/<id>/part/<part>/start - start (or resume) a part.

    Idempotent: when already in_progress it returns the existing deadline unchanged, so a refresh or reconnect does not reset the timer.
    Validates: order enforcement (earlier parts must have finished) + this part has finished generating + it has not been attempted.
    """
    if part not in MOCK_PART_ORDER:
        return Response({'error': f'未知部分: {part}'}, status=400)
    try:
        with transaction.atomic():
            parent = _get_parent(request.user, pk, for_update=True)
            children = _children_map(parent)
            exam, _ = _settle_exam(parent, children)

            st = dict(exam.get(part) or {})
            if st.get('status') == 'in_progress':
                _write_exam(parent, exam)  # persist the settlement result while we are here
                return Response({
                    'part': part, 'exam': st, 'resumed': True,
                    'now': timezone.now().isoformat(),
                    'durationSec': MOCK_PART_DURATION_SEC[part],
                })
            if st.get('status') in TERMINAL_STATES:
                return Response({'error': '该部分已结束，不能再作答。'}, status=409)

            idx = MOCK_PART_ORDER.index(part)
            for prev in MOCK_PART_ORDER[:idx]:
                if (exam.get(prev) or {}).get('status') not in TERMINAL_STATES:
                    return Response({'error': '请按顺序作答：前面的部分尚未结束。'}, status=409)
            if _gen_status_for_part(part, children) != AIQuestion.STATUS_READY:
                return Response({'error': '该部分尚未生成完毕。'}, status=409)

            now = timezone.now()
            st = {'status': 'in_progress', 'startedAt': now.isoformat()}
            duration = MOCK_PART_DURATION_SEC[part]
            if duration:
                st['deadline'] = (now + timedelta(seconds=duration)).isoformat()
            exam[part] = st
            _write_exam(parent, exam)

        return Response({
            'part': part, 'exam': st, 'resumed': False,
            'now': timezone.now().isoformat(),
            'durationSec': duration,
        })
    except AIQuestion.DoesNotExist:
        return Response({'error': '模拟考不存在'}, status=404)
    except Exception as e:
        return Response({'error': str(e)}, status=500)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def mock_part_forfeit(request, pk: int, part: str):
    """POST /api/mock/<id>/part/<part>/forfeit - leave mid-exam; this part scores 0."""
    if part not in MOCK_PART_ORDER:
        return Response({'error': f'未知部分: {part}'}, status=400)
    try:
        with transaction.atomic():
            parent = _get_parent(request.user, pk, for_update=True)
            children = _children_map(parent)
            exam, _ = _settle_exam(parent, children)
            st = dict(exam.get(part) or {})
            if st.get('status') != 'in_progress':
                return Response({'error': '该部分不在作答中，无法弃权。'}, status=409)
            st['status'] = 'forfeited'
            st['forfeitedAt'] = timezone.now().isoformat()
            exam[part] = st
            _write_exam(parent, exam)
        return Response({'part': part, 'exam': st})
    except AIQuestion.DoesNotExist:
        return Response({'error': '模拟考不存在'}, status=404)
    except Exception as e:
        return Response({'error': str(e)}, status=500)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def mock_finalize(request, pk: int):
    """POST /api/mock/<id>/finalize - write the score report once all four parts have finished (idempotent).

    body: {'report': {'bands': {part: band}, 'overall': 6.5, ...}}
    The scores are computed by the frontend from each skill's result (the listening/reading conversion tables live on the frontend, matching the single-skill result pages).
    """
    try:
        with transaction.atomic():
            parent = _get_parent(request.user, pk, for_update=True)
            if parent.ai_feedback_json is not None:
                return Response({'report': parent.ai_feedback_json, 'already': True})

            children = _children_map(parent)
            exam, changed = _settle_exam(parent, children)
            if changed:
                _write_exam(parent, exam)
            unfinished = [
                p for p in MOCK_PART_ORDER
                if (exam.get(p) or {}).get('status') not in TERMINAL_STATES
            ]
            if unfinished:
                return Response({'error': f'尚有部分未结束: {", ".join(unfinished)}'}, status=409)

            report = request.data.get('report')
            if not isinstance(report, dict):
                return Response({'error': '缺少 report'}, status=400)
            bands = report.get('bands')
            if not isinstance(bands, dict):
                return Response({'error': 'report.bands 缺失'}, status=400)
            clean_bands = {}
            for p in MOCK_PART_ORDER:
                try:
                    clean_bands[p] = max(0.0, min(9.0, float(bands.get(p, 0) or 0)))
                except (TypeError, ValueError):
                    clean_bands[p] = 0.0
            try:
                overall = max(0.0, min(9.0, float(report.get('overall', 0) or 0)))
            except (TypeError, ValueError):
                overall = 0.0

            stored = {
                'bands': clean_bands,
                'overall': overall,
                'detail': report.get('detail') if isinstance(report.get('detail'), dict) else {},
                'finalizedAt': timezone.now().isoformat(),
            }
            now = timezone.now()
            parent.ai_feedback_json = stored
            if parent.answered_at is None:
                parent.answered_at = now
            parent.last_attempt_at = now
            parent.save(update_fields=['ai_feedback_json', 'answered_at', 'last_attempt_at'])
        return Response({'report': stored, 'already': False})
    except AIQuestion.DoesNotExist:
        return Response({'error': '模拟考不存在'}, status=404)
    except Exception as e:
        return Response({'error': str(e)}, status=500)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def mock_part_regenerate(request, pk: int):
    """POST /api/mock/<id>/regenerate - regenerate a failed slot (body: {'slot': ...}).

    Only allowed when that slot's child row has failed (or is missing) and the corresponding exam part has not started.
    Re-fires from the parent row's config snapshot, so the configuration matches the first attempt (including the already-resolved task1Type).
    """
    slot = str(request.data.get('slot') or '')
    if slot not in MOCK_GEN_SLOTS:
        return Response({'error': f'未知槽位: {slot}'}, status=400)
    try:
        limit = check_rate_limit(request.user.id, 'mock_regen', max_calls=4, window=300)
        if limit:
            return limit
        with transaction.atomic():
            parent = _get_parent(request.user, pk, for_update=True)
            children = _children_map(parent)
            old = children.get(slot)
            if old is not None and old.status != AIQuestion.STATUS_FAILED:
                return Response({'error': '只允许重新生成失败的部分。'}, status=409)
            part = 'writing' if slot.startswith('writingTask') else slot
            exam = dict(((parent.user_answer_json or {}).get('exam')) or {})
            if (exam.get(part) or {}).get('status'):
                return Response({'error': '该部分已开始作答，不能重新生成。'}, status=409)

            config = (parent.content_json or {}).get('config') or {}
            params = _child_params_from_config(config)[slot]
            provider = request.headers.get('X-AI-Provider', 'deepseek')
            row = _SLOT_SPAWNERS[slot](user=request.user, provider=provider, params=params, parent=parent)

            content = dict(parent.content_json or {})
            parts = dict(content.get('parts') or {})
            parts[slot] = {'questionId': row.id}
            content['parts'] = parts
            parent.content_json = content
            parent.status = AIQuestion.STATUS_GENERATING
            parent.error_message = ''
            parent.save(update_fields=['content_json', 'status', 'error_message'])

        if old is not None:
            _cleanup_question_files(old)
            old.delete()
        return Response({'slot': slot, 'questionId': row.id, 'status': row.status}, status=202)
    except AIQuestion.DoesNotExist:
        return Response({'error': '模拟考不存在'}, status=404)
    except Exception as e:
        return Response({'error': str(e)}, status=500)
