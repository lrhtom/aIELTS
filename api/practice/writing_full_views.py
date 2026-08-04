"""Full writing set (Task 1 + Task 2).

The structure copies the full mock's parent/child rows, narrowed to the writing skill:
  parent row  skill='writing', subtype='full', parent=NULL  -> the card in the bank
  child rows  Task1(chart:*) / Task2(task2:*), parent=the parent row  -> reusing the two existing answering pages

Why not 'two questions in one row': the Task 1 chart page and the Task 2 essay page each have a complete
answering and marking flow (chart_practice_page / task2_practice_page + writing_correction).
Splitting into two child rows reuses those as they are; one row for two questions would mean rewriting both flows.

The difference from the full mock: there is **no** exam state machine here - untimed, unordered, and repeatable.
`check_mock_child_submittable` only intervenes when parent.skill=='mock', so these child rows are allowed through
on submit naturally, with no special case needed.
"""
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from api.core.rate_limit import check_rate_limit
from api.models import AIQuestion
from api.practice.writing_chart_views import spawn_chart_task1
from api.practice.writing_task2_views import spawn_task2

# Matching the mock's Task 1 random pool: ordinary charts dominate, with map/flowchart rare (following the real exam's distribution)
_TASK1_RANDOM_POOL = ['line', 'bar', 'pie', 'horizontal', 'table', 'mixed'] * 2 + ['flowchart', 'map']
_TASK1_VALID_TYPES = {'line', 'bar', 'pie', 'horizontal', 'table', 'mixed', 'flowchart', 'map'}

WRITING_FULL_SUBTYPE = 'full'


def _resolve_task1_type(raw) -> str:
    """random is resolved at acceptance time and written into the parent row's snapshot, so a later regeneration matches the first type."""
    import random
    t = str(raw or 'random').strip().lower()
    return t if t in _TASK1_VALID_TYPES else random.choice(_TASK1_RANDOM_POOL)


def build_writing_full_config(data: dict) -> dict:
    return {
        'task1Type': _resolve_task1_type(data.get('task1Type') or data.get('type')),
        'task2Type': str(data.get('task2Type') or 'opinion').strip().lower(),
        'task2TopicCategory': str(data.get('task2TopicCategory') or 'all').strip().lower(),
        'customPrompt': str(data.get('customPrompt') or '')[:2000],
    }


def spawn_writing_full(*, user, provider: str, data: dict) -> AIQuestion:
    """Create the parent row, start the two children generating asynchronously, and return the parent row synchronously."""
    config = build_writing_full_config(data)
    custom_title = (data.get('customName') or data.get('customTitle') or '').strip()

    parent = AIQuestion.objects.create(
        user=user,
        skill=AIQuestion.SKILL_WRITING,
        subtype=WRITING_FULL_SUBTYPE,
        title=(custom_title or 'IELTS Writing 全套练习 (Task 1 + Task 2)')[:300],
        content_json={
            'description': data.get('customDescription') or data.get('description') or '',
            'config': config,
            'parts': {},
        },
        # The parent row makes no AI call of its own; its state is aggregated from the two children (see writing_full_snapshot)
        status=AIQuestion.STATUS_READY,
    )

    common = {'customPrompt': config['customPrompt']}
    t1 = spawn_chart_task1(
        user=user, provider=provider, parent=parent,
        params={'type': config['task1Type'], **common},
    )
    t2 = spawn_task2(
        user=user, provider=provider, parent=parent,
        params={'type': config['task2Type'], 'topic_category': config['task2TopicCategory'], **common},
    )

    content = parent.content_json
    content['parts'] = {'task1': t1.id, 'task2': t2.id}
    parent.content_json = content
    parent.save(update_fields=['content_json'])
    return parent


def _children(parent: AIQuestion) -> dict[str, AIQuestion | None]:
    parts = ((parent.content_json or {}).get('parts') or {})
    rows = {r.id: r for r in AIQuestion.objects.filter(parent=parent)}
    return {slot: rows.get(parts.get(slot)) for slot in ('task1', 'task2')}


def _child_view(row: AIQuestion | None) -> dict:
    if row is None:
        return {'id': None, 'status': AIQuestion.STATUS_GENERATING, 'title': '', 'subtype': '',
                'isAnswered': False, 'hasFeedback': False, 'errorMessage': ''}
    return {
        'id': row.id,
        'status': row.status,
        'title': row.title,
        'subtype': row.subtype,
        'isAnswered': row.user_answer_json is not None,
        'hasFeedback': row.ai_feedback_json is not None,
        'errorMessage': row.error_message or '',
    }


def writing_full_snapshot(parent: AIQuestion) -> dict:
    """Aggregate snapshot for the parent card and hub. The parent's status field is not maintained live; the children are authoritative."""
    children = _children(parent)
    views = {slot: _child_view(row) for slot, row in children.items()}
    statuses = [v['status'] for v in views.values()]
    if any(s == AIQuestion.STATUS_FAILED for s in statuses):
        derived = AIQuestion.STATUS_FAILED
    elif any(s == AIQuestion.STATUS_GENERATING for s in statuses):
        derived = AIQuestion.STATUS_GENERATING
    else:
        derived = AIQuestion.STATUS_READY
    return {
        'derivedStatus': derived,
        'tasks': views,
        'answeredCount': sum(1 for v in views.values() if v['isAnswered']),
        'gradedCount': sum(1 for v in views.values() if v['hasFeedback']),
    }


def is_writing_full(q: AIQuestion) -> bool:
    return q.skill == AIQuestion.SKILL_WRITING and q.subtype == WRITING_FULL_SUBTYPE and q.parent_id is None


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def generate_writing_full(request):
    """Accept a full writing set generation: insert the parent row plus two placeholder children and return 202 immediately."""
    limit_resp = check_rate_limit(request.user.id, 'writing_full_generate', max_calls=5, window=60)
    if limit_resp:
        return limit_resp
    try:
        parent = spawn_writing_full(
            user=request.user,
            provider=request.headers.get('X-AI-Provider', 'deepseek'),
            data=request.data or {},
        )
    except Exception as exc:  # noqa: BLE001 - the same error shape as the other generation endpoints in this directory
        import traceback
        return Response({'error': str(exc), 'trace': traceback.format_exc()}, status=500)
    return Response({
        'aiQuestionId': parent.id,
        'status': parent.status,
        'title': parent.title,
        **writing_full_snapshot(parent),
    }, status=202)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def writing_full_detail(request, pk: int):
    """Hub page polling: how far each of the two children has got through generation, answering and marking."""
    try:
        parent = AIQuestion.objects.get(pk=pk, user=request.user, skill=AIQuestion.SKILL_WRITING)
    except AIQuestion.DoesNotExist:
        return Response({'error': '题目不存在'}, status=404)
    if not is_writing_full(parent):
        return Response({'error': '这不是写作全套练习。'}, status=400)
    return Response({
        'id': parent.id,
        'title': parent.title,
        'createdAt': parent.created_at.isoformat() if parent.created_at else None,
        **writing_full_snapshot(parent),
    })
