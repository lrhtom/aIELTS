"""not the login flow itself (which test_auth_flow.py covers specifically).

Contract tests for site-wide template questions.
  Covers three core constraints, all of the 'gets it wrong silently' kind:
  1. At most one template per skill - setting a new one must displace the old, atomically
  2. A template is visible to **every** user, but only its author can delete or modify it

3. Someone else opening a template gets **a copy under their own name**, and copies it only once
The third is the foundation of the whole feature: an AIQuestion row holds a single user_answer_json,
"""
from __future__ import annotations

import pytest

from api.models import AIQuestion

pytestmark = [pytest.mark.integration, pytest.mark.db]


def _mk(user, skill='reading', **extra):
    defaults = dict(
        skill=skill,
        subtype='full',
        title=f'{skill} 题',
        content_json={'passage': 'hello', 'questions': [{'id': 1, 'answer': 'a'}]},
        status=AIQuestion.STATUS_READY,
    )
    defaults.update(extra)
    return AIQuestion.objects.create(user=user, **defaults)


class TestSetTemplate:
    def test_non_admin_rejected(self, auth_client):
        client, user = auth_client('learner')
        q = _mk(user)
        r = client.post(f'/api/ai-questions/{q.id}/template/', {'on': True}, format='json')
        assert r.status_code == 403
        q.refresh_from_db()
        assert q.is_template is False

    def test_admin_sets_and_clears(self, auth_client):
        client, admin = auth_client('boss', is_staff=True)
        q = _mk(admin)

        r = client.post(f'/api/ai-questions/{q.id}/template/', {'on': True}, format='json')
        assert r.status_code == 200, r.data
        assert r.data['isTemplate'] is True

        r = client.post(f'/api/ai-questions/{q.id}/template/', {'on': False}, format='json')
        assert r.status_code == 200
        assert r.data['isTemplate'] is False

    def test_one_per_skill_previous_is_demoted(self, auth_client):
        client, admin = auth_client('boss', is_staff=True)
        first, second = _mk(admin, title='一'), _mk(admin, title='二')
        other_skill = _mk(admin, skill='listening')

        client.post(f'/api/ai-questions/{first.id}/template/', {'on': True}, format='json')
        client.post(f'/api/ai-questions/{other_skill.id}/template/', {'on': True}, format='json')
        client.post(f'/api/ai-questions/{second.id}/template/', {'on': True}, format='json')

        first.refresh_from_db(); second.refresh_from_db(); other_skill.refresh_from_db()
        assert first.is_template is False, '同科的旧模板必须下位'
        assert second.is_template is True
        assert other_skill.is_template is True, '别的科不该被牵连'

    def test_mock_cannot_be_template(self, auth_client):
        client, admin = auth_client('boss', is_staff=True)
        q = _mk(admin, skill='mock')
        r = client.post(f'/api/ai-questions/{q.id}/template/', {'on': True}, format='json')
        assert r.status_code == 400

    def test_unfinished_generation_cannot_be_template(self, auth_client):
        client, admin = auth_client('boss', is_staff=True)
        q = _mk(admin, status=AIQuestion.STATUS_GENERATING)
        r = client.post(f'/api/ai-questions/{q.id}/template/', {'on': True}, format='json')
        assert r.status_code == 400


class TestVisibility:
    def test_template_shows_in_other_users_list_and_own_does_not(self, api, make_user):
        admin = make_user('boss', is_staff=True)
        tpl = _mk(admin, title='模板阅读')
        _mk(admin, title='管理员私货')
        tpl.is_template = True
        tpl.save(update_fields=['is_template'])

        learner = make_user('learner2')
        api.force_authenticate(user=learner)
        r = api.get('/api/ai-questions/', {'skill': 'reading'})
        assert r.status_code == 200
        titles = [it['title'] for it in r.data['items']]
        assert titles == ['模板阅读'], '只该看到模板题，看不到管理员的其他题'
        assert r.data['items'][0]['isTemplate'] is True
        assert r.data['items'][0]['isOwner'] is False

    def test_template_pinned_to_top(self, api, make_user):
        admin = make_user('boss', is_staff=True)
        tpl = _mk(admin, title='模板')
        tpl.is_template = True
        tpl.save(update_fields=['is_template'])

        learner = make_user('learner3')
        _mk(learner, title='我自己的新题')
        api.force_authenticate(user=learner)
        r = api.get('/api/ai-questions/', {'skill': 'reading'})
        assert [it['title'] for it in r.data['items']][0] == '模板', '模板题必须置顶'

    def test_non_owner_can_read_but_not_delete(self, api, make_user):
        admin = make_user('boss', is_staff=True)
        tpl = _mk(admin)
        tpl.is_template = True
        tpl.save(update_fields=['is_template'])

        learner = make_user('learner4')
        api.force_authenticate(user=learner)
        assert api.get(f'/api/ai-questions/{tpl.id}/').status_code == 200
        assert api.delete(f'/api/ai-questions/{tpl.id}/').status_code == 403
        assert AIQuestion.objects.filter(pk=tpl.id).exists()

    def test_owner_cannot_delete_while_still_a_template(self, api, make_user):
        admin = make_user('boss', is_staff=True)
        tpl = _mk(admin)
        tpl.is_template = True
        tpl.save(update_fields=['is_template'])
        api.force_authenticate(user=admin)
        assert api.delete(f'/api/ai-questions/{tpl.id}/').status_code == 403


class TestUseTemplate:
    def test_copy_is_created_for_other_user(self, api, make_user):
        admin = make_user('boss', is_staff=True)
        tpl = _mk(admin, title='共享阅读')
        tpl.is_template = True
        tpl.save(update_fields=['is_template'])

        learner = make_user('learner5')
        api.force_authenticate(user=learner)
        r = api.post(f'/api/ai-questions/{tpl.id}/use/')
        assert r.status_code == 201, r.data
        copy_id = r.data['id']
        assert copy_id != tpl.id

        copy = AIQuestion.objects.get(pk=copy_id)
        assert copy.user_id == learner.id
        assert copy.template_source_id == tpl.id
        assert copy.content_json == tpl.content_json
        assert copy.is_template is False, '副本不能自己也变成模板'

    def test_use_is_idempotent(self, api, make_user):
        admin = make_user('boss', is_staff=True)
        tpl = _mk(admin)
        tpl.is_template = True
        tpl.save(update_fields=['is_template'])

        learner = make_user('learner6')
        api.force_authenticate(user=learner)
        first = api.post(f'/api/ai-questions/{tpl.id}/use/')
        second = api.post(f'/api/ai-questions/{tpl.id}/use/')
        assert first.data['id'] == second.data['id'], '重复点不能堆卡片'
        assert second.status_code == 200
        assert AIQuestion.objects.filter(user=learner, template_source=tpl).count() == 1

    def test_owner_gets_original_row(self, api, make_user):
        admin = make_user('boss', is_staff=True)
        tpl = _mk(admin)
        tpl.is_template = True
        tpl.save(update_fields=['is_template'])
        api.force_authenticate(user=admin)
        r = api.post(f'/api/ai-questions/{tpl.id}/use/')
        assert r.data['id'] == tpl.id, '作者本人不该给自己复制一份'
        assert AIQuestion.objects.filter(template_source=tpl).count() == 0

    def test_copy_is_answerable_independently(self, api, make_user):
        admin = make_user('boss', is_staff=True)
        tpl = _mk(admin)
        tpl.is_template = True
        tpl.save(update_fields=['is_template'])

        a, b = make_user('stu_a'), make_user('stu_b')
        ids = []
        for u, ans in ((a, 'AAA'), (b, 'BBB')):
            api.force_authenticate(user=u)
            cid = api.post(f'/api/ai-questions/{tpl.id}/use/').data['id']
            ids.append(cid)
            assert api.post(f'/api/ai-questions/{cid}/submit/', {'userAnswer': {'1': ans}}, format='json').status_code == 200

        assert ids[0] != ids[1]
        assert AIQuestion.objects.get(pk=ids[0]).user_answer_json == {'1': 'AAA'}
        assert AIQuestion.objects.get(pk=ids[1]).user_answer_json == {'1': 'BBB'}
        tpl.refresh_from_db()
        assert tpl.user_answer_json is None, '模板原件不该被任何人的作答污染'

    def test_use_rejects_non_template(self, api, make_user):
        owner = make_user('owner7')
        q = _mk(owner)
        other = make_user('other7')
        api.force_authenticate(user=other)
        assert api.post(f'/api/ai-questions/{q.id}/use/').status_code == 404
