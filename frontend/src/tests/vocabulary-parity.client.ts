import { describe, it, expect, vi, afterEach } from 'vitest';
import { flushSync, mount, unmount, state } from '../lib/react/testing';
import VocabSystemPage from '../lib/views/site/VocabSystemPage';
import { routeStore, matchRoute } from '../lib/router';
import { blankStudy } from '../lib/views/teacher/study';
import { createInitialExtendedState } from '../lib/site/seed';
import { siteText as labels } from '../lib/i18n/site';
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

function open(mode: 'flashcard' | 'spelling' | 'notebooks' | 'decks') {
  const ext = state(createInitialExtendedState()).value;
  const plan = ext.plans[0]!;
  const tab = mode === 'notebooks' || mode === 'decks' ? mode : 'plans';
  if (mode === 'flashcard' || mode === 'spelling') plan.studyMode = mode;
  const path = mode === 'notebooks' ? '/vocabulary/notebook/' + ext.notebooks[0]!.id
    : mode === 'decks' ? '/vocabulary/custom-cards' : planPath(plan.id, 'cards');
  routeStore.set(matchRoute(path));
  const target = document.createElement('div');
  document.body.appendChild(target);
  const instance = mount(VocabSystemPage, { target, props: { initialTab: tab, ext, study: blankStudy() } });
  flushSync();
  return { target, instance, plan, ext };
}

function type(input: HTMLInputElement | HTMLTextAreaElement, text: string) {
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
}

function key(code: string, target: EventTarget = window) {
  target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, code, key: code }));
  flushSync();
}

describe('vocabulary controls', () => {
  afterEach(() => { document.body.replaceChildren(); routeStore.set(matchRoute('/')); });

  it('requires a flip, accepts main and keypad ratings and removes listeners on unmount', async () => {
    const { target, instance, plan } = open('flashcard');
    try {
      key('Digit3');
      expect(plan.studiedTodayIds).toEqual([]);
      key('Space');
      expect(target.querySelector('.revealed')).toBeTruthy();
      key('Numpad3');
      key('Space');
      key('Digit4');
      expect(plan.studiedTodayIds).toHaveLength(2);
    } finally { await unmount(instance); }
    key('Space');
    key('Digit4');
    expect(plan.studiedTodayIds).toHaveLength(2);
  });

  it('only allows quick spelling assessment on blank input', async () => {
    const { target, instance, plan } = open('spelling');
    try {
      const input = target.querySelector<HTMLInputElement>('[data-spelling]')!;
      type(input, 'partial');
      key('ArrowUp', input);
      expect(target.querySelector('.revealed')).toBeNull();
      type(input, '');
      key('ArrowUp', input);
      expect(target.querySelector('.revealed')).toBeTruthy();
      target.querySelector<HTMLButtonElement>('.revealed + div button')!.click();
      flushSync();
      expect(plan.studiedTodayIds).toHaveLength(1);
      key('ArrowDown', input);
      expect(target.querySelector('.revealed')).toBeTruthy();
    } finally { await unmount(instance); }
  });

  it('fills a dictionary meaning and rejects a case variant before writing a notebook entry', async () => {
    const { target, instance, plan, ext } = open('notebooks');
    try {
      const nb = ext.notebooks[0]!;
      const input = target.querySelector<HTMLInputElement>('input[placeholder="' + labels.value.wordInput + '"]')!;
      const before = nb.entries.length;
      const word = plan.words.find((w) => nb.entries.every((entry) => w.word !== entry.word))!;
      const add = () => { input.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true })); flushSync(); };
      type(input, word.word);
      add();
      expect(nb.entries[0]!.customMeaning).toBeTruthy();
      type(input, '  ' + word.word.toUpperCase() + '  ');
      add();
      expect(nb.entries).toHaveLength(before + 1);
      expect(target.querySelector('[role="alert"]')).toBeTruthy();
    } finally { await unmount(instance); }
  });

  it('creates a batch and appends a second batch only to the selected deck', async () => {
    const { target, instance, ext } = open('decks');
    try {
      const oldDeck = ext.customDecks[0]!;
      const oldSize = oldDeck.cards.length;
      const title = target.querySelector<HTMLInputElement>('input[placeholder="' + labels.value.deckTitle + '"]')!;
      type(title, 'New deck');
      type(target.querySelector('textarea')!, 'A - B\nA : B\nC - D');
      title.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true }));
      flushSync();
      expect(ext.customDecks[0]!.cards).toHaveLength(2);
      const append = target.querySelectorAll('textarea')[1]!;
      type(append, 'E - F');
      append.closest('.site-panel')!.querySelector('button')!.click();
      flushSync();
      expect(oldDeck.cards).toHaveLength(oldSize);
      expect(ext.customDecks[0]!.cards).toHaveLength(3);
    } finally { await unmount(instance); }
  });
});
