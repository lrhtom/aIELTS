import { describe, it, expect, vi, afterEach } from 'vitest';
import { flushSync, mount, unmount } from '../lib/react/testing';
import VocabSystemPage from '../lib/views/site/VocabSystemPage';
import { routeStore, matchRoute } from '../lib/router';
import { blankStudy } from '../lib/views/teacher/study';
import { createInitialExtendedState } from '../lib/site/seed';
import { planPath } from '../lib/site/planPractice';

vi.mock('../lib/site/catalog', () => ({ loadBook: async () => [] }));
// Keep the actual route matcher and site aliases without mounting the rest of the application.
vi.mock('../lib/router/routes', async () => {
  const { EXTRA_SITE_ALIASES } = await import('../lib/site/navigation');
  return { routes: EXTRA_SITE_ALIASES.map((path) => ({ path })) };
});
vi.mock('lucide-react', () => {
  const icons = [
    'BookMarked', 'Layers', 'Plus', 'RotateCcw', 'Star', 'Trash2', 'Volume2', 'WandSparkles',
    'ArrowLeft', 'ChevronLeft', 'ChevronRight', 'PanelLeft', 'CheckCircle2', 'Circle', 'LoaderCircle', 'MinusCircle', 'XCircle',
  ];
  return Object.fromEntries(icons.map((name) => [name, () => {}]));
});

function openPlan(mode?: 'article' | 'story' | 'cards' | 'missing') {
  const ext = createInitialExtendedState();
  const plan = structuredClone(ext.plans[0]!);
  plan.name = 'Second plan';
  plan.id = 'second+plan';
  plan.articleTitle = 'City trip';
  plan.articleText = 'We took the train.';
  plan.articleCopyDraft = 'We took';
  plan.articleTargets = ['train'];
  plan.storyTitle = 'Road trip';
  plan.storyTargets = ['train', 'city'];
  plan.storyText = 'A [[train|rail]] to the [[city|town]].';
  plan.storyClicked = ['TRAIN'];
  plan.words[0]!.word = 'city';
  plan.words[1]!.word = 'train';
  ext.plans.push(plan);
  const path = mode === 'missing' ? '/vocabulary/plans/unknown' : planPath(plan.id, mode);
  routeStore.set(matchRoute(path));
  const target = document.createElement('div');
  document.body.appendChild(target);
  const instance = mount(VocabSystemPage, { target, props: { initialTab: 'plans', ext, study: blankStudy() } });
  flushSync();
  return { target, instance, plan, ext };
}

describe('plan route restoration', () => {
  afterEach(() => {
    document.body.replaceChildren();
    routeStore.set(matchRoute('/'));
  });

  it('routes the selected plan to its three activities and does not fall back to the first plan', async () => {
    const { target, instance, plan } = openPlan();
    try {
      for (const mode of ['article', 'story', 'cards'] as const) {
        expect(target.querySelector('a[href="' + planPath(plan.id, mode) + '"]')).toBeTruthy();
      }
      routeStore.set(matchRoute('/vocabulary/plans/unknown'));
      flushSync();
      expect(target.querySelector('.site-empty')).toBeTruthy();
      expect(target.querySelector('input')).toBeNull();
    } finally {
      await unmount(instance);
    }
  });

  it('restores the article and settles only the target word on the correct plan', async () => {
    const { target, instance, plan, ext } = openPlan('article');
    try {
      const input = target.querySelector('textarea')!;
      expect(input.value).toBe('We took');
      input.value = plan.articleText!;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      flushSync();
      expect(plan.articleCopyDone).toBe(true);
      expect(plan.studiedTodayIds).toEqual([plan.words[1]!.id]);
      expect(ext.plans[0]!.articleCopyDone).toBe(false);
    } finally {
      await unmount(instance);
    }
  });

  it('restores collected story words and finishes by selecting the remaining word', async () => {
    const { target, instance, plan } = openPlan('story');
    try {
      const chips = target.querySelectorAll<HTMLButtonElement>('button.chip');
      expect(chips[0]?.getAttribute('aria-pressed')).toBe('true');
      chips[1]!.click();
      flushSync();
      expect(plan.storyModeDone).toBe(true);
      expect(plan.storyClicked).toEqual(['train', 'city']);
    } finally {
      await unmount(instance);
    }
  });

  it('loads the selected flashcard plan by its query parameter', async () => {
    const { target, instance } = openPlan('cards');
    try {
      expect(target.querySelector('.study-card')?.textContent).toContain('Second plan');
    } finally {
      await unmount(instance);
    }
  });
});
