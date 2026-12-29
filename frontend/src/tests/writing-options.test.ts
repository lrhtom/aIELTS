import { afterEach, describe, expect, it, vi } from 'vitest';
import { getLocale, localeStore } from '../lib/i18n';
import { assessDrill, assessEssay, createWritingDraft, generateDrill, generateLesson } from '../lib/site/writingWorkflow';
import { category, chartType, charts, drillTopics, essayTopics, essayType } from '../lib/site/writingOptions';

const settings = {
  signal: new AbortController().signal, csrfToken: null, maxRetries: 0, onUpdate: () => {},
};
const originalLocale = getLocale();

function intercept(response: object) {
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => Response.json(response));
  vi.stubGlobal('fetch', fetch);
  return (index = 0) => JSON.parse(String(fetch.mock.calls[index]?.[1]?.body));
}

describe('writing workflow options', () => {
  afterEach(() => {
    localeStore.set(originalLocale);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('keeps unrestricted, random and innovation topics distinct from the nine drill categories', async () => {
    const body = intercept({ prompt: 'What is your opinion?' });
    localeStore.set('zh-CN');
    expect(drillTopics).toHaveLength(9);
    expect(essayTopics).toHaveLength(12);
    expect(category(' MEDIA ')).toBe('media');
    expect(category('unknown')).toBe('all');
    for (const [index, topic] of essayTopics.entries()) {
      const draft = await createWritingDraft({ kind: 'task2', subType: 'opinion_discuss' }, topic, 'Give both views', settings);
      expect(draft?.topicCategory).toBe(topic);
      expect(body(index).config).toMatchObject({
        mode: 'exercise', kind: 'task2', topicCategory: topic, topic, lang: 'zh',
        subType: 'opinion_discuss', customInstructions: 'Give both views', minWords: 250,
      });
    }
  });

  it('separates chart-only and all-family random choices, including opinion subtypes', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    expect(charts).toContain(chartType('chart'));
    expect(chartType('random')).toBe('flowchart');
    expect(essayType('random')).toBe('innovation');
    expect(essayType('opinion')).toBe('opinion_advantages');
  });

  it('sends the applicable word threshold and actual word count for both task types', async () => {
    localeStore.set('en');
    const body = intercept({ feedback: 'OK' });
    const draft = (await createWritingDraft({ kind: 'task1', subType: 'table' }, 'Task 1', '', null))!;
    const response = '  A well-known   figure.\nSecond line.  ';
    await assessEssay({ ...draft, response, taskKind: 'full_t1', imageBase64: 'reference' }, settings);
    expect(body()).toMatchObject({
      mode: 'essay', answer: response.trim(), table: draft.table,
      config: { kind: 'task1', subType: 'table', minWords: 150, wordCount: 5, lang: 'en', imageBase64: 'reference' },
    });
    await assessEssay({ ...draft, taskKind: 'full_t2', subType: 'mixed', response, imageBase64: 'ignored' }, settings);
    expect(body(1).config).toMatchObject({ kind: 'task2', subType: 'mixed', wordCount: 5, minWords: 250 });
    expect(body(1).config).not.toHaveProperty('imageBase64');
  });

  it('keeps course language and stance stable when resuming after a language switch', async () => {
    localeStore.set('en');
    const body = intercept({
      prompt: 'A topic', passage: 'Example', outline: ['Introduction'], keyVocabulary: ['view'],
      lessonSections: ['Question', 'Plan', 'Opening', 'Body', 'Closing', 'Patterns'],
    });
    const lesson = { kind: 'task2', title: 'Opinion prompt', lang: 'zh', viewpoint: 'both' } as const;
    await generateLesson(lesson, settings, 'outline');
    await generateLesson(lesson, settings, 'chapters', ['Introduction']);
    expect(body().config).toMatchObject({ layout: 'outline', lang: 'zh', minWords: 250, viewpointEnabled: true, viewpoint: 'both' });
    expect(body(1).config).toMatchObject({ layout: 'legacy', lang: 'zh', outline: ['Introduction'], viewpoint: 'both' });
    await generateLesson({ kind: 'task1', title: 'Table', imageBase64: 'jpeg' }, settings, 'outline');
    expect(body(2).config).toMatchObject({ imageBase64: 'jpeg', lang: 'en', minWords: 150, viewpointEnabled: false });
  });

  it('distinguishes opinion generation, an individual answer and an overall review', async () => {
    localeStore.set('zh-CN');
    const body = intercept({ feedback: 'Review', prompt: 'Opinion', passage: '["One","Two"]' });
    await generateDrill(2, ['media'], '', settings);
    expect(body().config).toMatchObject({ mode: 'opinion_drill', questionCount: 2, categories: ['media'], lang: 'zh' });
    await assessDrill('One', 'Two words', settings);
    expect(body(1).config).toEqual({ mode: 'opinion_drill', summary: false, lang: 'zh', wordCount: 2 });
    expect(body(1)).not.toHaveProperty('passage');
    await assessDrill('Summary', 'One\nTwo', settings, ['First question', 'Second question']);
    expect(body(2)).toMatchObject({
      passage: 'First question\nSecond question', config: { mode: 'opinion_drill', summary: true, lang: 'zh' },
    });
  });
});
