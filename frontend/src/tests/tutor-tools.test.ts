import { describe, it, expect } from 'vitest';
import { learningObservation } from '../lib/views/teacher/learnerPanel';
import { applyStudyDraft } from '../lib/views/teacher/studyTools';
import { blankStudy } from '../lib/views/teacher/study';
import { createInitialExtendedState } from '../lib/site/seed';

describe('Tutor education tools', () => {
  it('validates the entire plan before writing a single word', () => {
    const study = blankStudy(),
      ext = createInitialExtendedState();
    const before = ext.plans.length;
    const propose = (text: string) => applyStudyDraft(study, ext, 'study.draft_plan', text, 'Tutor');
    expect(propose('Study\npear | fruit\ninvalid')).toBe(false);
    expect(propose('Study\npear | fruit\nPear | green')).toBe(false);
    expect(ext.plans).toHaveLength(before);
    expect(propose('Study\npear | fruit\nlight | bright')).toBe(true);
    expect(ext.plans[0]?.words.map((item) => item.word)).toEqual(['pear', 'light']);
    expect(new Set(ext.plans[0]?.words.map((item) => item.id)).size).toBe(2);
  });
  it('isolates cards, words and private assets', () => {
    const study = blankStudy(),
      ext = createInitialExtendedState();
    const balance = ext.atBalance;
    expect(applyStudyDraft(study, ext, 'wallet.change', '100', 'Tutor')).toBe(false);
    expect(applyStudyDraft(study, ext, 'study.draft_card', 'aim\tgoal', 'Tutor')).toBe(true);
    expect(ext.customDecks[0]?.cards[0]).toMatchObject({ front: 'aim', back: 'goal' });
    expect(ext.atBalance).toBe(balance);
  });
  it('reports current plan progress without carrying over yesterday', () => {
    const ext = createInitialExtendedState();
    const plan = ext.plans[0]!;
    plan.name = 'IELTS vocabulary';
    plan.lockedDay = '2020-01-01';
    plan.studiedTodayIds = ['old'];
    const result = learningObservation({ operation: 'get_study_plan' }, blankStudy(), ext, '', true, 'one');
    expect(result.rows[0]).toContain('IELTS vocabulary · 今日已学 0 · 每日目标 ');
    expect(result.rows[0]).not.toContain(plan.id);
    const detailed = () => learningObservation({ operation: 'get_study_plan' }, blankStudy(), ext, '', true, 'one', true);
    const word = plan.words[0]!;
    plan.words = Array.from({ length: 450 }, (_, i) => ({ ...word, word: 'entry-' + i, meaning: 'definition-' + i, example: '' }));
    const review = detailed();
    expect(review.truncated).toBe(false);
    expect(review.rows[0]).toContain('entry-449');
    expect(review.rows[0]).toContain('definition-449');
    expect(review.rows[0]).not.toContain(word.id);
    plan.words[0]!.example = '例'.repeat(50000);
    expect(detailed().truncated).toBe(true);
  });
  it('returns bounded text to the agent and isolates conversations', () => {
    const study = blankStudy();
    const ext = createInitialExtendedState();
    const message = (content: string) => ({ role: 'user' as const, content });
    study.threads = [
      { id: 'one', messages: [message('earlier'), message('current')] },
      { id: 'two', messages: [message('private'), message('other')] },
    ];
    const observe = (operation: string) =>
      learningObservation({ operation }, study, ext, '题'.repeat(10000), true, 'one');
    expect(observe('search_conversations')).toEqual({ rows: ['earlier'], truncated: false });
    expect(observe('read_attachment')).toEqual({ rows: ['题'.repeat(8000)], truncated: true });
    expect(Object.keys(observe('get_speaking_detail'))).toEqual(['rows', 'truncated']);
  });
});

describe('Confirmed edit batches', () => {
  const note = { action: 'study.save_note', text: '每日计划' };
  const words = Array.from({ length: 20 }, (_, n) => 'word' + n + ' | meaning' + n);
  const create = { action: 'study.draft_plan', text: ['基础词汇练习', ...words].join('\n') };
  const update = { action: 'study.update_study_plan', text: 'plan for presentation | 25' };
  it('applies all three edits together, including a 20-word plan', () => {
    const study = blankStudy();
    const ext = createInitialExtendedState();
    ext.plans[0]!.name = 'plan for presentation';
    ext.plans[0]!.dailyCount = 50;
    const raw = JSON.stringify([note, create, update]);
    expect(applyStudyDraft(study, ext, 'study.batch', raw, 'Tutor')).toBe(true);
    expect(ext.markdownNotes[0]!.content).toBe(note.text);
    expect(ext.plans[0]!.words).toHaveLength(20);
    expect(ext.plans[1]!.dailyCount).toBe(25);
    expect(applyStudyDraft(study, ext, 'study.batch', raw, 'Tutor')).toBe(false);
    expect(ext.plans.filter((p) => p.name === '基础词汇练习')).toHaveLength(1);
  });
  it('leaves everything unchanged on missing targets, duplicates, paid or invalid edits', () => {
    const study = blankStudy();
    const ext = createInitialExtendedState();
    const before = JSON.stringify({ study, ext });
    for (const last of [update, note, { action: 'study.assess_writing', text: 'essay' },
      { action: 'study.batch', text: '[]' }, { action: 'wallet.change', text: '99' }]) {
      expect(applyStudyDraft(study, ext, 'study.batch', JSON.stringify([note, create, last]), 'Tutor')).toBe(false);
      expect(JSON.stringify({ study, ext })).toBe(before);
    }
  });
});
