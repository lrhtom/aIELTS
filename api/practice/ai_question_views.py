"""AI question bank REST endpoints: list / detail / submit an answer (overwriting) / delete.

Async generation model
----------------------
`spawn_ai_generation` inserts a placeholder AIQuestion (status='generating')
and runs the actual AI call on a background daemon thread. The synchronous view
returns the question id immediately so the browser can navigate straight to the
AI bank; the bank polls and reveals the row when status flips to 'ready' (or
'failed' + `error_message` if AI blew up).

This makes the tab-close-during-generation problem go away — AT deduction and
content persistence happen entirely server-side, decoupled from whether the
client is still around.
"""
import os
import threading
import traceback
from datetime import timedelta
from django.conf import settings
from django.db import connections, transaction
from django.db.models import F, Q
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from api.models import AIQuestion


def _cleanup_question_files(q: AIQuestion) -> None:
    """Delete media files owned by this AIQuestion.

    Handles both writing/chart:map (top-level mapImagePath) and listening/map
    questions (top-level mapImagePath surfaced by the listening pipeline plus
    nested map.imagePath entries as a defensive walk).
    Safe-path guard: only unlink files that resolve under MEDIA_ROOT/maps/.
    """
    content = q.content_json or {}
    paths: set[str] = set()

    top = content.get('mapImagePath') if isinstance(content, dict) else None
    if isinstance(top, str) and top:
        paths.add(top)
    elif isinstance(top, list):
        for p in top:
            if isinstance(p, str) and p:
                paths.add(p)

    # Walk nested structure: listening single map stores it at
    # content.map.imagePath; full-test at content.sections[i].subsections[j].map.imagePath.
    def _walk(node) -> None:
        if isinstance(node, dict):
            m = node.get('map')
            if isinstance(m, dict):
                p = m.get('imagePath')
                if isinstance(p, str) and p:
                    paths.add(p)
            for v in node.values():
                _walk(v)
        elif isinstance(node, list):
            for v in node:
                _walk(v)

    _walk(content)

    if not paths:
        return

    media_root = os.path.realpath(settings.MEDIA_ROOT)
    maps_root = os.path.realpath(os.path.join(media_root, 'maps'))
    for rel_path in paths:
        try:
            target = os.path.realpath(os.path.join(media_root, rel_path))
            # Ensure target is strictly inside maps_root (defence against ../ paths)
            if not target.startswith(maps_root + os.sep) and target != maps_root:
                continue
            if os.path.isfile(target):
                os.unlink(target)
                # Best-effort: remove empty user dir
                parent = os.path.dirname(target)
                if os.path.isdir(parent) and not os.listdir(parent):
                    os.rmdir(parent)
        except Exception as e:
            # Never let cleanup failure block the delete of the DB row.
            print(f'[AIQuestion] [WARN] file cleanup failed for {rel_path}: {e}')


_VALID_SKILLS = {AIQuestion.SKILL_READING, AIQuestion.SKILL_LISTENING, AIQuestion.SKILL_WRITING, AIQuestion.SKILL_SPEAKING}
# Skills the bank list can filter by: the four skills plus the full-mock container row
_LISTABLE_SKILLS = _VALID_SKILLS | {AIQuestion.SKILL_MOCK}
# Skills that can become a site-wide template: the four skills only. A full mock is a container with a parent row
# and 4 children, so copying one means copying the children too, each with its own exam state machine - too heavy semantically, so it is explicitly excluded.
_TEMPLATABLE_SKILLS = _VALID_SKILLS


def _serialize_summary(q: AIQuestion, *, viewer=None) -> dict:
    # description lives in content_json (schema-free) and the list view needs to show it to the user too
    content = q.content_json or {}
    description = ''
    if isinstance(content, dict):
        raw_desc = content.get('description')
        if isinstance(raw_desc, str):
            description = raw_desc.strip()[:500]
    data = {
        'id': q.id,
        'skill': q.skill,
        'subtype': q.subtype,
        'title': q.title,
        'description': description,
        'status': q.status,
        'errorMessage': q.error_message or '',
        'isFavorite': q.favorited_at is not None,
        'favoritedAt': q.favorited_at.isoformat() if q.favorited_at else None,
        'isAnswered': q.user_answer_json is not None,
        # For speaking: userAnswer exists from the first turn, but it only counts as 'has a result' once a summary is generated
        'hasFeedback': q.ai_feedback_json is not None,
        'answeredAt': q.answered_at.isoformat() if q.answered_at else None,
        'lastAttemptAt': q.last_attempt_at.isoformat() if q.last_attempt_at else None,
        'createdAt': q.created_at.isoformat() if q.created_at else None,
        'isTemplate': q.is_template,
        # Copies carry this so the frontend can label them 'from a template question'
        'templateSourceId': q.template_source_id,
        # Someone else's template appears in your list too but cannot be deleted, favorited or answered directly - the frontend uses this to switch its buttons
        'isOwner': (viewer is not None and q.user_id == viewer.id),
    }
    if q.skill == AIQuestion.SKILL_MOCK:
        # A function-level import avoids a module-level cycle between mock_views and ai_question_views
        from api.practice.mock_views import mock_list_snapshot
        snapshot = mock_list_snapshot(q)
        data['mock'] = snapshot
        # The parent row's status field is not maintained live; the card display aggregates from the children
        data['status'] = snapshot['derivedStatus']
    else:
        # Same for a full writing set (Task 1 + Task 2): the parent makes no AI call and its state follows the two children
        from api.practice.writing_full_views import is_writing_full, writing_full_snapshot
        if is_writing_full(q):
            snapshot = writing_full_snapshot(q)
            data['writingFull'] = snapshot
            data['status'] = snapshot['derivedStatus']
            data['isAnswered'] = snapshot['answeredCount'] >= 2
            data['hasFeedback'] = snapshot['gradedCount'] >= 2
    return data


def _serialize_detail(q: AIQuestion, *, viewer=None) -> dict:
    data = _serialize_summary(q, viewer=viewer)
    data['content'] = q.content_json or {}
    data['userAnswer'] = q.user_answer_json
    data['aiFeedback'] = q.ai_feedback_json
    return data


def create_ai_question(*, user, skill: str, content: dict, title: str = '', subtype: str = '', custom_title: str | None = None, parent: AIQuestion | None = None) -> AIQuestion:
    """Called by the reading/listening/writing generation views: persist the generated result and return the stored AIQuestion.

    A non-empty custom_title overrides the AI's title.
    A non-null parent means this row is a full-mock child (which never appears in the ordinary per-skill bank tabs).
    """
    if skill not in _VALID_SKILLS:
        raise ValueError(f'Invalid skill: {skill}')
    effective = ((custom_title or '').strip() or title or '')[:300]
    return AIQuestion.objects.create(
        user=user,
        parent=parent,
        skill=skill,
        subtype=(subtype or '')[:50],
        title=effective,
        content_json=content or {},
        status=AIQuestion.STATUS_READY,
    )


def spawn_ai_generation(*, user, skill: str, subtype: str, placeholder_title: str, generator, custom_title: str | None = None, parent: AIQuestion | None = None):
    """Insert a placeholder AIQuestion row, kick off `generator` on a background
    daemon thread, return the row synchronously.

    :param generator: callable that receives the AIQuestion row and must return
        a `(title, content_dict)` tuple on success. Any raised exception marks
        the row as failed and stores the message.
    :param custom_title: a user-supplied question name. When set:
        - it is used for the display right from the placeholder stage (the 'generating' card shows the user's name)
        - and it also overrides the title the generator returns once the AI has finished
        When absent -> the old behaviour (a 'generating' placeholder, then the AI's title)

    Thread rules:
      - We're not in Celery-land, so we borrow a daemon thread. Daemon = True
        so gunicorn worker recycling doesn't get stuck waiting on a hung AI
        request.
      - `connections.close_all()` at the end returns the DB connection to the
        pool. Without it, thread-local connections leak until GC.
    """
    if skill not in _VALID_SKILLS:
        raise ValueError(f'Invalid skill: {skill}')

    custom_title = (custom_title or '').strip()
    effective_placeholder = (custom_title or placeholder_title or '生成中...')[:300]

    question = AIQuestion.objects.create(
        user=user,
        parent=parent,
        skill=skill,
        subtype=(subtype or '')[:50],
        title=effective_placeholder,
        content_json={},
        status=AIQuestion.STATUS_GENERATING,
    )
    question_id = question.id

    def _run():
        try:
            title, content = generator(question)
            # AI generation takes minutes, so the thread's Aiven connection has almost certainly been dropped as idle by
            # the other end (wait_timeout -> OperationalError 2006 'server has gone away').
            # Force a fresh connection before writing the result, or a successful generation is lost entirely at the persistence step.
            connections.close_all()
            # With a custom_title the user's input wins; otherwise use the AI's title or the placeholder
            final_title = (custom_title or title or '')[:300] or question.title
            AIQuestion.objects.filter(pk=question_id).update(
                title=final_title,
                content_json=content or {},
                status=AIQuestion.STATUS_READY,
                error_message='',
            )
        except Exception as exc:
            print(f'[AIQuestion async] generation failed q={question_id}: {exc!r}')
            traceback.print_exc()
            try:
                # Likewise: writing the failure state also needs a fresh connection, or the record is stuck in generating
                # until the 30-minute timeout reports 'generation timed out' and the real cause is hidden.
                connections.close_all()
                AIQuestion.objects.filter(pk=question_id).update(
                    status=AIQuestion.STATUS_FAILED,
                    error_message=str(exc)[:2000],
                )
            except Exception as save_err:
                print(f'[AIQuestion async] CRITICAL: 连失败状态都写不进去 q={question_id}: {save_err!r}')
        finally:
            try:
                connections.close_all()
            except Exception:
                pass

    thread = threading.Thread(target=_run, name=f'aigen-{question_id}', daemon=True)
    thread.start()
    return question


def _stale_generation_reap(user):
    """Sweep the caller's own rows: anything stuck in 'generating' for > 30 min
    is upgraded to 'failed' so the list endpoint never leaves the UI polling
    forever on a thread that died silently.
    """
    cutoff = timezone.now() - timedelta(minutes=30)
    # A mock parent row has no generation thread of its own - its state is aggregated from the children, so it is not swept for timeouts
    # (the children themselves are swept normally here, and the aggregate state becomes failed as a result).
    AIQuestion.objects.filter(
        user=user,
        status=AIQuestion.STATUS_GENERATING,
        created_at__lt=cutoff,
    ).exclude(skill=AIQuestion.SKILL_MOCK).update(
        status=AIQuestion.STATUS_FAILED,
        error_message='生成超时（未在 30 分钟内完成）。',
    )


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def list_ai_questions(request):
    # Auto-expire generations stuck in 'generating' for too long so the UI
    # never polls a dead row indefinitely.
    _stale_generation_reap(request.user)

    skill = (request.GET.get('skill') or '').strip().lower()
    # Full-mock children appear only in the mock exam hub and are always hidden from the per-skill tabs (the parent row itself has parent NULL)
    # Your own questions plus the site template questions (a template may belong to any admin but is visible to everyone)
    qs = AIQuestion.objects.filter(
        Q(user=request.user) | Q(is_template=True),
        parent__isnull=True,
    )
    if skill in _LISTABLE_SKILLS:
        qs = qs.filter(skill=skill)

    answered_param = (request.GET.get('answered') or '').strip().lower()
    if answered_param == 'true':
        qs = qs.exclude(user_answer_json__isnull=True)
    elif answered_param == 'false':
        qs = qs.filter(user_answer_json__isnull=True)

    status_param = (request.GET.get('status') or '').strip().lower()
    if status_param in {'generating', 'ready', 'failed'}:
        qs = qs.filter(status=status_param)

    # Templates are always pinned to the top; then favorites (most recently favorited first); everything else by descending creation time.
    qs = qs.order_by('-is_template', F('favorited_at').desc(nulls_last=True), '-created_at')

    items = [_serialize_summary(q, viewer=request.user) for q in qs[:200]]
    return Response({'items': items, 'count': len(items)})


@api_view(['GET', 'DELETE'])
@permission_classes([IsAuthenticated])
def ai_question_detail(request, pk: int):
    try:
        # Read access: your own questions, or any site template question (templates are visible to everyone)
        q = AIQuestion.objects.get(Q(user=request.user) | Q(is_template=True), pk=pk)
    except AIQuestion.DoesNotExist:
        return Response({'error': '题目不存在'}, status=404)

    if request.method == 'DELETE':
        if q.user_id != request.user.id:
            return Response({'error': '只能删除自己的题目。'}, status=403)
        if q.is_template:
            return Response({'error': '这道题是全站模板题，请先取消模板再删除。'}, status=403)
        if q.parent_id:
            return Response({'error': '成套题目的子题不能单独删除，请删除整套。'}, status=403)
        # Containers with children (full mock / full writing set): clean up each child's on-disk files (map PNGs and so on) before the cascade delete
        if q.skill == AIQuestion.SKILL_MOCK or q.children.exists():
            for child in q.children.all():
                _cleanup_question_files(child)
        # A template copy shares one content_json with the original, including the same map PNG path.
        # Cleaning files when deleting the copy would delete the original's image, and vice versa.
        # Whenever this row is in a copy relationship with another, leave the files to the other one.
        if not q.template_source_id and not q.template_copies.exists():
            _cleanup_question_files(q)
        q.delete()
        return Response({'ok': True})

    return Response(_serialize_detail(q, viewer=request.user))


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def submit_ai_question(request, pk: int):
    """Submit an answer, overwriting the previous result."""
    try:
        q = AIQuestion.objects.get(pk=pk, user=request.user)
    except AIQuestion.DoesNotExist:
        return Response({'error': '题目不存在'}, status=404)

    if q.skill == AIQuestion.SKILL_MOCK:
        # A parent row's user_answer_json is the exam state machine and may only be changed through the mock endpoints
        return Response({'error': '全套模拟请通过模拟考大厅作答。'}, status=403)
    if q.parent_id:
        # Full-mock children are subject to the exam state machine's gate (not startable early, refused once timed out or finished)
        from api.practice.mock_views import check_mock_child_submittable
        gate_error = check_mock_child_submittable(q)
        if gate_error:
            return Response({'error': gate_error, 'mockGate': True}, status=403)

    user_answer = request.data.get('userAnswer')
    if user_answer is None:
        return Response({'error': '缺少 userAnswer'}, status=400)

    ai_feedback = request.data.get('aiFeedback')

    now = timezone.now()
    q.user_answer_json = user_answer
    if ai_feedback is not None:
        q.ai_feedback_json = ai_feedback
    if q.answered_at is None:
        q.answered_at = now
    q.last_attempt_at = now
    q.save(update_fields=['user_answer_json', 'ai_feedback_json', 'answered_at', 'last_attempt_at'])

    return Response(_serialize_detail(q, viewer=request.user))


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def toggle_ai_question_favorite(request, pk: int):
    """Favorite or unfavorite. favorited_at records when, driving the list's 'most recently favorited first' ordering."""
    try:
        q = AIQuestion.objects.get(pk=pk, user=request.user)
    except AIQuestion.DoesNotExist:
        return Response({'error': '题目不存在'}, status=404)

    q.favorited_at = None if q.favorited_at else timezone.now()
    q.save(update_fields=['favorited_at'])
    return Response(_serialize_detail(q, viewer=request.user))


# -- Site-wide template question -------------------------------------------

_TEMPLATE_COPY_FIELDS = ('skill', 'subtype', 'content_json')


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def set_ai_question_template(request, pk: int):
    """An admin makes a question the site-wide template, or clears it. At most one per skill; setting a new one displaces the old.

    body: {"on": true|false} (omitted = true)
    """
    if not (request.user.is_staff or request.user.is_superuser):
        return Response({'error': '仅管理员可设置全站模板题。'}, status=403)

    try:
        q = AIQuestion.objects.get(pk=pk)
    except AIQuestion.DoesNotExist:
        return Response({'error': '题目不存在'}, status=404)

    on = request.data.get('on')
    on = True if on is None else bool(on)

    if on:
        if q.skill not in _TEMPLATABLE_SKILLS:
            return Response({'error': '只有听/读/写/说四科可以设为全站模板题。'}, status=400)
        if q.parent_id:
            return Response({'error': '全套模拟的子题不能单独设为模板题。'}, status=400)
        if q.status != AIQuestion.STATUS_READY:
            return Response({'error': '题目还没生成好，不能设为模板题。'}, status=400)
        if q.template_source_id:
            # Making a copy a template would produce 'a copy of a template that is itself a template', tangling the copy chain, so it is blocked outright
            return Response({'error': '这道题本身是模板题的副本，请对原模板操作。'}, status=400)

    with transaction.atomic():
        if on:
            # Demote the old template of the same skill. update() rather than saving row by row, so two cannot both be true under concurrency.
            AIQuestion.objects.filter(skill=q.skill, is_template=True).exclude(pk=q.pk).update(is_template=False)
        AIQuestion.objects.filter(pk=q.pk).update(is_template=on)

    q.refresh_from_db(fields=['is_template'])
    return Response(_serialize_detail(q, viewer=request.user))


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def use_ai_question_template(request, pk: int):
    """Copy a site template question under the caller's name and return the row they can answer directly.

    Why copying is mandatory: an AIQuestion row holds a single user_answer_json, so a shared row would let every
    user's answers overwrite each other. After copying, submit, redo and delete all take the existing paths with no special cases.

    Idempotent: a given user copies a given template only once (deduplicated on template_source), so repeated clicks do not pile up cards.
    The template's own author gets the original row back rather than a copy of their own work.
    """
    try:
        tpl = AIQuestion.objects.get(pk=pk, is_template=True)
    except AIQuestion.DoesNotExist:
        return Response({'error': '模板题不存在'}, status=404)

    if tpl.user_id == request.user.id:
        return Response(_serialize_detail(tpl, viewer=request.user))

    existing = AIQuestion.objects.filter(
        user=request.user, template_source=tpl, parent__isnull=True,
    ).order_by('id').first()
    if existing:
        return Response(_serialize_detail(existing, viewer=request.user))

    with transaction.atomic():
        copy = AIQuestion.objects.create(
            user=request.user,
            template_source=tpl,
            title=tpl.title,
            status=AIQuestion.STATUS_READY,
            **{f: getattr(tpl, f) for f in _TEMPLATE_COPY_FIELDS},
        )
        # Container questions (a full writing set, Task 1 + Task 2): the children have to be copied too, otherwise the
        # copy's content_json.parts still points at the original author's child rows - anyone else opening it gets a 404,
        # and two people's essays end up written to the same row.
        children = list(tpl.children.all().order_by('id'))
        if children:
            id_map = {}
            for child in children:
                child_copy = AIQuestion.objects.create(
                    user=request.user,
                    parent=copy,
                    template_source=child,
                    title=child.title,
                    status=child.status,
                    error_message=child.error_message,
                    **{f: getattr(child, f) for f in _TEMPLATE_COPY_FIELDS},
                )
                id_map[child.id] = child_copy.id
            content = dict(copy.content_json or {})
            parts = {k: id_map.get(v, v) for k, v in (content.get('parts') or {}).items()}
            content['parts'] = parts
            copy.content_json = content
            copy.save(update_fields=['content_json'])

    return Response(_serialize_detail(copy, viewer=request.user), status=201)
