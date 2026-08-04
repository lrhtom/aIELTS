"""so sharing one row would let every user's answers overwrite each other.

Orchestration contract for the full writing set (Task 1 + Task 2).
*The background generation thread is disabled by conftest's no_background_generation, so what is verified here is
**acceptance**: whether the parent row and two placeholder children are wired up correctly, whether the parts
"""
from __future__ import annotations

import pytest

from api.models import AIQuestion

pytestmark = [pytest.mark.integration, pytest.mark.db]


def _create(client, **body):
    return client.post('/api/writing/full/generate', body or {'task1Type': 'line'}, format='json')


class TestGenerate:
    def test_creates_parent_and_two_children(self, auth_client):
        client, user = auth_client('writer')
        r = _create(client, task1Type='bar', task2Type='report')
        assert r.status_code == 202, r.data

        parent = AIQuestion.objects.get(pk=r.data['aiQuestionId'])
        assert parent.skill == 'writing'
        assert parent.subtype == 'full'
        assert parent.parent_id is None

        children = list(AIQuestion.objects.filter(parent=parent).order_by('id'))
        assert len(children) == 2
        assert children[0].subtype == 'chart:bar'
        assert children[1].subtype.startswith('task2:')
        assert all(c.user_id == user.id for c in children)

        parts = parent.content_json['parts']
        assert parts['task1'] == children[0].id
        assert parts['task2'] == children[1].id

    def test_random_task1_type_is_pinned_at_creation(self, auth_client):
        client, _ = auth_client('writer2')
        r = _create(client, task1Type='random')
        parent = AIQuestion.objects.get(pk=r.data['aiQuestionId'])
        pinned = parent.content_json['config']['task1Type']
        assert pinned != 'random', 'random 必须在受理时就定型，否则重生成会换题型'
        child = AIQuestion.objects.get(pk=parent.content_json['parts']['task1'])
        assert child.subtype == f'chart:{pinned}'

    def test_children_hidden_from_bank_list_parent_shown(self, auth_client):
        client, _ = auth_client('writer3')
        r = _create(client)
        parent_id = r.data['aiQuestionId']

        listing = client.get('/api/ai-questions/', {'skill': 'writing'})
        ids = [it['id'] for it in listing.data['items']]
        assert ids == [parent_id], '只该看到父卡片，两个子题不进题库列表'

        card = listing.data['items'][0]
        assert card['writingFull']['derivedStatus'] == 'generating'
        assert card['writingFull']['answeredCount'] == 0

    def test_card_status_follows_children(self, auth_client):
        client, _ = auth_client('writer4')
        parent_id = _create(client).data['aiQuestionId']
        AIQuestion.objects.filter(parent_id=parent_id).update(status=AIQuestion.STATUS_READY)

        card = client.get('/api/ai-questions/', {'skill': 'writing'}).data['items'][0]
        assert card['status'] == 'ready'

        #mapping is right, and whether the aggregate snapshot and bank card follow the children's state. The real AI content is covered elsewhere.
        first = AIQuestion.objects.filter(parent_id=parent_id).order_by('id').first()
        AIQuestion.objects.filter(pk=first.id).update(status=AIQuestion.STATUS_FAILED)
        card = client.get('/api/ai-questions/', {'skill': 'writing'}).data['items'][0]
        assert card['status'] == 'failed'


class TestHubEndpoint:
    def test_returns_both_slots(self, auth_client):
        client, _ = auth_client('writer5')
        parent_id = _create(client).data['aiQuestionId']
        r = client.get(f'/api/writing/full/{parent_id}/')
        assert r.status_code == 200
        assert set(r.data['tasks']) == {'task1', 'task2'}
        assert r.data['tasks']['task1']['id'] is not None

    def test_rejects_non_full_writing_row(self, auth_client):
        client, user = auth_client('writer6')
        plain = AIQuestion.objects.create(user=user, skill='writing', subtype='task2:opinion', content_json={})
        assert client.get(f'/api/writing/full/{plain.id}/').status_code == 400

    def test_other_user_cannot_read(self, api, make_user):
        owner = make_user('owner_wf')
        api.force_authenticate(user=owner)
        parent_id = _create(api).data['aiQuestionId']
        api.force_authenticate(user=make_user('nosy_wf'))
        assert api.get(f'/api/writing/full/{parent_id}/').status_code == 404


class TestChildSubmission:
    def test_children_are_submittable_unlike_mock_children(self, auth_client):
        """ one failure makes the whole set show as failed
        A full writing set has no exam state machine. The mock's submission gate only intervenes when parent.skill=='mock',"""
        client, _ = auth_client('writer7')
        parent_id = _create(client).data['aiQuestionId']
        child = AIQuestion.objects.filter(parent_id=parent_id).order_by('id').first()
        AIQuestion.objects.filter(pk=child.id).update(status=AIQuestion.STATUS_READY)

        r = client.post(f'/api/ai-questions/{child.id}/submit/', {'userAnswer': {'essay': 'hi'}}, format='json')
        assert r.status_code == 200, r.data

    def test_child_cannot_be_deleted_alone(self, auth_client):
        client, _ = auth_client('writer8')
        parent_id = _create(client).data['aiQuestionId']
        child = AIQuestion.objects.filter(parent_id=parent_id).order_by('id').first()
        assert client.delete(f'/api/ai-questions/{child.id}/').status_code == 403

    def test_deleting_parent_cascades(self, auth_client):
        client, _ = auth_client('writer9')
        parent_id = _create(client).data['aiQuestionId']
        assert client.delete(f'/api/ai-questions/{parent_id}/').status_code == 200
        assert AIQuestion.objects.filter(parent_id=parent_id).count() == 0


class TestTemplateCopyOfFullSet:
    def test_copy_clones_children_and_rewrites_parts(self, api, make_user):
        """so these child rows must be submittable directly - gating them by mistake would break the entire feature.
        A container question made into a template and then copied by someone else: the children must be copied too, with parts pointing at the new children."""
        admin = make_user('boss_wf', is_staff=True)
        api.force_authenticate(user=admin)
        parent_id = _create(api).data['aiQuestionId']
        AIQuestion.objects.filter(parent_id=parent_id).update(status=AIQuestion.STATUS_READY)
        assert api.post(f'/api/ai-questions/{parent_id}/template/', {'on': True}, format='json').status_code == 200

        learner = make_user('learner_wf')
        api.force_authenticate(user=learner)
        copy_id = api.post(f'/api/ai-questions/{parent_id}/use/').data['id']

        copy = AIQuestion.objects.get(pk=copy_id)
        copy_children = list(AIQuestion.objects.filter(parent=copy).order_by('id'))
        assert len(copy_children) == 2
        assert all(c.user_id == learner.id for c in copy_children)

        parts = copy.content_json['parts']
        assert set(parts.values()) == {c.id for c in copy_children}, 'parts 必须重写到副本自己的子行'
        assert AIQuestion.objects.get(pk=parts['task1']).user_id == learner.id

        #Without rewriting parts, the copy points at the original author's rows and anyone else opening it gets a 404.
        r = api.get(f'/api/writing/full/{copy_id}/')
        assert r.status_code == 200
        assert r.data['tasks']['task1']['id'] == parts['task1']
