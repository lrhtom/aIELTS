import { describe, expect, it } from 'vitest';
import { isPracticePage, sitePage, EXTRA_SITE_ALIASES } from '../lib/site/navigation';
import { createWritingDraft, setLink } from '../lib/site/writingWorkflow';
import { fullDraft, prompts, serviceFor, shortEssay, submissionPath, targetCount } from '../lib/site/writingFlow';
import { noteCounts, noteTags, findNotes } from '../lib/site/markdownNotes';

describe('writing submissions', () => {
  it('keeps the result independent and preserves a bank and mock origin', async () => {
    expect(EXTRA_SITE_ALIASES).toContain('/writing/result');
    expect(isPracticePage('/writing/result')).toBe(true);
    expect(sitePage('/writing/result')).toBe('writingCorrection');
    const item = await createWritingDraft({ kind: 'task2', subType: 'report' }, 'culture', '', null);
    expect(submissionPath({ ...item!, id: 'a+b' }, true, 'a/b')).toBe('/writing/result?bankId=a%2Bb&mockId=a%2Fb');
  });

  it('warns below 50 or 100 words and leaves target-length advice separate', () => {
    expect(shortEssay('task1', 49)).toBe('short1');
    expect(shortEssay('full_t1', 50)).toBeNull();
    expect(shortEssay('full_t2', 99)).toBe('short2');
    expect(shortEssay('task2', 100)).toBeNull();
  });

  it('persists a partial pair and can restore only its missing part', async () => {
    const config = { type1: 'line', type2: 'report', topic: 'technology', instructions: 'A new case', sample: true } as const;
    const first = await createWritingDraft({ kind: 'task1', subType: config.type1 }, 'Task 1', '', null);
    const a = fullDraft(first!, 'set-1', 'Pair', config);
    a.response = 'The chart shows';
    a.setConfig!.failed = 'task2';
    const saved = JSON.parse(JSON.stringify(a));
    expect(saved.setConfig.failed).toBe('task2');
    const second = await createWritingDraft({ kind: 'task2', subType: saved.setConfig.type2 }, saved.setConfig.topic, '', null);
    const b = fullDraft(second!, 'set-1', 'Pair', saved.setConfig);
    expect(a.id).not.toBe(b.id);
    expect(a.response).toBe('The chart shows');
    expect(b.setConfig?.failed).toBeUndefined();
    expect(setLink(a)).toBe(setLink(b));
  });

  it('maps local and legacy typing and drill entries without treating them as lessons', () => {
    expect(serviceFor('chat')).toBe('typing_chat');
    expect(serviceFor('typing_chat')).toBe('typing_chat');
    expect(serviceFor('opinion_drill')).toBe('opinion_drill');
    expect(serviceFor('task1_teacher')).toBe('lesson');
    expect(serviceFor('full_t2')).toBe('correction');
    expect(prompts.task1).toHaveLength(3);
    expect(prompts.task2).toHaveLength(3);
  });

  it('counts complete target phrases and literal punctuation', () => {
    expect(targetCount('Art, party, art.', 'art')).toBe(2);
    expect(targetCount('A new  idea, NEW IDEA', 'new idea')).toBe(2);
    expect(targetCount('C++ language', 'C++')).toBe(1);
    expect(targetCount('Anything', '')).toBe(0);
  });
});

describe('markdown notes', () => {
  it('matches titles only and accepts both tag separators', () => {
    const notes = [{ id: '1', title: 'My Draft', tags: [], updatedAt: 5, content: 'An unrelated term' }];
    expect(findNotes(notes, ' dRaFt ')).toEqual(notes);
    expect(findNotes(notes, 'term')).toEqual([]);
    expect(noteTags(' a , b，a, ,')).toEqual(['a', 'b']);
  });

  it('counts CJK characters, English words and non-whitespace characters', () => {
    expect(noteCounts('你好 IELTS test')).toEqual({ words: 4, chars: 11 });
    expect(noteCounts(' \n ')).toEqual({ words: 0, chars: 0 });
  });
});
