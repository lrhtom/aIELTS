import { afterEach, describe, expect, it, vi } from 'vitest';
import { annotate, readReport } from '../lib/site/writingReport';
import { adjustOutline, fitOutline, gesture, layoutOutline } from '../lib/site/writingOutline';
import { assessEssay, createWritingDraft, generateDrill, generateLesson, mapPanels, parseQuestion, reviewChat, setLink, visuals, essays } from '../lib/site/writingWorkflow';

const settings = {
  csrfToken: null,
  signal: new AbortController().signal,
  maxRetries: 0,
  onUpdate: () => {},
};

describe('writing workflows', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('supplies an appropriate visual for every sample and a real question for each essay', async () => {
    for (const subType of visuals) {
      const draft = await createWritingDraft({ kind: 'task1', subType }, 'Task 1', '', null);
      expect(parseQuestion(draft, 'task1', subType)).not.toBeNull();
    }
    const prompts = new Set<string>();
    for (const subType of essays) {
      const draft = await createWritingDraft({ kind: 'task2', subType }, 'education', '', null);
      expect(draft?.prompt).toContain('university');
      prompts.add(draft!.prompt);
    }
    expect(prompts.size).toBe(essays.length);
  });

  it('rejects incomplete mixed, malformed table and inconsistent chart data', () => {
    const chart = { prompt: 'A', chartLabels: ['2010'], chartSeries: [{ label: 'Car', values: [50] }] };
    expect(parseQuestion(chart, 'task1', 'mixed')).toBeNull();
    expect(parseQuestion(chart, 'task1', 'pie')).toBeNull();
    expect(parseQuestion({ ...chart, chartLabels: ['2010', '2020'] }, 'task1', 'line')).toBeNull();
    expect(parseQuestion({ ...chart, table: [['a', 'b'], ['c']] }, 'task1', 'mixed')).toBeNull();
  });

  it('draws the two map periods only from complete compass labels', () => {
    const labels = '|Farm|River|Cafe|House|Plaza|Shops|Trees|Road|Gym';
    const panels = mapPanels('2000' + labels + '\n2020' + labels.replace('Farm', 'Library'));
    expect(panels[1]?.locations[0]).toBe('Library');
    expect(mapPanels('Before: farm\nAfter: library')).toEqual([]);
  });

  it('respects selected drill categories and rejects a partial question set', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ prompt: 'Questions', passage: '["Only one"]' }));
    vi.stubGlobal('fetch', request);
    expect(await generateDrill(2, ['education'], '', settings)).toBeNull();
    expect(JSON.parse(String(request.mock.calls[0]?.[1]?.body)).config).toMatchObject({
      mode: 'opinion_drill', categories: ['education'], questionCount: 2,
    });
    expect(await generateDrill(11, [], '', settings)).toBeNull();
    expect(await generateDrill(10, ['education'], '', null)).toHaveLength(10);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('sends only the latest image with chat feedback and no images in the summary', async () => {
    const request = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ feedback: 'OK' }));
    vi.stubGlobal('fetch', request);
    const draft = (await createWritingDraft({ kind: 'task2', subType: 'opinion' }, 'technology', '', null))!;
    draft.chatTurns = [{ role: 'user', text: 'Point one', imageBase64: 'first' }, { role: 'user', text: 'Point two', imageBase64: 'second' }];
    draft.chatVocabulary = ['mobility'];
    await reviewChat(draft, false, settings);
    await reviewChat(draft, true, settings);
    expect(JSON.parse(String(request.mock.calls[0]?.[1]?.body))).toMatchObject({
      answer: 'Point two', passage: 'user: Point one', config: { imageBase64: 'second', vocabulary: ['mobility'] },
    });
    expect(JSON.parse(String(request.mock.calls[1]?.[1]?.body)).config).not.toHaveProperty('imageBase64');
  });

  it('passes chart and essay context to grading, with no local replacement if generation fails', async () => {
    const request = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', request);
    request.mockResolvedValueOnce(Response.json({ prompt: 'Question without a graph' }));
    const result = await createWritingDraft({ kind: 'task1', subType: 'mixed' }, 'Task 1', 'Compare groups', settings);
    expect(result).toBeNull();
    expect(JSON.parse(String(request.mock.calls[0]?.[1]?.body)).config).toMatchObject({
      customInstructions: 'Compare groups', mode: 'exercise', subType: 'mixed',
    });

    const draft = (await createWritingDraft({ kind: 'task1', subType: 'mixed' }, 'Task 1', '', null))!;
    draft.response = 'My essay.';
    draft.id = 'ft1-a+b';
    expect(setLink(draft)).toBe('/writing/full/a%2Bb');
    request.mockResolvedValueOnce(Response.json({ feedback: JSON.stringify({ Overall_Band: 7 }) }));
    const res = await assessEssay(draft, settings);
    expect(res.ok).toBe(true);
    const payload = JSON.parse(String(request.mock.calls[1]?.[1]?.body));
    expect(payload).toMatchObject({ table: draft.table, answer: draft.response, mode: 'essay' });
    expect(JSON.parse(payload.passage).chartSeries).toEqual(draft.chartSeries);
  });

  it('keeps the six Task 2 chapters and data for the argument map and summary', async () => {
    const lessonSections = ['Question', 'Plan', 'Opening', 'Body', 'Closing', 'Patterns'];
    const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      prompt: 'Opening', outline: ['Body'], keyVocabulary: ['term'], passage: 'Sample', lessonSections,
    }));
    vi.stubGlobal('fetch', request);
    const lesson = await generateLesson({ kind: 'task2', title: 'Test', viewpoint: 'Agree', customInstructions: 'Focus on cohesion' }, settings);
    expect(JSON.parse(String(request.mock.calls[0]?.[1]?.body)).config).toMatchObject({
      mode: 'lesson', layout: 'legacy', viewpoint: 'Agree', customInstructions: 'Focus on cohesion',
    });
    expect(lesson.data).toEqual({ introduction: 'Opening', lessonSections, outline: ['Body'], keyVocabulary: [{ term: 'term', note: '' }], sampleParagraph: 'Sample' });
  });

  it('accepts five chapters and the summary for Task 1, rejects missing Task 2 chapters', async () => {
    const lesson = { prompt: 'Exercise', outline: ['Plan'], keyVocabulary: ['trend'], passage: 'Example',
      lessonSections: ['Question', 'Structure', 'Overview', 'Body', 'Patterns'] };
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockImplementation(async () => Response.json(lesson)));
    expect((await generateLesson({ kind: 'task1', title: 'Annual trends' }, settings)).ok).toBe(true);
    expect((await generateLesson({ kind: 'task2', title: 'A topic' }, settings)).ok).toBe(false);
  });

  it('fits a mobile diagram and preserves the focal point when pinching and moving', () => {
    const graph = layoutOutline('Topic', ['Introduction', 'Argument', 'Conclusion'], true);
    const area = { width: 390, height: 480 };
    const view = fitOutline(area, graph, true);
    expect(graph.width * view.scale).toBeLessThan(area.width);
    expect(graph.height * view.scale).toBeLessThan(area.height);
    expect(graph.paths).toHaveLength(3);
    const from = gesture([{ x: 20, y: 60 }, { x: 80, y: 60 }]);
    const to = gesture([{ x: 30, y: 80 }, { x: 150, y: 80 }]);
    const next = adjustOutline(view, from.center, to.center, to.distance / from.distance, area, graph);
    expect(next.scale).toBe(view.scale * 2);
    expect((next.x - to.center.x) / next.scale).toBeCloseTo((view.x - from.center.x) / view.scale);
    const dragged = adjustOutline(next, to.center, { x: 105, y: 84 }, 1, area, graph);
    expect(dragged.x).toBe(next.x + 15);
    expect(dragged.y).toBe(next.y + 4);
  });

  it('uses the old score and correction fields while keeping plain feedback ungraded', () => {
    const report = readReport(JSON.stringify({
      Overall_Band: 7, Task_Response: 6.5, Feedback_TR: 'Develop ideas.',
      Revised_Essay: 'Revision', Model_Essay: 'Sample', Model_Essay_ZH: 'Translation',
      Sentence_Corrections: [{ original: 'a[b]', improved: 'c' }],
      Vocabulary_Upgrades: [{ original: 'd', upgrades: ['e', 'f'] }],
    }), false);
    expect(report.overall).toBe('7.0');
    expect(report.criteria[0]).toMatchObject({ score: '6.5', note: 'Develop ideas.' });
    expect(report.model).toEqual({ en: 'Sample', zh: 'Translation' });
    expect(report.improved.en).toBe('Revision');
    expect(report.vocab[0]?.improved).toBe('e / f');
    expect(annotate('a[b] is <b>literal</b>', report.sentence)).toEqual([{ text: 'a[b]', index: 0 }, { text: ' is <b>literal</b>' }]);
    expect(readReport('Plain feedback', true)).toMatchObject({ overall: '', summary: 'Plain feedback', vocab: [] });
  });
});
