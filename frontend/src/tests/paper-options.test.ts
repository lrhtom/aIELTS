// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, state, unmount } from '../lib/react/testing';
import PaperOptions from '../lib/components/site/PaperOptions';
import { paperLabel, sectionScenarios } from '../lib/i18n/paperLabels';
import { createInitialExtendedState } from '../lib/site/seed';
import { hasWordLimit, planVocabulary, preparePaperConfig, setWordLimit, toggleMix, type PaperConfig } from '../lib/site/paperOptions';
import { parsePaper } from '../lib/site/paperWorkflow';

const root = document.createElement('div');
let view: object | undefined;
function show(config: PaperConfig) {
  const generate = vi.fn();
  const form = state(config);
  view = mount(PaperOptions, {
    target: root,
    props: { config: form.value, plans: createInitialExtendedState().plans, busy: false, generate, startSample: vi.fn() },
  });
  return generate;
}
function click(selector: string, index = 0) {
  const element = root.querySelectorAll<HTMLElement>(selector)[index];
  if (!element) throw new Error('Missing element ' + selector);
  flushSync(() => element.click());
}
afterEach(async () => {
  if (view) await unmount(view);
  view = undefined;
});

describe('Listening and reading options', () => {
  it('links word limits without exposing them for choice, map or full modes', () => {
    const { readingConfig, listeningConfig } = createInitialExtendedState();
    expect(hasWordLimit(readingConfig)).toBe(false);
    readingConfig.questionType = 'short_answer';
    expect(hasWordLimit(readingConfig)).toBe(true);
    setWordLimit(readingConfig, 'wordCountMin', 4);
    expect(readingConfig.wordCountMax).toBe(4);
    setWordLimit(readingConfig, 'wordCountMax', 1);
    expect(readingConfig.wordCountMin).toBe(1);
    setWordLimit(listeningConfig, 'wordCountMax', 4);
    expect(listeningConfig.wordCountMax).toBe(2);
    expect(hasWordLimit(listeningConfig)).toBe(true);
    listeningConfig.practiceType = 'map';
    expect(hasWordLimit(listeningConfig)).toBe(false);
    readingConfig.mode = 'full';
    expect(hasWordLimit(readingConfig)).toBe(false);
  });

  it('keeps custom mix and target words only in the relevant requests', () => {
    const { readingConfig } = createInitialExtendedState();
    readingConfig.customVocab = 'wind - breeze';
    readingConfig.customDescription = '  Revision  ';
    toggleMix(readingConfig, 'short_answer');
    toggleMix(readingConfig, 'matching_info');
    toggleMix(readingConfig, 'multiple_choice');
    toggleMix(readingConfig, 'yes_no');
    expect(readingConfig.questionTypes).toHaveLength(3);
    toggleMix(readingConfig, 'multiple_choice');
    const single = preparePaperConfig(structuredClone(readingConfig));
    expect(single).toMatchObject({ customVocab: 'wind - breeze', customDescription: 'Revision' });
    expect(single).not.toHaveProperty('questionTypes');
    readingConfig.mode = 'full';
    readingConfig.fullScope = 'single';
    const part = preparePaperConfig(structuredClone(readingConfig));
    expect(part).toMatchObject({ questionTypes: ['short_answer', 'matching_info'], customVocab: '', useCustomVocab: false });
    expect(readingConfig.customVocab).toBe('wind - breeze');
    readingConfig.fullScope = 'all';
    expect(preparePaperConfig(readingConfig)).not.toHaveProperty('questionTypes');
  });

  it('resets stale scenario selections and maps the actual section into generated material', () => {
    const { listeningConfig } = createInitialExtendedState();
    listeningConfig.practiceType = 'map';
    listeningConfig.scenario = 'library_signup';
    expect(preparePaperConfig(structuredClone(listeningConfig))).toMatchObject({ scenario: 'random', sectionNum: 2 });
    listeningConfig.mode = 'full';
    listeningConfig.scenarioS1 = 'library_signup';
    listeningConfig.scenarioS3 = 'group_project';
    const all = preparePaperConfig(structuredClone(listeningConfig));
    expect(all).toMatchObject({ scenarioS1: 'library_signup', scenarioS3: 'group_project', scenario: 'random' });
    listeningConfig.fullScope = 'single';
    listeningConfig.sectionNum = 3;
    preparePaperConfig(listeningConfig);
    expect(listeningConfig.scenarioS1).toBe('random');
    const result = parsePaper({ parts: [{ title: 'Discussion', transcript: 'Our answer.',
      questions: [{ type: 'short_answer', prompt: 'What?', answer: 'answer' }] }] }, listeningConfig);
    expect(result?.[0]).toMatchObject({ number: 3, scenario: 'group_project', targetVocab: '' });
  });

  it('imports only the daily plan and omits entries without meanings', () => {
    const plan = createInitialExtendedState().plans[0]!;
    plan.dailyCount = 2;
    plan.words[0]!.meaning = ' ';
    const result = planVocabulary(plan, '2026-01-01');
    expect(result.skipped).toBe(1);
    expect(result.lines).toHaveLength(1);
  });

  it('offers the S2 map pool and shows all four scenario settings only for a complete paper', () => {
    const { listeningConfig } = createInitialExtendedState();
    show(listeningConfig);
    click('nav button[aria-expanded]', 2);
    click('nav button[aria-pressed]', 1);
    expect(root.querySelector('h2')?.textContent).toBe(paperLabel('map'));
    expect(root.querySelectorAll('.paper-row select option')).toHaveLength(sectionScenarios[2].length);
    expect(root.querySelector('.paper-limits')).toBeNull();
    click('aside .paper-modes button', 1);
    expect(root.querySelectorAll('.paper-row select')).toHaveLength(4);
    expect(root.querySelector('.paper-import')).toBeNull();
    click('.paper-editor .paper-modes button', 1);
    expect(root.querySelectorAll('.paper-row select')).toHaveLength(2);
  });

  it('requires opted-in vocabulary and does not generate until explicitly requested', () => {
    const { readingConfig } = createInitialExtendedState();
    const generate = show(readingConfig);
    const action = root.querySelector<HTMLButtonElement>('footer .primary')!;
    expect(action.disabled).toBe(true);
    click('.paper-import button');
    expect(action.disabled).toBe(false);
    expect(generate).not.toHaveBeenCalled();
    click('footer .primary');
    expect(generate).toHaveBeenCalledOnce();
    click('nav button[aria-expanded]', 1);
    click('nav button[aria-pressed]');
    expect(root.querySelectorAll('.paper-row select')).toHaveLength(2);
    click('nav button[aria-pressed]', 1);
    expect(root.querySelectorAll('.paper-row select')).toHaveLength(1);
    click('aside .paper-modes button', 1);
    click('.paper-editor .paper-modes button', 1);
    expect(root.querySelectorAll('.paper-mix button[aria-pressed]')).toHaveLength(11);
  });
});
