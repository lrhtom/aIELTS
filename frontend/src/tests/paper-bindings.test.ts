import { describe, expect, it } from 'vitest';
import { createInitialExtendedState } from '../lib/site/seed';
import { claimPublication, sourceFor } from '../lib/site/published';
import { parsePaper } from '../lib/site/paperWorkflow';
import { papers } from '../lib/site/papers';

describe('Built-in exam publications', () => {
  it.each(['reading', 'listening'] as const)('publishes the entire %s catalog with isolated claims', (skill) => {
    const site = createInitialExtendedState();
    site.readingPassages = [];
    site.listeningSections = [];
    const data = sourceFor(site, skill, 'tp:' + skill, true);
    expect(data).toHaveLength(skill === 'reading' ? 3 : 4);
    const item = { skill, revision: 1, data };
    const target = claimPublication(site, item);
    expect(target).toBe('/' + skill + '?bankId=public-' + skill + '-1');
    expect(claimPublication(site, item)).toBe(target);
    const parts = skill === 'reading' ? site.readingPassages : site.listeningSections;
    expect(parts.flatMap((part) => part.questions.map((question) => question.id))).toHaveLength(40);
    expect(parts[0]!.questions[0]!.id).not.toBe(papers[skill].parts[0]!.questions[0]!.id);
    if (skill === 'listening') expect(site.listeningSections[1]!.hasMap).toBe(true);
  });
});

describe('Listening question bindings', () => {
  const config = { ...createInitialExtendedState().listeningConfig, mode: 'full' as const };
  it('binds each free-response question exactly once', () => {
    const data = structuredClone(papers.listening);
    const rows = data.parts[0]!.formRows!;
    expect(parsePaper(data, config)).toHaveLength(4);
    rows[0]!.value = '[Q2]';
    expect(parsePaper(data, config)).toBeNull();
    rows[0]!.value = '[Q20]';
    expect(parsePaper(data, config)).toBeNull();
    rows[0]!.value = 'missing';
    expect(parsePaper(data, config)).toBeNull();
  });
  it('rejects missing map choices and overlaid keys', () => {
    const data = structuredClone(papers.listening);
    const section = data.parts[1]!;
    const point = section.mapLabels![1]!;
    const question = section.questions.find((item) => item.type === 'map')!;
    question.answer = 'Z';
    expect(parsePaper(data, config)).toBeNull();
    question.answer = 'A';
    question.options = ['B', 'C'];
    expect(parsePaper(data, config)).toBeNull();
    delete question.options;
    expect(parsePaper(data, config)).toHaveLength(4);
    point.x = section.mapLabels![0]!.x;
    point.y = section.mapLabels![0]!.y;
    expect(parsePaper(data, config)).toBeNull();
  });
});
