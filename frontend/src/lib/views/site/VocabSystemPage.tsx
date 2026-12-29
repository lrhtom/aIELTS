import * as View from '../../react/view';
import './VocabSystemPage.css';
import GazePractice from './pages/GazePractice';
import { gazeText } from '../../i18n/Gaze';
import { BookMarked, Plus, RotateCcw, Star, Trash2, Volume2, WandSparkles } from 'lucide-react';
import { apiClient } from '../../api';
import { authStore } from '../../auth';
import { localeStore } from '../../i18n';
import { siteText as s } from '../../i18n/site';
import {
  canUndoFor,
  createNewFsrsState,
  isDueToday,
  previewIntervals,
  type Rating,
} from '../../site/fsrs';
import { onMount } from '../../react/view';
import { navigate, routeStore } from '../../router';
import VocabReadAloud from '../../components/site/VocabReadAloud';
import VocabCopy from '../../components/site/VocabCopy';
import { wordPracticeText } from '../../i18n/wordPractice';
import { rateWord, undoWord, answerGoal, spellingOutcome, type CopyAnswer } from '../../site/planPractice';
import { deckQuota } from '../../site/vocabSessions';
import { wordKey, includesWord, parseCardBatch, makeCards, toggleFavorite, favoriteFirst, sortedWords,
  selectWords, transferWords, type SourceWord } from '../../site/vocabulary';
import type { NotebookEntry } from '../../site/types';
import { planText as planLabels } from '../../i18n/planPractice';
import { planPath, practiceWords, sessionWords, studiedIds } from '../../site/planPractice';
import PlanPracticePage from './pages/PlanPracticePage';
import { loadBook } from '../../site/catalog';
import type { VocabBook, VocabBookWord } from '../../site/types';
import { VOCAB_BOOKS } from '../../site/seed';
import { todayIsoDate } from '../../site/storage';
import { runVocabParseWorkflow } from '../../site/workflows';
import { TrainingDoing, TrainingSetup } from './pages/VocabularyTraining';
import CustomDeckResultPage, { DeckStudy, deckResumeLink, startDeck } from './pages/CustomDeckResultPage';
import { vocabSessionText as sessionText } from '../../i18n/vocabSessions';
import WorkflowPipelineBar from '../../components/site/WorkflowPipelineBar';
import type {
  CustomDeck,
  ExtendedSiteState,
  LearningPlan,
  StudyModeId,
  VocabNotebook,
  WorkflowRunMeta,
} from '../../site/types';
import type { Study } from '../teacher/study';
type ViewProps = {
  initialTab?: 'books' | 'plans' | 'notebooks' | 'decks';
  study: Study;
  ext: ExtendedSiteState;
  authenticated?: boolean;
};
const VocabSystemPage = View.component<ViewProps>(function VocabSystemPage(__input) {
  const initialTab = View.prop(__input, 'initialTab', () => 'plans' as const);
  const study = View.prop(__input, 'study');
  const ext = View.prop(__input, 'ext');

  const tab = View.state<'books' | 'plans' | 'notebooks' | 'decks' | 'training'>(initialTab.value);

  View.watch(() => {
    tab.value = routeStore.value.path === '/vocabulary/practice' ? 'training' : initialTab.value;
  });

  const words = View.rawState<VocabBookWord[]>([]);
  const bookSearch = View.state('');
  const bookPage = View.state(0);
  const pageSize = 20;
  const bookId = View.computed(() =>
    routeStore.value.path.startsWith('/vocabulary/books/') ? routeStore.value.params.id : undefined,
  );
  const books = View.computed<VocabBook[]>(() => [
    ...(words.value.length
      ? [
          {
            id: '1',
            titleZh: s.value.originalBook,
            titleEn: s.value.originalBook,
            level: 'IELTS',
            descZh: s.value.originalBookDesc,
            descEn: s.value.originalBookDesc,
            words: words.value,
          },
        ]
      : []),
    ...VOCAB_BOOKS,
  ]);
  const currentBook = View.computed(() => books.value.find((b) => b.id === bookId.value));
  const matches = View.computed(() => {
    const q = bookSearch.value.trim().toLowerCase();
    return (
      currentBook.value?.words.filter(
        (w) =>
          !q || w.word.toLowerCase().includes(q) || w.meaningZh.includes(q) || w.meaningEn.toLowerCase().includes(q),
      ) ?? []
    );
  });

  onMount(() => {
    loadBook()
      .then((data) => {
        words.value = data;
      })
      .catch(() => {
        errorMsg.value = s.value.loadFailed;
      });
    const timer = window.setInterval(() => {
      today.value = todayIsoDate();
    }, 60_000);
    return () => window.clearInterval(timer);
  });


  const trainingPool = View.computed(() => {
    const fromPlans = ext.value.plans.flatMap((p) =>
      p.words.map((w) => ({ word: w.word, meaning: w.meaning, example: w.example })),
    );
    const fromBooks = books.value.flatMap((b) =>
      b.words.map((w) => ({ word: w.word, meaning: isZh.value ? w.meaningZh : w.meaningEn, example: w.example })),
    );
    const seen = new Set<string>();
    const out: { word: string; meaning: string; example: string }[] = [];
    for (const item of [...fromPlans, ...fromBooks]) {
      const k = item.word.toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        out.push(item);
      }
    }
    return out;
  });

  const statusMsg = View.state('');
  const errorMsg = View.state('');
  const wfMeta = View.state<WorkflowRunMeta | null>(null);
  const busy = View.state(false);

  // Plan state
  const newPlanName = View.state('');
  const newPlanDaily = View.state(10);
  const selectedPlanId = View.state('');
  const studyingPlanId = View.computed(() =>
    routeStore.value.path === '/vocabulary/flashcard/doing' ? routeStore.value.query.planId : undefined,
  );
  const planId = View.computed(
    () =>
      studyingPlanId.value ??
      (routeStore.value.path.startsWith('/vocabulary/plans/') ? routeStore.value.params.id : undefined),
  );
  const activity = View.computed(() =>
    routeStore.value.path.endsWith('/article-copy')
      ? 'article'
      : routeStore.value.path.endsWith('/story')
        ? 'story'
        : null,
  );
  const reviewOnly = View.computed(() => !!studyingPlanId.value && routeStore.value.query.review === '1');
  const reviewIndex = View.state(0);
  const planSearch = View.state('');
  const sortBy = View.state('');
  const descending = View.state(false);
  const admin = View.computed(() => authStore.value.user?.role === 'admin');
  const quick = View.state(false);
  const assisted = View.state(false);
  const retrySpelling = View.state(false);
  const favoritesOnly = View.state(false);
  const planPage = View.state(0);
  const choice = View.state('');
  const revealed = View.state(false);
  const spellingInput = View.state('');
  const spellingResult = View.state<'idle' | 'ok' | 'bad'>('idle');
  const parseText = View.state('');
  const manualWord = View.state('');
  const manualMeaning = View.state('');
  function exportVocabBackup() {
    const payload = { plans: ext.value.plans, notebooks: ext.value.notebooks, customDecks: ext.value.customDecks };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'aielts-vocab-backup.json';
    a.click();
    URL.revokeObjectURL(url);
  }

  // Notebook state
  const newNbTitle = View.state('');
  const newNbDesc = View.state('');
  const notebookId = View.computed(() => routeStore.value.path.startsWith('/vocabulary/notebook/') ? routeStore.value.params.id : undefined);
  const notebookLink = (id: string) => '/vocabulary/notebook/' + encodeURIComponent(id);
  const nbWord = View.state('');
  const nbPhonetic = View.state('');
  const nbMeaning = View.state('');
  const nbTags = View.state('');
  const nbNotes = View.state('');
  const nbSearch = View.state('');
const nbTag = View.state('');
const nbGrammar = View.state('');
const nbExample = View.state('');
const editing = View.state('');
const selectedNotebook = View.state('');
const importMode = View.state('all');
const first = View.state(1);
const last = View.state(1);
const checked = View.rawState<SourceWord[]>([]);
const batch = View.state('');
const append = View.state('');
const newCards = View.computed(() => parseCardBatch(batch.value));
const extraCards = View.computed(() => parseCardBatch(append.value));

  // Custom Deck state
  const newDeckTitle = View.state('');
  const newDeckDesc = View.state('');
  const selectedDeckId = View.state('');

  const cardFront = View.state('');
  const cardBack = View.state('');
  const cardHint = View.state('');

  const today = View.state(todayIsoDate());
  const isZh = View.computed(() => localeStore.value.startsWith('zh'));
  const activePlan = View.computed(() =>
    planId.value !== undefined
      ? (ext.value.plans.find((plan) => plan.id === planId.value) ?? null)
      : (ext.value.plans.find((plan) => plan.id === selectedPlanId.value) ?? ext.value.plans[0] ?? null),
  );
  const studyMode = View.computed(() => activePlan.value?.studyMode ?? 'flashcard');
  const filteredWords = View.computed(
    () =>
      sortedWords(activePlan.value?.words.filter((entry) => {
        if (favoritesOnly.value && !activePlan.value?.favoriteWordIds?.includes(entry.id)) return false;
        const needle = planSearch.value.trim().toLowerCase();
        return !needle || entry.word.toLowerCase().includes(needle) || entry.meaning.toLowerCase().includes(needle);
      }) ?? [], sortBy.value, descending.value, activePlan.value?.favoriteWordIds),
  );
  const pageCount = View.computed(() => Math.max(1, Math.ceil(filteredWords.value.length / pageSize)));
  const currentPage = View.computed(() => Math.min(planPage.value, pageCount.value - 1));

  View.watch(() => {
    void planId.value;
    void studyingPlanId.value;
    void reviewOnly.value;
    resetAnswer();
    reviewIndex.value = 0;
    planPage.value = 0;
    planSearch.value = '';
    favoritesOnly.value = false;
    manualWord.value = '';
    manualMeaning.value = '';
    parseText.value = '';
    errorMsg.value = '';
    statusMsg.value = '';
    wfMeta.value = null;
  });
  const activeNb = View.computed(() =>
    notebookId.value !== undefined
      ? ext.value.notebooks.find((book) => book.id === notebookId.value) ?? null
      : tab.value === 'books' && selectedNotebook.value
        ? ext.value.notebooks.find((nb) => nb.id === selectedNotebook.value) ?? null
        : ext.value.notebooks[0] ?? null,
  );
  View.watch(() => {
    void notebookId.value;
    void bookId.value;
    bookSearch.value = '';
    bookPage.value = 0;
    first.value = last.value = 1;
    checked.value = [];
    importMode.value = 'all';
    editing.value = nbTag.value = nbGrammar.value = nbExample.value = '';
    nbWord.value = '';
    nbMeaning.value = '';
    nbPhonetic.value = '';
    nbTags.value = '';
    nbNotes.value = '';
    nbSearch.value = '';
  });
  const activeDeck = View.computed(
    () =>
      ext.value.customDecks.find((d) => d.id === selectedDeckId.value) ??
      ext.value.customDecks[0] ??
      null,
  );

  const planDueWords = View.computed(() =>
    !activePlan.value
      ? []
      : reviewOnly.value
        ? practiceWords(activePlan.value, today.value).slice(reviewIndex.value)
        : sessionWords(activePlan.value, today.value),
  );
  const currentPlanWord = View.computed(() => planDueWords.value[0] ?? null);


  function speak(text: string) {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-GB';
    window.speechSynthesis.speak(u);
  }

  function flashStatus(msg: string) {
    errorMsg.value = '';
    statusMsg.value = msg;
  }

  // ---------- Books ----------
  function importBookToPlan(bookId: string, entries?: SourceWord[]) {
    const book = books.value.find((b) => b.id === bookId);
    if (!book) return;
    let target = activePlan.value;
    if (!target) {
      if (!admin.value && ext.value.plans.length >= 3) {
        errorMsg.value = s.value.planLimitHit;
        return;
      }
      const created: LearningPlan = {
        id: crypto.randomUUID(),
        name: isZh.value ? book.titleZh : book.titleEn,
        dailyCount: 10,
        lockedDay: null,
        studiedTodayIds: [],
        favorite: false,
        createdAt: Date.now(),
        words: [],
        articleCopyDraft: '',
        articleCopyDone: false,
        storyModeStage: 0,
        storyModeDone: false,
      };
      ext.value.plans.unshift(created);
      selectedPlanId.value = created.id;
      target = ext.value.plans[0]!;
    }
    transfer(entries ?? book.words, target);
  }

  function report(added: number, skipped: number) {
    flashStatus(sessionText.value.added + ' ' + added + ' · ' + sessionText.value.skipped + ' ' + skipped);
  }

  function remember(rows: { term: string; meaning: string }[]) {
    const known = new Set(study.value.words.map((row) => wordKey(row.term)));
    const added = rows.filter((row) => !known.has(wordKey(row.term)));
    if (added.length) study.value.words = [...added, ...study.value.words];
  }

  function transfer(entries: SourceWord[], target: LearningPlan | VocabNotebook | null) {
    if (!target) { errorMsg.value = s.value.noData; return; }
    const added = transferWords(entries, target, isZh.value);
    if ('entries' in target) remember(added);
    report(added.length, entries.length - added.length);
  }

  function checkbox(row: SourceWord) {
    return <input aria-label={row.word} type="checkbox" checked={checked.value.includes(row)}
      onChange={(event) => {
        importMode.value = 'checked';
        checked.value = event.currentTarget.checked ? [...checked.value, row] : checked.value.filter((v) => v !== row);
      }} />;
  }

  function planSelector() {
    return ext.value.plans.length ? (
      <label className="site-row">{s.value.addToPlan}
        <select className="inline-inp view-vocabsystempage" value={activePlan.value?.id}
          onChange={(event) => selectedPlanId.value = event.currentTarget.value}>
          {ext.value.plans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name}</option>)}
        </select>
      </label>
    ) : null;
  }

  function importBar(source: SourceWord[], book?: VocabBook) {
    const items = selectWords(source, importMode.value, first.value, last.value, checked.value);
    const t = sessionText.value;
    return <div className="site-row vocab-import">
      {!book && planSelector()}
      <select className="inline-inp view-vocabsystempage" aria-label={t.choose} value={importMode.value}
        onChange={(event) => importMode.value = event.currentTarget.value}>
        <option value="all">{t.allWords}</option><option value="range">{t.range}</option>
        <option value="checked">{t.checked}</option>
      </select>
      {importMode.value === 'range' && [first, last].map((bound, i) => <label key={i}>
        {i ? t.lastWord : t.firstWord}
        <input className="inline-inp view-vocabsystempage" type="number" min={1} max={source.length}
          value={bound.value || ''} onInput={(event) => bound.value = Number(event.currentTarget.value)} />
      </label>)}
      <button className="site-btn primary sm" disabled={!items.length || (!book && !activePlan.value)}
        onClick={() => book ? importBookToPlan(book.id, items) : transfer(items, activePlan.value)}>
        {s.value.addToPlan} ({items.length})
      </button>
      {book && <button className="site-btn sm" disabled={!items.length || !activeNb.value}
        onClick={() => transfer(items, activeNb.value)}>{s.value.addToNotebook} ({items.length})</button>}
    </div>;
  }

  // ---------- Plans (max 3) ----------
  function createPlan() {
    const name = newPlanName.value.trim();
    if (!name) return;
    if (!admin.value && ext.value.plans.length >= 3) {
      errorMsg.value = s.value.planLimitHit;
      return;
    }
    const plan: LearningPlan = {
      id: crypto.randomUUID(),
      name,
      dailyCount: Math.min(200, Math.max(1, Number(newPlanDaily.value) || 10)),
      lockedDay: null,
      studiedTodayIds: [],
      favorite: false,
      createdAt: Date.now(),
      words: [],
      articleCopyDraft: '',
      articleCopyDone: false,
      storyModeStage: 0,
      storyModeDone: false,
    };
    ext.value.plans.unshift(plan);
    selectedPlanId.value = plan.id;
    newPlanName.value = '';
    navigate(planPath(plan.id));
    flashStatus(s.value.saved);
  }

  function addWordToPlan() {
    if (!activePlan.value || !manualWord.value.trim() || !manualMeaning.value.trim()) return;
    if (activePlan.value.words.some((item) => item.word.toLowerCase() === manualWord.value.trim().toLowerCase())) {
      errorMsg.value = planLabels.value.duplicate;
      return;
    }
    const id = crypto.randomUUID();
    activePlan.value.words.unshift({
      id,
      word: manualWord.value.trim(),
      meaning: manualMeaning.value.trim(),
      phonetic: '',
      example: '',
      fsrs: createNewFsrsState(id),
    });
    manualWord.value = '';
    manualMeaning.value = '';
    flashStatus(s.value.saved);
  }

  async function parseVocabWithWorkflow() {
    if (!activePlan.value || busy.value) return;
    const destination = activePlan.value;
    busy.value = true;
    errorMsg.value = '';
    const controller = new AbortController();
    const res = await runVocabParseWorkflow(
      parseText.value,
      apiClient.getCsrfToken(),
      controller.signal,
      (m) => (wfMeta.value = m),
    );
    busy.value = false;
    if (destination !== activePlan.value) return;
    if (res.ok && res.data) {
      let added = 0;
      for (const item of res.data) {
        if (!activePlan.value.words.some((w) => w.word.toLowerCase() === item.word.toLowerCase())) {
          const id = crypto.randomUUID();
          added++;
          activePlan.value.words.push({
            id,
            word: item.word,
            meaning: item.meaning,
            phonetic: '',
            example: '',
            fsrs: createNewFsrsState(id),
          });
        }
      }
      parseText.value = '';
      flashStatus(`${s.value.addedToPlan} (+${added})`);
    } else {
      // Allow user to fall back to deterministic local "word - meaning" line parsing without faking AI.
      errorMsg.value = s.value.wfUnavailable;
    }
  }

  function importLocalLines() {
    if (!activePlan.value || !parseText.value.trim()) return;
    const lines = parseText.value
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    let added = 0;
    for (const line of lines) {
      const parts = line.split(/\s*[-:：]\s*/);
      if (parts.length < 2) continue;
      const word = parts[0]!.trim();
      const meaning = parts.slice(1).join(' - ').trim();
      if (!word || !meaning) continue;
      if (!activePlan.value.words.some((w) => w.word.toLowerCase() === word.toLowerCase())) {
        const id = crypto.randomUUID();
        activePlan.value.words.push({ id, word, meaning, phonetic: '', example: '', fsrs: createNewFsrsState(id) });
        added += 1;
      }
    }
    if (added > 0) {
      parseText.value = '';
      flashStatus(`${s.value.addedToPlan} (+${added})`);
    }
  }

  function resetAnswer() {
    choice.value = '';
    assisted.value = retrySpelling.value = false;
    revealed.value = quick.value = false;
    spellingInput.value = '';
    spellingResult.value = 'idle';
  }

  function ratePlanWord(rating: Rating, id: string, version: number, copy?: CopyAnswer) {
    const plan = activePlan.value;
    if (!plan || currentPlanWord.value?.id !== id || currentPlanWord.value.fsrs.version !== version) {
      errorMsg.value = sessionText.value.changed;
      return;
    }
    if (reviewOnly.value) reviewIndex.value++;
    else {
      today.value = todayIsoDate();
      const snap = rateWord(plan, id, version, rating, today.value, quick.value, Date.now(), copy);
      if (!snap) { errorMsg.value = sessionText.value.changed; return; }
      ext.value.lastUndo = snap;
    }
    errorMsg.value = '';
    resetAnswer();
  }

  function undoRating() {
    const snap = ext.value.lastUndo;
    if (!snap || !activePlan.value) return;
    if (!undoWord(activePlan.value, snap, todayIsoDate())) errorMsg.value = sessionText.value.changed;
    ext.value.lastUndo = null;
    resetAnswer();
  }

  function checkSpelling() {
    if (!currentPlanWord.value || revealed.value || !spellingInput.value.trim()) return;
    const result = spellingOutcome(spellingInput.value, currentPlanWord.value.word, assisted.value);
    if (result === 'retry') {
      spellingInput.value = '';
      retrySpelling.value = true;
      return;
    }
    retrySpelling.value = false;
    spellingResult.value = result;
    revealed.value = result !== 'idle';
  }

  function selfAssess(known: boolean) {
    if (revealed.value || assisted.value || spellingInput.value.trim()) return;
    if (known) {
      quick.value = true;
      spellingResult.value = 'ok';
      revealed.value = true;
    } else assisted.value = true;
  }

  onMount(() => {
    function shortcut(event: KeyboardEvent) {
      if (!studyingPlanId.value || !currentPlanWord.value || event.isComposing || event.repeat ||
        event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
      const target = event.target instanceof Element ? event.target : document.activeElement;
      if (target?.closest('textarea,select,[contenteditable],button,a,[role=dialog]')) return;
      const mode = studyMode.value;
      if (mode === 'spelling' && !assisted.value && !revealed.value && !spellingInput.value.trim() &&
          (!target?.closest('input') || target.matches('[data-spelling]')) &&
          (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
        event.preventDefault();
        selfAssess(event.key === 'ArrowUp');
        return;
      }
      if (target?.closest('input') || !['flashcard', 'simple_flashcard'].includes(mode)) return;
      if (mode === 'flashcard' && (event.code === 'Space' || event.key === ' ')) {
        event.preventDefault();
        revealed.value = !revealed.value;
        return;
      }
      const key = /^(?:Digit|Numpad)([1-4])$/.exec(event.code)?.[1];
      if (key && (revealed.value || mode === 'simple_flashcard')) {
        event.preventDefault();
        const word = currentPlanWord.value;
        ratePlanWord(Number(key) as Rating, word.id, word.fsrs.version);
      }
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  });

  const choiceOptions = View.computed(() => {
    if (!currentPlanWord.value || !activePlan.value) return [];
    const others = activePlan.value.words
      .filter((w) => w.id !== currentPlanWord.value?.id)
      .map((w) => w.meaning)
      .slice(0, 3);
    const pool = [...new Set([currentPlanWord.value.meaning, ...others])];
    return pool.sort((a, b) => a.localeCompare(b));
  });

  // ---------- Notebooks (max 10) ----------
  function createNotebook() {
    const title = newNbTitle.value.trim();
    if (!title) return;
    if (!admin.value && ext.value.notebooks.length >= 10) {
      errorMsg.value = s.value.notebookLimitHit;
      return;
    }
    const nb: VocabNotebook = {
      id: crypto.randomUUID(),
      title,
      description: newNbDesc.value.trim(),
      color: 'blue',
      isPublic: false,
      createdAt: Date.now(),
      entries: [],
    };
    ext.value.notebooks.unshift(nb);
    navigate(notebookLink(nb.id));
    newNbTitle.value = '';
    newNbDesc.value = '';
    flashStatus(s.value.saved);
  }

  function editEntry(entry?: NotebookEntry) {
    editing.value = entry?.id ?? '';
    nbWord.value = entry?.word ?? '';
    nbPhonetic.value = entry?.phonetic ?? '';
    nbMeaning.value = entry?.customMeaning ?? '';
    nbGrammar.value = entry?.grammar ?? '';
    nbExample.value = entry?.example ?? '';
    nbTags.value = entry?.tags.join(', ') ?? '';
    nbNotes.value = entry?.notes ?? '';
  }

  function addNotebookEntry() {
    const nb = activeNb.value;
    const word = nbWord.value.trim();
    if (!nb || !word) return;
    const old = nb.entries.find((e) => e.id === editing.value);
    if (editing.value && !old) { errorMsg.value = s.value.noData; return; }
    if (includesWord(nb.entries, word, editing.value)) {
      statusMsg.value = '';
      errorMsg.value = sessionText.value.already;
      return;
    }
    const match = books.value.map((b) => b.words.find((w) => wordKey(w.word) === wordKey(word))).find(Boolean);
    const values = {
      word, phonetic: nbPhonetic.value.trim() || match?.phonetic || '',
      customMeaning: nbMeaning.value.trim() || (isZh.value ? match?.meaningZh : match?.meaningEn)
        || match?.meaningZh || match?.meaningEn || '',
      grammar: nbGrammar.value.trim() || match?.pos || '', example: nbExample.value.trim() || match?.example || '',
      notes: nbNotes.value.trim(), tags: [...new Set(nbTags.value.split(/[,，]/).map((x) => x.trim()).filter(Boolean))],
    };
    if (old) Object.assign(old, values);
    else nb.entries.unshift({ ...values, id: crypto.randomUUID(), masteryLevel: 0, addedAt: Date.now(), lastReviewed: null });
    remember([{ term: word, meaning: values.customMeaning }]);
    editEntry();
    flashStatus(s.value.saved);
  }

  const filteredNbEntries = View.computed(() => {
    const q = wordKey(nbSearch.value);
    return activeNb.value?.entries.filter((e) => (!nbTag.value || e.tags.includes(nbTag.value)) &&
      [e.word, e.customMeaning, e.notes, e.grammar, e.example, ...e.tags].join(' ').toLowerCase().includes(q)) ?? [];
  });

  // ---------- Custom Decks ----------
  function createDeck() {
    const title = newDeckTitle.value.trim();
    if (!title || !newCards.value.valid) return;
    const deck: CustomDeck = {
      id: crypto.randomUUID(),
      title,
      description: newDeckDesc.value.trim(),
      dailyCount: 20,
      favorite: false,
      createdAt: Date.now(),
      cards: makeCards(newCards.value),
    };
    ext.value.customDecks.unshift(deck);
    selectedDeckId.value = deck.id;
    newDeckTitle.value = '';
    newDeckDesc.value = '';
    report(deck.cards.length, newCards.value.skipped);
    batch.value = append.value = '';
  }

  function batchInput(create: boolean) {
    const input = create ? batch : append;
    const value = create ? newCards.value : extraCards.value;
    const t = sessionText.value;
    return <label className="site-field vocab-batch">
      <span>{create ? t.batch : t.append}</span>
      <textarea rows={3} placeholder={t.batchHint} value={input.value}
        onInput={(event) => input.value = event.currentTarget.value} />
      {input.value && (value.valid ?
        <small className="site-note">{t.preview} {value.pairs.length} · {t.skipped} {value.skipped}</small>
        : <small role="alert" className="site-alert error">{t.batchError}</small>)}
    </label>;
  }

  function appendCustomCard() {
    if (!activeDeck.value || !cardFront.value.trim() || !cardBack.value.trim()) return;
    const id = crypto.randomUUID();
    activeDeck.value.cards.push({
      id,
      front: cardFront.value.trim(),
      back: cardBack.value.trim(),
      hint: cardHint.value.trim(),
      fsrs: createNewFsrsState(id),
    });
    cardFront.value = cardBack.value = cardHint.value = '';
    flashStatus(s.value.saved);
  }



  function sessionLink(plan: LearningPlan) {
    const review = !sessionWords(plan, today.value).length && studiedIds(plan, today.value).size > 0;
    return planPath(plan.id, 'cards') + (review ? '&review=1' : '');
  }

  const modes: { id: StudyModeId; label: () => string }[] = [
    { id: 'flashcard', label: () => s.value.modeFlashcard },
    { id: 'simple_flashcard', label: () => s.value.modeSimpleFlashcard },
    { id: 'read_aloud', label: () => s.value.modeReadAloud },
    { id: 'choice', label: () => s.value.modeChoice },
    { id: 'spelling', label: () => s.value.modeSpelling },
    { id: 'copy', label: () => s.value.modeCopy },
    { id: 'gaze', label: () => gazeText.value.title },
  ];
  return () => {
    const route = routeStore.value;
    if (route.path === '/vocabulary/custom-cards/result') return <CustomDeckResultPage ext={ext.value} />;
    if (route.path === '/vocabulary/custom-cards/study') {
      return <DeckStudy key={JSON.stringify([authStore.value.user?.id, route.search])} ext={ext.value} />;
    }
    if (route.path.startsWith('/vocabulary/practice/') && route.path.endsWith('/doing')) {
      return <TrainingDoing key={JSON.stringify([authStore.value.user?.id, route.path])} mode={route.params.mode ?? ''} />;
    }
    if (notebookId.value !== undefined && !activeNb.value) {
      return (
        <section className="site-page">
          <a className="site-btn sm" href="/vocabulary/notebook">{s.value.words}</a>
          <div className="site-empty">{sessionText.value.unknown}</div>
        </section>
      );
    }
    const visibleCurrentPlanWord = currentPlanWord.value;
    const shownVersion = visibleCurrentPlanWord?.fsrs.version ?? 0;
    const rateShown = (rating: Rating, copy?: CopyAnswer) => visibleCurrentPlanWord &&
      ratePlanWord(rating, visibleCurrentPlanWord.id, shownVersion, copy);
    const visibleActivePlan = activePlan.value;
    const visibleActiveNb = activeNb.value;
    const visibleActiveDeck = activeDeck.value;
    return (
      <>
        {planId.value !== undefined && !visibleActivePlan ? (
          <section className={View.classes('site-page', 'view-vocabsystempage')}>
            <a href="/vocabulary/plans" className={View.classes('site-btn sm', 'view-vocabsystempage')}>
              {s.value.plans}
            </a>
            <div className={View.classes('site-empty', 'view-vocabsystempage')}>{planLabels.value.unknown}</div>
          </section>
        ) : (
          <>
            {activity.value && visibleActivePlan ? (
              <View.Fragment key={View.keyFor(visibleActivePlan.id + activity.value)}>
                {<PlanPracticePage plan={visibleActivePlan} activity={activity.value} ext={ext.value} />}
              </View.Fragment>
            ) : (
              <section className={View.classes('site-page', 'view-vocabsystempage')}>
                {!studyingPlanId.value ? (
                  <>
                    <div className={View.classes('site-head', 'view-vocabsystempage')}>
                      <div className="view-vocabsystempage">
                        <h1 className="view-vocabsystempage">{s.value.groupVocab}</h1>
                        <p className="view-vocabsystempage">{s.value.vocabSubtitle}</p>
                      </div>
                      <div className={View.classes('site-row', 'view-vocabsystempage')}>
                        <button
                          onClick={exportVocabBackup}
                          className={View.classes('site-btn sm', 'view-vocabsystempage')}
                        >
                          {s.value.exportJson}
                        </button>
                      </div>
                    </div>
                    <div role="tablist" className={View.classes('site-tabs', 'view-vocabsystempage')}>
                      <button
                        aria-pressed={tab.value === 'plans'}
                        onClick={() => navigate('/vocabulary/plans')}
                        className={View.classes('site-tab', 'view-vocabsystempage')}
                      >
                        {s.value.plans}
                        {' ('}
                        {ext.value.plans.length}
                        {admin.value ? ')' : '/3)'}
                      </button>
                      <button
                        aria-pressed={tab.value === 'notebooks'}
                        onClick={() => navigate('/vocabulary/notebook')}
                        className={View.classes('site-tab', 'view-vocabsystempage')}
                      >
                        {s.value.words}
                        {' ('}
                        {ext.value.notebooks.length}
                        {admin.value ? ')' : '/10)'}
                      </button>
                      <button
                        aria-pressed={tab.value === 'books'}
                        onClick={() => navigate('/vocabulary/books')}
                        className={View.classes('site-tab', 'view-vocabsystempage')}
                      >
                        {s.value.books}
                      </button>
                      <button
                        aria-pressed={tab.value === 'decks'}
                        onClick={() => {
                          navigate('/vocabulary/custom-cards');

                        }}
                        className={View.classes('site-tab', 'view-vocabsystempage')}
                      >
                        {s.value.customCards}
                        {' ('}
                        {ext.value.customDecks.length}
                        {')'}
                      </button>
                      <button
                        aria-pressed={tab.value === 'training'}
                        onClick={() => {
                          navigate('/vocabulary/practice');

                        }}
                        className={View.classes('site-tab', 'view-vocabsystempage')}
                      >
                        {isZh.value ? '专项训练' : 'Training'}
                      </button>
                    </div>
                  </>
                ) : null}
                {statusMsg.value ? (
                  <div role="status" className={View.classes('site-alert info', 'view-vocabsystempage')}>
                    {statusMsg.value}
                  </div>
                ) : null}
                {errorMsg.value ? (
                  <div role="alert" className={View.classes('site-alert error', 'view-vocabsystempage')}>
                    {errorMsg.value}
                  </div>
                ) : null}
                {tab.value === 'books' ? (
                  <>
                    <p
                      className={View.classes('site-note', 'view-vocabsystempage')}
                      style={View.style('margin-bottom: 14px;')}
                    >
                      {s.value.bookSampleNote}
                    </p>
                    <div className="site-row vocab-import">
                      {planSelector()}
                      {!!ext.value.notebooks.length && <label className="site-row">{sessionText.value.selectNotebook}
                        <select value={activeNb.value?.id} className="inline-inp view-vocabsystempage"
                          onChange={(event) => selectedNotebook.value = event.currentTarget.value}>
                          {ext.value.notebooks.map((nb) => <option key={nb.id} value={nb.id}>{nb.title}</option>)}
                        </select>
                      </label>}
                    </div>
                    {currentBook.value ? (
                      <div
                        className={View.classes('site-row', 'view-vocabsystempage')}
                        style={View.style('margin-bottom:14px;')}
                      >
                        <a href="/vocabulary/books" className={View.classes('site-btn sm', 'view-vocabsystempage')}>
                          {s.value.back}
                        </a>
                        <input
                          type="search"
                          aria-label={s.value.search}
                          placeholder={s.value.search}
                          onInput={(__event) => {
                            bookSearch.value = View.inputValue(__event.currentTarget, bookSearch.value);
                            (() => (bookPage.value = 0))?.();
                          }}
                          className="view-vocabsystempage"
                          value={bookSearch.value ?? ''}
                        />
                        <button
                          disabled={bookPage.value === 0}
                          onClick={() => bookPage.value--}
                          className={View.classes('site-btn sm', 'view-vocabsystempage')}
                        >
                          {s.value.prevPage}
                        </button>
                        <span className={View.classes('site-note', 'view-vocabsystempage')}>
                          {bookPage.value + 1}
                          {' / '}
                          {Math.max(1, Math.ceil(matches.value.length / pageSize))}
                          {' · '}
                          {matches.value.length} {s.value.wordCount}
                        </span>
                        <button
                          disabled={(bookPage.value + 1) * pageSize >= matches.value.length}
                          onClick={() => bookPage.value++}
                          className={View.classes('site-btn sm', 'view-vocabsystempage')}
                        >
                          {s.value.nextPage}
                        </button>
                      </div>
                    ) : null}
                    <div className={View.classes(!bookId.value && 'site-grid-3', 'view-vocabsystempage')}>
                      {View.items(bookId.value ? books.value.filter((b) => b.id === bookId.value) : books.value)
                        .length ? (
                        View.items(bookId.value ? books.value.filter((b) => b.id === bookId.value) : books.value).map(
                          (book, __index) => (
                            <View.Fragment key={View.keyFor(book.id)}>
                              {
                                <article
                                  className={View.classes('site-panel', 'view-vocabsystempage')}
                                  style={View.style('display:grid;gap:10px;')}
                                >
                                  <div
                                    className={View.classes('site-row', 'view-vocabsystempage')}
                                    style={View.style('justify-content: space-between;')}
                                  >
                                    <span className={View.classes('site-pill blue', 'view-vocabsystempage')}>
                                      {book.level}
                                    </span>
                                    <small className={View.classes('site-note', 'view-vocabsystempage')}>
                                      {book.words.length} {s.value.wordCount}
                                    </small>
                                  </div>
                                  <h3
                                    className="view-vocabsystempage"
                                    style={View.style('font-size:15.5px;font-weight:650;')}
                                  >
                                    {isZh.value ? book.titleZh : book.titleEn}
                                  </h3>
                                  <p className={View.classes('site-note', 'view-vocabsystempage')}>
                                    {isZh.value ? book.descZh : book.descEn}
                                  </p>
                                  {!bookId.value ? (
                                    <a
                                      href={'/vocabulary/books/' + book.id}
                                      className={View.classes('site-btn sm', 'view-vocabsystempage')}
                                    >
                                      {s.value.open}
                                    </a>
                                  ) : null}
                                  {bookId.value ? importBar(book.words, book) : <button
                                    onClick={() => importBookToPlan(book.id)}
                                    className={View.classes('site-btn primary sm', 'view-vocabsystempage')}
                                  >
                                    <Plus size={14} />
                                    {s.value.importBook}
                                  </button>}
                                  <div
                                    className={View.classes('site-list', 'view-vocabsystempage')}
                                    style={View.style('margin-top:4px;')}
                                  >
                                    {View.items(
                                      bookId.value
                                        ? matches.value.slice(
                                            bookPage.value * pageSize,
                                            (bookPage.value + 1) * pageSize,
                                          )
                                        : book.words.slice(0, 4),
                                    ).map((w, __index) => (
                                      <View.Fragment key={View.keyFor(__index)}>
                                        {
                                          <div
                                            className={View.classes('site-list-row', 'view-vocabsystempage')}
                                            style={View.style('padding:8px 0;')}
                                          >
                                            <div className="view-vocabsystempage">
                                              <strong className="view-vocabsystempage">{w.word}</strong>{' '}
                                              <small className={View.classes('site-note', 'view-vocabsystempage')}>
                                                {w.phonetic} {w.pos}
                                              </small>
                                              {bookId.value && w.example ? (
                                                <p className={View.classes('site-note', 'view-vocabsystempage')}>
                                                  {w.example}
                                                </p>
                                              ) : null}
                                              <div className={View.classes('site-note', 'view-vocabsystempage')}>
                                                {isZh.value ? w.meaningZh : w.meaningEn}
                                              </div>
                                            </div>
                                            <div
                                              className={View.classes('site-row', 'view-vocabsystempage')}
                                              style={View.style('gap:4px;')}
                                            >
                                              {bookId.value && checkbox(w)}
                                              <button
                                                aria-label={s.value.pronounce}
                                                onClick={() => speak(w.word)}
                                                className={View.classes('site-btn sm', 'view-vocabsystempage')}
                                              >
                                                <Volume2 size={13} />
                                              </button>
                                              <button
                                                aria-label={s.value.addToNotebook}
                                                onClick={() => transfer([w], activeNb.value)}
                                                className={View.classes('site-btn sm', 'view-vocabsystempage')}
                                              >
                                                <BookMarked size={13} />
                                              </button>
                                            </div>
                                          </div>
                                        }
                                      </View.Fragment>
                                    ))}
                                  </div>
                                </article>
                              }
                            </View.Fragment>
                          ),
                        )
                      ) : (
                        <div className={View.classes('site-empty', 'view-vocabsystempage')}>{s.value.noData}</div>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    {tab.value === 'plans' ? (
                      <>
                        {studyingPlanId.value && visibleActivePlan ? (
                          <>
                            <div
                              className={View.classes('site-row', 'view-vocabsystempage')}
                              style={View.style('justify-content: space-between; margin-bottom: 12px;')}
                            >
                              <a
                                href={planPath(visibleActivePlan.id)}
                                className={View.classes('site-btn sm', 'view-vocabsystempage')}
                              >
                                {s.value.back}
                              </a>
                              <h1 className="view-vocabsystempage">
                                {visibleActivePlan.name}
                                {' · '}
                                {reviewOnly.value ? planLabels.value.review : s.value.startPlanStudy}
                              </h1>
                              <div className={View.classes('site-row', 'view-vocabsystempage')}>
                                {!reviewOnly.value && ext.value.lastUndo?.day === today.value && canUndoFor(ext.value.lastUndo, 'plan', visibleActivePlan.id) ? (
                                  <button
                                    onClick={undoRating}
                                    className={View.classes('site-btn sm', 'view-vocabsystempage')}
                                  >
                                    <RotateCcw size={13} />
                                    {s.value.undoRating}
                                  </button>
                                ) : null}
                                <span className={View.classes('site-pill blue', 'view-vocabsystempage')}>
                                  {s.value.dueToday}
                                  {': '}
                                  {planDueWords.value.length}
                                </span>
                              </div>
                            </div>
                            <div
                              className={View.classes('site-row', 'view-vocabsystempage')}
                              style={View.style('margin-bottom: 14px;')}
                            >
                              {View.items(modes).map((m, __index) => (
                                <View.Fragment key={View.keyFor(__index)}>
                                  {
                                    <button
                                      onClick={() => {
                                        visibleActivePlan.studyMode = m.id;
                                        resetAnswer();
                                      }}
                                      className={View.classes(
                                        'site-btn sm',
                                        studyMode.value === m.id && 'primary',
                                        'view-vocabsystempage',
                                      )}
                                    >
                                      {m.label()}
                                    </button>
                                  }
                                </View.Fragment>
                              ))}
                            </div>
                            {studyMode.value === 'read_aloud' && visibleCurrentPlanWord ? (
                              <VocabReadAloud
                                key={visibleCurrentPlanWord.id + ':' + shownVersion}
                                word={visibleCurrentPlanWord}
                                intervals={previewIntervals(visibleCurrentPlanWord.fsrs)}
                                reviewOnly={reviewOnly.value}
                                rate={rateShown}
                              />
                            ) : studyMode.value === 'copy' && visibleCurrentPlanWord ? (
                              <VocabCopy
                                key={visibleCurrentPlanWord.id + ':' + shownVersion}
                                word={visibleCurrentPlanWord}
                                remaining={Math.max(1, answerGoal(visibleActivePlan, visibleCurrentPlanWord, today.value)
                                  - (visibleCurrentPlanWord.progress?.mode === 'copy' && visibleCurrentPlanWord.progress.day === today.value
                                    ? visibleCurrentPlanWord.progress.correct : 0))}
                                defaultDays={visibleActivePlan.copyReviewDays ?? 2}
                                reviewOnly={reviewOnly.value}
                                submit={(copy) => rateShown(3, copy)}
                              />
                            ) : studyMode.value === 'gaze' && visibleCurrentPlanWord ? (
                              <GazePractice
                                labels={gazeText.value}
                                site={s.value}
                                word={visibleCurrentPlanWord}
                                cardId={visibleCurrentPlanWord.id + ':' + visibleCurrentPlanWord.fsrs.reps}
                                intervals={previewIntervals(visibleCurrentPlanWord.fsrs)}
                                reviewOnly={reviewOnly.value}
                                revealed={revealed.value}
                                reveal={() => { revealed.value = true; }}
                                rate={rateShown}
                                speak={() => speak(visibleCurrentPlanWord.word)}
                              />
                            ) : visibleCurrentPlanWord ? (
                              (() => {
                                const intervals = previewIntervals(visibleCurrentPlanWord.fsrs);
                                return (
                                  <div className={View.classes('study-card', 'view-vocabsystempage')}>
                                    <small className={View.classes('site-note', 'view-vocabsystempage')}>
                                      {visibleActivePlan.name}
                                      {' · '}
                                      {studyMode.value}
                                    </small>
                                    {studyMode.value === 'flashcard' && <small className="site-note">{sessionText.value.keys}</small>}
                                    {studyMode.value === 'spelling' && <small className="site-note">{sessionText.value.quick}</small>}
                                    {!reviewOnly.value && ['spelling', 'choice'].includes(studyMode.value) &&
                                      <small>{sessionText.value.position} {visibleCurrentPlanWord.progress?.mode === studyMode.value
                                        && visibleCurrentPlanWord.progress.day === today.value ? visibleCurrentPlanWord.progress.correct : 0}
                                        {' / '}{answerGoal(visibleActivePlan, visibleCurrentPlanWord, today.value)}</small>}
                                    {studyMode.value === 'spelling' ? (
                                      <>
                                        <p
                                          className="view-vocabsystempage"
                                          style={View.style('font-size:18px;font-weight:600;')}
                                        >
                                          {visibleCurrentPlanWord.meaning}
                                        </p>
                                        {assisted.value && !revealed.value && (
                                          <div className="revealed view-vocabsystempage" role="status">
                                            <strong>{visibleCurrentPlanWord.word}</strong>
                                            <p>{retrySpelling.value ? wordPracticeText.value.wrong : wordPracticeText.value.repeat}</p>
                                          </div>
                                        )}
                                        {!assisted.value && !revealed.value && !spellingInput.value.trim() && (
                                          <div className="site-row">
                                            <button className="site-btn sm" onClick={() => selfAssess(true)}>{wordPracticeText.value.known}</button>
                                            <button className="site-btn sm" onClick={() => selfAssess(false)}>{wordPracticeText.value.unknown}</button>
                                          </div>
                                        )}
                                        <div
                                          className={View.classes('site-row', 'view-vocabsystempage')}
                                          style={View.style('width:min(360px,100%);')}
                                        >
                                          <input
                                            data-spelling=""
                                            autoComplete="off" autoCapitalize="none" spellCheck={false}
                                            disabled={revealed.value}
                                            placeholder={s.value.wordInput}
                                            onKeyDown={(e) => {
                                              if (e.key === 'Enter' && !e.nativeEvent.isComposing) checkSpelling();
                                            }}
                                            className={View.classes('inline-inp', 'view-vocabsystempage')}
                                            value={spellingInput.value ?? ''}
                                            onInput={(__event) => {
                                              spellingInput.value = View.inputValue(
                                                __event.currentTarget,
                                                spellingInput.value,
                                              );
                                            }}
                                          />
                                          <button
                                            disabled={revealed.value || !spellingInput.value.trim()}
                                            onClick={checkSpelling}
                                            className={View.classes('site-btn primary sm', 'view-vocabsystempage')}
                                          >
                                            {s.value.submit}
                                          </button>
                                        </div>
                                        {spellingResult.value !== 'idle' ? (
                                          <span
                                            className={View.classes(
                                              'site-pill',
                                              spellingResult.value === 'ok' && 'green',
                                              spellingResult.value === 'bad' && 'red',
                                              'view-vocabsystempage',
                                            )}
                                          >
                                            {spellingResult.value === 'ok' ? 'OK' : visibleCurrentPlanWord.word}
                                          </span>
                                        ) : null}
                                      </>
                                    ) : (
                                      <>
                                        <div className={View.classes('site-row', 'view-vocabsystempage')}>
                                          <strong
                                            className="view-vocabsystempage"
                                            style={View.style('font-size:28px;')}
                                          >
                                            {visibleCurrentPlanWord.word}
                                          </strong>
                                          <button
                                            aria-label={s.value.pronounce}
                                            onClick={() => speak(visibleCurrentPlanWord.word)}
                                            className={View.classes('site-btn sm', 'view-vocabsystempage')}
                                          >
                                            <Volume2 size={15} />
                                          </button>
                                        </div>
                                        {visibleCurrentPlanWord.phonetic && studyMode.value !== 'simple_flashcard' ? (
                                          <small className={View.classes('site-note', 'view-vocabsystempage')}>
                                            {visibleCurrentPlanWord.phonetic}
                                          </small>
                                        ) : null}
                                        {studyMode.value === 'choice' ? (
                                          <div
                                            className={View.classes('site-row', 'view-vocabsystempage')}
                                            style={View.style('justify-content:center;')}
                                          >
                                            {View.items(choiceOptions.value).map((opt, __index) => (
                                              <View.Fragment key={View.keyFor(__index)}>
                                                {
                                                  <button
                                                    disabled={revealed.value}
                                                    onClick={() => {
                                                      choice.value = opt;
                                                      revealed.value = true;
                                                    }}
                                                    className={View.classes(
                                                      'site-btn sm',
                                                      choice.value === opt && 'primary',
                                                      'view-vocabsystempage',
                                                    )}
                                                  >
                                                    {opt}
                                                  </button>
                                                }
                                              </View.Fragment>
                                            ))}
                                          </div>
                                        ) : null}
                                      </>
                                    )}
                                    {revealed.value ? (
                                      <>
                                        <div className={View.classes('revealed', 'view-vocabsystempage')}>
                                          <p className="view-vocabsystempage">
                                            {choice.value ? (
                                              <span
                                                className={View.classes(
                                                  'site-pill',
                                                  choice.value === visibleCurrentPlanWord.meaning && 'green',
                                                  choice.value !== visibleCurrentPlanWord.meaning && 'red',
                                                  'view-vocabsystempage',
                                                )}
                                              >
                                                {choice.value === visibleCurrentPlanWord.meaning ? '✓' : '✕'}
                                              </span>
                                            ) : null}{' '}
                                            <strong className="view-vocabsystempage">
                                              {visibleCurrentPlanWord.meaning}
                                            </strong>
                                          </p>
                                          {visibleCurrentPlanWord.example && studyMode.value !== 'simple_flashcard' ? (
                                            <p className={View.classes('site-note', 'view-vocabsystempage')}>
                                              {visibleCurrentPlanWord.example}
                                            </p>
                                          ) : null}
                                        </div>
                                        <div
                                          className={View.classes('site-row', 'view-vocabsystempage')}
                                          style={View.style('justify-content:center;')}
                                        >
                                          {reviewOnly.value ? (
                                            <button
                                              onClick={() => rateShown(3)}
                                              className={View.classes('site-btn primary sm', 'view-vocabsystempage')}
                                            >
                                              {s.value.nextPage}
                                            </button>
                                          ) : ['spelling', 'choice'].includes(studyMode.value) ? (
                                            <button className="site-btn primary sm" onClick={() => {
                                              const correct = studyMode.value === 'choice' ? choice.value === visibleCurrentPlanWord.meaning : spellingResult.value === 'ok';
                                              rateShown(correct ? (quick.value ? 4 : 3) : 1);
                                            }}>{sessionText.value.next}</button>
                                          ) : (
                                            <>
                                              <button
                                                onClick={() => rateShown(1)}
                                                className={View.classes('site-btn danger sm', 'view-vocabsystempage')}
                                              >
                                                {s.value.rateAgain}
                                                {' ('}
                                                {intervals[1]}
                                                {')'}
                                              </button>
                                              <button
                                                onClick={() => rateShown(2)}
                                                className={View.classes('site-btn sm', 'view-vocabsystempage')}
                                              >
                                                {s.value.rateHard}
                                                {' ('}
                                                {intervals[2]}
                                                {')'}
                                              </button>
                                              <button
                                                onClick={() => rateShown(3)}
                                                className={View.classes('site-btn primary sm', 'view-vocabsystempage')}
                                              >
                                                {s.value.rateGood}
                                                {' ('}
                                                {intervals[3]}
                                                {')'}
                                              </button>
                                              <button
                                                onClick={() => rateShown(4)}
                                                className={View.classes('site-btn sm', 'view-vocabsystempage')}
                                              >
                                                {s.value.rateEasy}
                                                {' ('}
                                                {intervals[4]}
                                                {')'}
                                              </button>
                                            </>
                                          )}
                                        </div>
                                      </>
                                    ) : studyMode.value === 'spelling' || studyMode.value === 'choice' ? null : (
                                      <button
                                        onClick={() => (revealed.value = true)}
                                        className={View.classes('site-btn primary', 'view-vocabsystempage')}
                                      >
                                        {s.value.revealAnswer}
                                      </button>
                                    )}
                                  </div>
                                );
                              })()
                            ) : (
                              <div className={View.classes('site-empty', 'view-vocabsystempage')}>
                                {s.value.noDueInPlan}
                              </div>
                            )}
                          </>
                        ) : (
                          <>
                            {planId.value === undefined ? (
                              <>
                                <form
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    createPlan();
                                  }}
                                  className={View.classes('site-panel site-row', 'view-vocabsystempage')}
                                  style={View.style('margin-bottom: 16px;')}
                                >
                                  <input
                                    placeholder={s.value.planName}
                                    maxLength={48}
                                    className={View.classes('inline-inp', 'view-vocabsystempage')}
                                    style={View.style('flex:1;')}
                                    value={newPlanName.value ?? ''}
                                    onInput={(__event) => {
                                      newPlanName.value = View.inputValue(__event.currentTarget, newPlanName.value);
                                    }}
                                  />
                                  <input
                                    type="number"
                                    min="1"
                                    max="200"
                                    aria-label={s.value.dailyCount}
                                    className={View.classes('inline-inp', 'view-vocabsystempage')}
                                    style={View.style('width:96px;')}
                                    value={newPlanDaily.value ?? ''}
                                    onInput={(__event) => {
                                      newPlanDaily.value = View.inputValue(__event.currentTarget, newPlanDaily.value);
                                    }}
                                  />
                                  <button
                                    type="submit"
                                    disabled={(!admin.value && ext.value.plans.length >= 3) || !newPlanName.value.trim()}
                                    className={View.classes('site-btn primary', 'view-vocabsystempage')}
                                  >
                                    <Plus size={15} />
                                    {s.value.addPlan}
                                  </button>
                                </form>
                                <div
                                  className={View.classes('site-grid-3', 'view-vocabsystempage')}
                                  style={View.style('margin-bottom: 20px;')}
                                >
                                  {View.items(favoriteFirst(ext.value.plans)).map((plan, __index) => (
                                    <View.Fragment key={View.keyFor(plan.id)}>
                                      {(() => {
                                        const due = sessionWords(plan, today.value).length;
                                        return (
                                          <article
                                            className={View.classes('site-panel', 'view-vocabsystempage')}
                                            style={View.style('display:grid;gap:8px;')}
                                          >
                                            <div
                                              className={View.classes('site-row', 'view-vocabsystempage')}
                                              style={View.style('justify-content: space-between;')}
                                            >
                                              <a
                                                href={planPath(plan.id)}
                                                className="view-vocabsystempage"
                                                style={View.style('font-weight:650;text-align:left;')}
                                              >
                                                {plan.name}
                                              </a>
                                              <button
                                                aria-label={plan.favorite ? s.value.unfavorite : s.value.favorite}
                                                onClick={() => {
                                                  toggleFavorite(plan);
                                                }}
                                                className={View.classes('site-btn sm', 'view-vocabsystempage')}
                                              >
                                                <Star
                                                  size={13}
                                                  fill={plan.favorite ? '#d97706' : 'none'}
                                                  color={plan.favorite ? '#d97706' : 'currentColor'}
                                                />
                                              </button>
                                            </div>
                                            <div className={View.classes('site-row', 'view-vocabsystempage')}>
                                              <span className={View.classes('site-pill blue', 'view-vocabsystempage')}>
                                                {s.value.dueToday}
                                                {': '}
                                                {due}
                                              </span>
                                              <span className={View.classes('site-pill', 'view-vocabsystempage')}>
                                                {s.value.studiedToday}
                                                {': '}
                                                {studiedIds(plan, today.value).size}
                                                {'/'}
                                                {plan.dailyCount}
                                              </span>
                                            </div>
                                            {plan.lockedDay === today.value ? (
                                              <small className={View.classes('site-note', 'view-vocabsystempage')}>
                                                {s.value.planQuotaLocked}
                                              </small>
                                            ) : null}
                                            <div className={View.classes('site-row', 'view-vocabsystempage')}>
                                              <a
                                                href={planPath(plan.id)}
                                                className={View.classes('site-btn sm', 'view-vocabsystempage')}
                                              >
                                                {planLabels.value.detail}
                                              </a>
                                              {due || studiedIds(plan, today.value).size ? (
                                                <a
                                                  href={sessionLink(plan)}
                                                  className={View.classes(
                                                    'site-btn primary sm',
                                                    'view-vocabsystempage',
                                                  )}
                                                >
                                                  {due ? s.value.startPlanStudy : planLabels.value.review}
                                                </a>
                                              ) : null}
                                              <button
                                                aria-label={s.value.delete}
                                                onClick={() => {
                                                  if (!confirm(s.value.confirmDelete)) return;
                                                  ext.value.plans = ext.value.plans.filter((p) => p.id !== plan.id);
                                                }}
                                                className={View.classes('site-btn danger sm', 'view-vocabsystempage')}
                                              >
                                                <Trash2 size={13} />
                                              </button>
                                            </div>
                                          </article>
                                        );
                                      })()}
                                    </View.Fragment>
                                  ))}
                                </div>
                              </>
                            ) : (
                              <>
                                {visibleActivePlan ? (
                                  <div className={View.classes('site-section', 'view-vocabsystempage')}>
                                    <div
                                      className={View.classes('site-row', 'view-vocabsystempage')}
                                      style={View.style('justify-content:space-between;')}
                                    >
                                      <a
                                        href="/vocabulary/plans"
                                        className={View.classes('site-btn sm', 'view-vocabsystempage')}
                                      >
                                        {s.value.back}
                                      </a>
                                      <h2 className="view-vocabsystempage">
                                        {visibleActivePlan.name}
                                        {' ('}
                                        {visibleActivePlan.words.length}
                                        {')'}
                                      </h2>
                                      <span className={View.classes('site-pill blue', 'view-vocabsystempage')}>
                                        {s.value.studiedToday}
                                        {' · '}
                                        {studiedIds(visibleActivePlan, today.value).size}
                                        {'/'}
                                        {visibleActivePlan.dailyCount}
                                      </span>
                                    </div>
                                    <div className={View.classes('site-panel plan-settings', 'view-vocabsystempage')}>
                                      <label className={View.classes('site-field', 'view-vocabsystempage')}>
                                        <span className="view-vocabsystempage">{s.value.planName}</span>
                                        <input
                                          maxLength={48}
                                          value={visibleActivePlan.name}
                                          onChange={(event) => {
                                            const name = event.currentTarget.value.trim();
                                            if (name) visibleActivePlan.name = name;
                                            event.currentTarget.value = visibleActivePlan.name;
                                          }}
                                          className="view-vocabsystempage"
                                        />
                                      </label>
                                      <label className={View.classes('site-field', 'view-vocabsystempage')}>
                                        <span className="view-vocabsystempage">{s.value.dailyCount}</span>
                                        <input
                                          type="number"
                                          min="1"
                                          max="200"
                                          disabled={visibleActivePlan.lockedDay === today.value}
                                          value={visibleActivePlan.dailyCount}
                                          onChange={(event) => {
                                            if (event.currentTarget.validity.valid && event.currentTarget.value)
                                              visibleActivePlan.dailyCount = event.currentTarget.valueAsNumber;
                                            event.currentTarget.value = String(visibleActivePlan.dailyCount);
                                          }}
                                          className="view-vocabsystempage"
                                        />
                                      </label>
                                      <label className={View.classes('site-field', 'view-vocabsystempage')}>
                                        <span className="view-vocabsystempage">{planLabels.value.reviewDays}</span>
                                        <input
                                          type="number"
                                          min="0"
                                          max="365"
                                          disabled={visibleActivePlan.lockedDay === today.value}
                                          value={visibleActivePlan.articleReviewDays ?? 7}
                                          onChange={(event) => {
                                            if (event.currentTarget.validity.valid && event.currentTarget.value)
                                              visibleActivePlan.articleReviewDays = event.currentTarget.valueAsNumber;
                                            event.currentTarget.value = String(
                                              visibleActivePlan.articleReviewDays ?? 7,
                                            );
                                          }}
                                          className="view-vocabsystempage"
                                        />
                                      </label>
                                      {([
                                        ['masteryTarget', sessionText.value.mastery, 1, 5, 2],
                                        ['copyRepetitions', sessionText.value.copies, 1, 20, 3],
                                        ['copyReviewDays', sessionText.value.copyDays, 0, 365, 2],
                                      ] as const).map(([field, label, min, max, fallback]) => (
                                        <label className="site-field view-vocabsystempage" key={field}>
                                          <span>{label}</span>
                                          <input type="number" min={min} max={max} step={1}
                                            disabled={field === 'copyReviewDays' && visibleActivePlan.lockedDay === today.value}
                                            defaultValue={visibleActivePlan[field] ?? fallback}
                                            onChange={(event) => {
                                              if (event.currentTarget.validity.valid && event.currentTarget.value)
                                                visibleActivePlan[field] = event.currentTarget.valueAsNumber;
                                            }}
                                            onBlur={(event) => event.currentTarget.value = String(visibleActivePlan[field] ?? fallback)} />
                                        </label>
                                      ))}
                                      <label className={View.classes('site-field', 'view-vocabsystempage')}>
                                        <span className="view-vocabsystempage">{s.value.studyMode}</span>
                                        <select
                                          value={studyMode.value}
                                          onChange={(event) =>
                                            (visibleActivePlan.studyMode = event.currentTarget.value as StudyModeId)
                                          }
                                          className="view-vocabsystempage"
                                        >
                                          {View.items(modes).map((mode, __index) => (
                                            <View.Fragment key={View.keyFor(__index)}>
                                              {
                                                <option value={mode.id} className="view-vocabsystempage">
                                                  {mode.label()}
                                                </option>
                                              }
                                            </View.Fragment>
                                          ))}
                                        </select>
                                      </label>
                                      {visibleActivePlan.lockedDay === today.value ? (
                                        <p className={View.classes('site-note', 'view-vocabsystempage')}>
                                          {s.value.planQuotaLocked}
                                        </p>
                                      ) : null}
                                      <div className={View.classes('site-row', 'view-vocabsystempage')}>
                                        {planDueWords.value.length ||
                                        studiedIds(visibleActivePlan, today.value).size ? (
                                          <a
                                            href={sessionLink(visibleActivePlan)}
                                            className={View.classes('site-btn primary sm', 'view-vocabsystempage')}
                                          >
                                            {planDueWords.value.length
                                              ? s.value.startPlanStudy
                                              : planLabels.value.review}
                                          </a>
                                        ) : (
                                          <span className={View.classes('site-note', 'view-vocabsystempage')}>
                                            {visibleActivePlan.words.length
                                              ? s.value.noDueInPlan
                                              : planLabels.value.noTargets}
                                          </span>
                                        )}
                                        <a
                                          href={planPath(visibleActivePlan.id, 'article')}
                                          className={View.classes('site-btn sm', 'view-vocabsystempage')}
                                        >
                                          {s.value.articleCopy}
                                          {visibleActivePlan.articleCopyDone && (!visibleActivePlan.articleDay || visibleActivePlan.articleDay === today.value) ? ' ✓' : ''}
                                        </a>
                                        <a
                                          href={planPath(visibleActivePlan.id, 'story')}
                                          className={View.classes('site-btn sm', 'view-vocabsystempage')}
                                        >
                                          {s.value.storyMode}
                                          {visibleActivePlan.storyModeDone && (!visibleActivePlan.storyDay || visibleActivePlan.storyDay === today.value) ? ' ✓' : ''}
                                        </a>
                                      </div>
                                    </div>
                                    <form
                                      onSubmit={(e) => {
                                        e.preventDefault();
                                        addWordToPlan();
                                      }}
                                      className={View.classes('site-row', 'view-vocabsystempage')}
                                      style={View.style('margin-bottom: 12px;')}
                                    >
                                      <input
                                        placeholder={s.value.wordInput}
                                        className={View.classes('inline-inp', 'view-vocabsystempage')}
                                        style={View.style('width:180px;')}
                                        value={manualWord.value ?? ''}
                                        onInput={(__event) => {
                                          manualWord.value = View.inputValue(__event.currentTarget, manualWord.value);
                                        }}
                                      />
                                      <input
                                        placeholder={s.value.meaningInput}
                                        className={View.classes('inline-inp', 'view-vocabsystempage')}
                                        style={View.style('flex:1;')}
                                        value={manualMeaning.value ?? ''}
                                        onInput={(__event) => {
                                          manualMeaning.value = View.inputValue(
                                            __event.currentTarget,
                                            manualMeaning.value,
                                          );
                                        }}
                                      />
                                      <button
                                        type="submit"
                                        className={View.classes('site-btn sm', 'view-vocabsystempage')}
                                      >
                                        <Plus size={14} />
                                        {s.value.add}
                                      </button>
                                    </form>
                                    <div
                                      className={View.classes('site-panel', 'view-vocabsystempage')}
                                      style={View.style('display:grid;gap:8px;margin-bottom:14px;')}
                                    >
                                      <textarea
                                        rows={3}
                                        placeholder={s.value.aiParsePlaceholder}
                                        className={View.classes('inline-inp', 'view-vocabsystempage')}
                                        value={parseText.value ?? ''}
                                        onInput={(__event) => {
                                          parseText.value = View.inputValue(__event.currentTarget, parseText.value);
                                        }}
                                      />
                                      <div className={View.classes('site-row', 'view-vocabsystempage')}>
                                        <button
                                          disabled={busy.value || !parseText.value.trim()}
                                          onClick={parseVocabWithWorkflow}
                                          className={View.classes('site-btn sm primary', 'view-vocabsystempage')}
                                        >
                                          <WandSparkles size={13} />
                                          {s.value.aiParseText}
                                        </button>
                                        <button
                                          disabled={!parseText.value.trim()}
                                          onClick={importLocalLines}
                                          className={View.classes('site-btn sm', 'view-vocabsystempage')}
                                        >
                                          {'word - meaning'}
                                        </button>
                                      </div>
                                      <WorkflowPipelineBar meta={wfMeta.value} />
                                    </div>
                                    <div className={View.classes('site-row', 'view-vocabsystempage')}>
                                      <input
                                        type="search"
                                        placeholder={planLabels.value.filter}
                                        aria-label={planLabels.value.filter}
                                        onInput={(__event) => {
                                          planSearch.value = View.inputValue(__event.currentTarget, planSearch.value);
                                          (() => (planPage.value = 0))?.();
                                        }}
                                        className={View.classes('inline-inp', 'view-vocabsystempage')}
                                        value={planSearch.value ?? ''}
                                      />
                                      <select aria-label={sessionText.value.sort} className="inline-inp view-vocabsystempage" value={sortBy.value}
                                        onChange={(e) => { sortBy.value = e.currentTarget.value; planPage.value = 0; }}>
                                        <option value="">{sessionText.value.original}</option>
                                        <option value="word">{sessionText.value.alpha}</option>
                                        <option value="mastery">{s.value.mastery}</option>
                                      </select>
                                      <button className="site-btn sm" disabled={!sortBy.value} onClick={() => {
                                        descending.value = !descending.value;
                                        planPage.value = 0;
                                      }}>{descending.value ? sessionText.value.desc : sessionText.value.asc}</button>
                                      <button
                                        aria-pressed={favoritesOnly.value}
                                        onClick={() => {
                                          favoritesOnly.value = !favoritesOnly.value;
                                          planPage.value = 0;
                                        }}
                                        className={View.classes(
                                          'site-btn sm',
                                          favoritesOnly.value && 'primary',
                                          'view-vocabsystempage',
                                        )}
                                      >
                                        {s.value.filterFavorites}
                                      </button>
                                      <button
                                        disabled={!currentPage.value}
                                        onClick={() => (planPage.value = currentPage.value - 1)}
                                        className={View.classes('site-btn sm', 'view-vocabsystempage')}
                                      >
                                        {s.value.prevPage}
                                      </button>
                                      <span className="view-vocabsystempage">
                                        {currentPage.value + 1}
                                        {' / '}
                                        {pageCount.value}
                                      </span>
                                      <button
                                        disabled={currentPage.value >= pageCount.value - 1}
                                        onClick={() => (planPage.value = currentPage.value + 1)}
                                        className={View.classes('site-btn sm', 'view-vocabsystempage')}
                                      >
                                        {s.value.nextPage}
                                      </button>
                                    </div>
                                    <div className={View.classes('site-list', 'view-vocabsystempage')}>
                                      {View.items(
                                        filteredWords.value.slice(
                                          currentPage.value * pageSize,
                                          (currentPage.value + 1) * pageSize,
                                        ),
                                      ).length ? (
                                        View.items(
                                          filteredWords.value.slice(
                                            currentPage.value * pageSize,
                                            (currentPage.value + 1) * pageSize,
                                          ),
                                        ).map((w, __index) => (
                                          <View.Fragment key={View.keyFor(w.id)}>
                                            {(() => {
                                              const favorite =
                                                visibleActivePlan.favoriteWordIds?.includes(w.id) ?? false;
                                              return (
                                                <div className={View.classes('site-list-row', 'view-vocabsystempage')}>
                                                  <div className="view-vocabsystempage">
                                                    <strong className="view-vocabsystempage">{w.word}</strong>{' '}
                                                    <small
                                                      className={View.classes('site-note', 'view-vocabsystempage')}
                                                    >
                                                      {w.phonetic}
                                                    </small>
                                                    <input
                                                      aria-label={s.value.meaningInput}
                                                      value={w.meaning}
                                                      onChange={(event) => {
                                                        w.meaning = event.currentTarget.value.trim() || w.meaning;
                                                        event.currentTarget.value = w.meaning;
                                                      }}
                                                      className={View.classes('inline-inp', 'view-vocabsystempage')}
                                                    />
                                                  </div>
                                                  <div className={View.classes('site-row', 'view-vocabsystempage')}>
                                                    <label className={View.classes('site-row', 'view-vocabsystempage')}>
                                                      <span
                                                        className={View.classes('site-note', 'view-vocabsystempage')}
                                                      >
                                                        {isDueToday(w.fsrs)
                                                          ? s.value.dueToday
                                                          : planLabels.value.reviewDays}
                                                      </span>
                                                      <input
                                                        type="number"
                                                        min="0"
                                                        max="365"
                                                        value={Math.max(
                                                          0,
                                                          Math.round(
                                                            (w.fsrs.dueAt -
                                                              new Date(today.value + 'T00:00:00').getTime()) /
                                                              86_400_000,
                                                          ),
                                                        )}
                                                        onChange={(event) => {
                                                          const input = event.currentTarget;
                                                          if (!input.value || !input.validity.valid) return;
                                                          const due = new Date();
                                                          if (input.valueAsNumber)
                                                            due.setHours(input.valueAsNumber * 24, 0, 0, 0);
                                                          delete w.progress;
                                                          w.fsrs = {
                                                            ...w.fsrs,
                                                            state: 2,
                                                            dueAt: due.getTime(),
                                                            version: w.fsrs.version + 1,
                                                          };
                                                          if (!input.valueAsNumber)
                                                            visibleActivePlan.studiedTodayIds =
                                                              visibleActivePlan.studiedTodayIds.filter(
                                                                (id) => id !== w.id,
                                                              );
                                                          if (
                                                            ext.value.lastUndo?.ownerId === visibleActivePlan.id &&
                                                            ext.value.lastUndo.itemId === w.id
                                                          )
                                                            ext.value.lastUndo = null;
                                                        }}
                                                        className={View.classes('inline-inp', 'view-vocabsystempage')}
                                                        style={View.style('width:74px;')}
                                                      />
                                                    </label>
                                                    <button
                                                      aria-label={s.value.pronounce}
                                                      onClick={() => speak(w.word)}
                                                      className={View.classes('site-btn sm', 'view-vocabsystempage')}
                                                    >
                                                      <Volume2 size={13} />
                                                    </button>
                                                    <button
                                                      aria-label={favorite ? s.value.unfavorite : s.value.favorite}
                                                      aria-pressed={favorite}
                                                      onClick={() => {
                                                        const ids = visibleActivePlan.favoriteWordIds ?? [];
                                                        visibleActivePlan.favoriteWordIds = favorite
                                                          ? ids.filter((id) => id !== w.id)
                                                          : [...ids, w.id];
                                                      }}
                                                      className={View.classes('site-btn sm', 'view-vocabsystempage')}
                                                    >
                                                      <Star size={13} fill={favorite ? '#d97706' : 'none'} />
                                                    </button>
                                                    <button
                                                      aria-label={s.value.delete}
                                                      onClick={() => {
                                                        if (!confirm(s.value.confirmDelete)) return;
                                                        visibleActivePlan.words = visibleActivePlan.words.filter(
                                                          (x) => x.id !== w.id,
                                                        );
                                                        visibleActivePlan.favoriteWordIds =
                                                          visibleActivePlan.favoriteWordIds?.filter(
                                                            (id) => id !== w.id,
                                                          );
                                                        visibleActivePlan.studiedTodayIds =
                                                          visibleActivePlan.studiedTodayIds.filter((id) => id !== w.id);
                                                      }}
                                                      className={View.classes('site-btn sm', 'view-vocabsystempage')}
                                                    >
                                                      <Trash2 size={13} />
                                                    </button>
                                                  </div>
                                                </div>
                                              );
                                            })()}
                                          </View.Fragment>
                                        ))
                                      ) : (
                                        <div className={View.classes('site-empty', 'view-vocabsystempage')}>
                                          {s.value.noData}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                ) : null}
                              </>
                            )}
                          </>
                        )}
                      </>
                    ) : (
                      <>
                        {tab.value === 'notebooks' ? (
                          <>
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                createNotebook();
                              }}
                              className={View.classes('site-panel site-row', 'view-vocabsystempage')}
                              style={View.style('margin-bottom: 16px;')}
                            >
                              <input
                                placeholder={s.value.notebookTitle}
                                maxLength={48}
                                className={View.classes('inline-inp', 'view-vocabsystempage')}
                                style={View.style('width:200px;')}
                                value={newNbTitle.value ?? ''}
                                onInput={(__event) => {
                                  newNbTitle.value = View.inputValue(__event.currentTarget, newNbTitle.value);
                                }}
                              />
                              <input
                                placeholder={s.value.notebookDesc}
                                maxLength={120}
                                className={View.classes('inline-inp', 'view-vocabsystempage')}
                                style={View.style('flex:1;')}
                                value={newNbDesc.value ?? ''}
                                onInput={(__event) => {
                                  newNbDesc.value = View.inputValue(__event.currentTarget, newNbDesc.value);
                                }}
                              />
                              <button
                                type="submit"
                                disabled={(!admin.value && ext.value.notebooks.length >= 10) || !newNbTitle.value.trim()}
                                className={View.classes('site-btn primary', 'view-vocabsystempage')}
                              >
                                <Plus size={15} />
                                {s.value.addNotebook}
                              </button>
                            </form>
                            <div
                              className={View.classes('site-row', 'view-vocabsystempage')}
                              style={View.style('margin-bottom: 16px;')}
                            >
                              {View.items(ext.value.notebooks).map((nb, __index) => (
                                <View.Fragment key={View.keyFor(nb.id)}>
                                  {
                                    <button
                                      onClick={() => navigate(notebookLink(nb.id))}
                                      className={View.classes(
                                        'site-btn sm',
                                        visibleActiveNb?.id === nb.id && 'primary',
                                        'view-vocabsystempage',
                                      )}
                                    >
                                      {nb.title}
                                      {' ('}
                                      {nb.entries.length}
                                      {') '}
                                    </button>
                                  }
                                </View.Fragment>
                              ))}
                            </div>
                            {visibleActiveNb ? (
                              <div className={View.classes('site-section', 'view-vocabsystempage')}>
                                <div
                                  className={View.classes('site-row', 'view-vocabsystempage')}
                                  style={View.style('justify-content: space-between; margin-bottom: 12px;')}
                                >
                                  <h2 className="view-vocabsystempage" style={View.style('margin:0;')}>
                                    {visibleActiveNb.title}
                                  </h2>
                                  <button
                                    onClick={() => {
                                      if (!confirm(s.value.confirmDelete)) return;
                                      ext.value.notebooks = ext.value.notebooks.filter(
                                        (n) => n.id !== visibleActiveNb.id,
                                      );
                                      navigate('/vocabulary/notebook', true);
                                    }}
                                    className={View.classes('site-btn danger sm', 'view-vocabsystempage')}
                                  >
                                    <Trash2 size={13} />
                                    {s.value.delete}
                                  </button>
                                </div>
                                <form key={visibleActiveNb.id} className="site-row vocab-import" onSubmit={(event) => {
                                  event.preventDefault();
                                  const form = new FormData(event.currentTarget);
                                  const title = String(form.get('title') ?? '').trim();
                                  if (!title) return;
                                  visibleActiveNb.title = title;
                                  visibleActiveNb.description = String(form.get('description') ?? '').trim();
                                  flashStatus(s.value.saved);
                                }}>
                                  <input name="title" aria-label={s.value.notebookTitle} maxLength={48} required
                                    className="inline-inp view-vocabsystempage" defaultValue={visibleActiveNb.title} />
                                  <input name="description" aria-label={s.value.notebookDesc} maxLength={120}
                                    className="inline-inp view-vocabsystempage" defaultValue={visibleActiveNb.description} />
                                  <button className="site-btn sm" type="submit">{sessionText.value.editBook}</button>
                                </form>
                                {importBar(visibleActiveNb.entries)}
                                <form
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    addNotebookEntry();
                                  }}
                                  className={View.classes('site-grid-2 site-panel', 'view-vocabsystempage')}
                                  style={View.style('margin-bottom: 14px;')}
                                >
                                  <input
                                    placeholder={s.value.wordInput}
                                    className={View.classes('inline-inp', 'view-vocabsystempage')}
                                    value={nbWord.value ?? ''}
                                    onInput={(__event) => {
                                      nbWord.value = View.inputValue(__event.currentTarget, nbWord.value);
                                    }}
                                  />
                                  <input
                                    placeholder={sessionText.value.dictionary}
                                    aria-label={s.value.meaningInput}
                                    className={View.classes('inline-inp', 'view-vocabsystempage')}
                                    value={nbMeaning.value ?? ''}
                                    onInput={(__event) => {
                                      nbMeaning.value = View.inputValue(__event.currentTarget, nbMeaning.value);
                                    }}
                                  />
                                  <input
                                    placeholder={s.value.phoneticInput}
                                    className={View.classes('inline-inp', 'view-vocabsystempage')}
                                    value={nbPhonetic.value ?? ''}
                                    onInput={(__event) => {
                                      nbPhonetic.value = View.inputValue(__event.currentTarget, nbPhonetic.value);
                                    }}
                                  />
                                  <input className="inline-inp view-vocabsystempage" placeholder={sessionText.value.grammar}
                                    value={nbGrammar.value} onInput={(event) => nbGrammar.value = event.currentTarget.value} />
                                  <input className="inline-inp view-vocabsystempage" placeholder={sessionText.value.example}
                                    value={nbExample.value} onInput={(event) => nbExample.value = event.currentTarget.value} />
                                  <input
                                    placeholder={s.value.tagsInput}
                                    className={View.classes('inline-inp', 'view-vocabsystempage')}
                                    value={nbTags.value ?? ''}
                                    onInput={(__event) => {
                                      nbTags.value = View.inputValue(__event.currentTarget, nbTags.value);
                                    }}
                                  />
                                  <input
                                    placeholder={s.value.noteInput}
                                    className={View.classes('inline-inp', 'view-vocabsystempage')}
                                    style={View.style('grid-column:1/-1;')}
                                    value={nbNotes.value ?? ''}
                                    onInput={(__event) => {
                                      nbNotes.value = View.inputValue(__event.currentTarget, nbNotes.value);
                                    }}
                                  />
                                  <div className="view-vocabsystempage">
                                    <button
                                      type="submit"
                                      disabled={!nbWord.value.trim()}
                                      className={View.classes('site-btn primary sm', 'view-vocabsystempage')}
                                    >
                                      <Plus size={14} />
                                      {editing.value ? s.value.save : s.value.add}
                                    </button>
                                  {editing.value && <button type="button" className="site-btn sm" onClick={() => editEntry()}>{s.value.cancel}</button>}
                                  </div>
                                </form>
                                <select className="inline-inp view-vocabsystempage" value={nbTag.value} aria-label={s.value.tagsInput}
                                  onChange={(event) => nbTag.value = event.currentTarget.value}>
                                  <option value="">{sessionText.value.allTags}</option>
                                  {[...new Set(visibleActiveNb.entries.flatMap((entry) => entry.tags))].map((tag) =>
                                    <option key={tag} value={tag}>{tag}</option>)}
                                </select>
                                <input
                                  type="search"
                                  placeholder={s.value.search}
                                  className={View.classes('inline-inp', 'view-vocabsystempage')}
                                  style={View.style('margin-bottom: 12px;')}
                                  value={nbSearch.value ?? ''}
                                  onInput={(__event) => {
                                    nbSearch.value = View.inputValue(__event.currentTarget, nbSearch.value);
                                  }}
                                />
                                <div className={View.classes('site-list', 'view-vocabsystempage')}>
                                  {View.items(filteredNbEntries.value).length ? (
                                    View.items(filteredNbEntries.value).map((entry, __index) => (
                                      <View.Fragment key={View.keyFor(entry.id)}>
                                        {
                                          <div className={View.classes('site-list-row', 'view-vocabsystempage')}>
                                            <div className="view-vocabsystempage">
                                              {checkbox(entry)}
                                              <strong className="view-vocabsystempage">{entry.word}</strong>{' '}
                                              <small className={View.classes('site-note', 'view-vocabsystempage')}>
                                                {entry.phonetic} {entry.grammar}
                                              </small>
                                              {' · '}
                                              {entry.customMeaning}{' '}
                                              {entry.example && <p className="site-note">{entry.example}</p>}
                                              {entry.notes ? (
                                                <div className={View.classes('site-note', 'view-vocabsystempage')}>
                                                  {entry.notes}
                                                </div>
                                              ) : null}
                                              <div
                                                className={View.classes('site-row', 'view-vocabsystempage')}
                                                style={View.style('margin-top:4px;gap:4px;')}
                                              >
                                                {View.items(entry.tags).map((tag, __index) => (
                                                  <View.Fragment key={View.keyFor(__index)}>
                                                    {
                                                      <span
                                                        className={View.classes(
                                                          'site-pill blue',
                                                          'view-vocabsystempage',
                                                        )}
                                                      >
                                                        {tag}
                                                      </span>
                                                    }
                                                  </View.Fragment>
                                                ))}
                                              </div>
                                            </div>
                                            <div className={View.classes('site-row', 'view-vocabsystempage')}>
                                              <button className="site-btn sm" onClick={() => editEntry(entry)}>{s.value.edit}</button>
                                              <select
                                                aria-label={s.value.mastery}
                                                value={entry.masteryLevel}
                                                onChange={(e) => {
                                                  entry.masteryLevel = Number((e.target as HTMLSelectElement).value) as
                                                    0 | 1 | 2 | 3 | 4 | 5;
                                                }}
                                                className={View.classes('inline-inp', 'view-vocabsystempage')}
                                                style={View.style('width:90px;padding:4px 6px;')}
                                              >
                                                {View.items([0, 1, 2, 3, 4, 5]).map((lv, __index) => (
                                                  <View.Fragment key={View.keyFor(__index)}>
                                                    {
                                                      <option value={lv} className="view-vocabsystempage">
                                                        {'Lv.'}
                                                        {lv}
                                                      </option>
                                                    }
                                                  </View.Fragment>
                                                ))}
                                              </select>
                                              <button
                                                aria-label={s.value.delete}
                                                onClick={() =>
                                                  (visibleActiveNb.entries = visibleActiveNb.entries.filter(
                                                    (x) => x.id !== entry.id,
                                                  ))
                                                }
                                                className={View.classes('site-btn sm', 'view-vocabsystempage')}
                                              >
                                                <Trash2 size={13} />
                                              </button>
                                            </div>
                                          </div>
                                        }
                                      </View.Fragment>
                                    ))
                                  ) : (
                                    <div className={View.classes('site-empty', 'view-vocabsystempage')}>
                                      {s.value.noData}
                                    </div>
                                  )}
                                </div>
                              </div>
                            ) : null}
                          </>
                        ) : (
                          <>
                            {tab.value === 'training' ? (
                              <TrainingSetup ext={ext.value} pool={trainingPool.value} />
                            ) : (

                                  <>
                                    <form
                                      onSubmit={(e) => {
                                        e.preventDefault();
                                        createDeck();
                                      }}
                                      className={View.classes('site-panel site-row', 'view-vocabsystempage')}
                                      style={View.style('margin-bottom: 16px;')}
                                    >
                                      <input
                                        placeholder={s.value.deckTitle}
                                        className={View.classes('inline-inp', 'view-vocabsystempage')}
                                        style={View.style('width:200px;')}
                                        value={newDeckTitle.value ?? ''}
                                        onInput={(__event) => {
                                          newDeckTitle.value = View.inputValue(
                                            __event.currentTarget,
                                            newDeckTitle.value,
                                          );
                                        }}
                                      />
                                      <input
                                        placeholder={s.value.notebookDesc}
                                        className={View.classes('inline-inp', 'view-vocabsystempage')}
                                        style={View.style('flex:1;')}
                                        value={newDeckDesc.value ?? ''}
                                        onInput={(__event) => {
                                          newDeckDesc.value = View.inputValue(__event.currentTarget, newDeckDesc.value);
                                        }}
                                      />
                                      {batchInput(true)}
                                      <button
                                        type="submit"
                                        disabled={!newDeckTitle.value.trim() || !newCards.value.valid}
                                        className={View.classes('site-btn primary', 'view-vocabsystempage')}
                                      >
                                        <Plus size={15} />
                                        {s.value.customDeckAdd}
                                      </button>
                                    </form>
                                    <div
                                      className={View.classes('site-grid-3', 'view-vocabsystempage')}
                                      style={View.style('margin-bottom: 16px;')}
                                    >
                                      {View.items(favoriteFirst(ext.value.customDecks)).map((deck, __index) => (
                                        <View.Fragment key={View.keyFor(deck.id)}>
                                          {
                                            <article
                                              className={View.classes('site-panel', 'view-vocabsystempage')}
                                              style={View.style('display:grid;gap:8px;')}
                                            >
                                              <div
                                                className={View.classes('site-row', 'view-vocabsystempage')}
                                                style={View.style('justify-content:space-between;')}
                                              >
                                                <button
                                                  onClick={() => { if (activeDeck.value?.id !== deck.id) append.value = ''; selectedDeckId.value = deck.id; }}
                                                  className="view-vocabsystempage"
                                                  style={View.style('font-weight:650;text-align:left;')}
                                                >
                                                  {deck.title}
                                                </button>
                                                <button
                                                  aria-label={deck.favorite ? s.value.unfavorite : s.value.favorite}
                                                  onClick={() => toggleFavorite(deck)}
                                                  className={View.classes('site-btn sm', 'view-vocabsystempage')}
                                                >
                                                  <Star
                                                    size={13}
                                                    fill={deck.favorite ? '#d97706' : 'none'}
                                                    color={deck.favorite ? '#d97706' : 'currentColor'}
                                                  />
                                                </button>
                                              </div>
                                              <p className={View.classes('site-note', 'view-vocabsystempage')}>
                                                {deck.cards.length}
                                                {' · '}
                                                {s.value.dueToday}
                                                {': '}
                                                {deckQuota(deck).due}
                                                {' · '}{s.value.studiedToday} {deckQuota(deck).studied}/{deck.dailyCount}
                                                {!deckQuota(deck).left && <span> · {sessionText.value.tomorrow}</span>}
                                              </p>
                                              <label className="site-row">
                                                {sessionText.value.cardLimit}
                                                <input type="number" min={1} max={200} step={1}
                                                  className="inline-inp view-vocabsystempage"
                                                  style={{ width: '5rem' }}
                                                  defaultValue={deck.dailyCount}
                                                  onBlur={(event) => event.currentTarget.value = String(deck.dailyCount)}
                                                  onChange={(event) => {
                                                    const count = event.currentTarget.valueAsNumber;
                                                    if (Number.isInteger(count) && count >= 1 && count <= 200) {
                                                      deck.dailyCount = count;
                                                    }
                                                  }}
                                                />
                                              </label>
                                              <div className={View.classes('site-row', 'view-vocabsystempage')}>
                                                {deckResumeLink(deck)}
                                                <button className="site-btn primary sm" disabled={!deck.cards.length}
                                                  onClick={() => { if (!startDeck(deck, false)) flashStatus(sessionText.value.tomorrow); }}>
                                                  {s.value.studyDeck}
                                                </button>
                                                <button className="site-btn sm" disabled={!deck.cards.length} onClick={() => {
                                                  if (!startDeck(deck, true)) flashStatus(deckQuota(deck).left ? sessionText.value.noDue : sessionText.value.tomorrow);
                                                }}>{sessionText.value.due}</button>
                                                <button className="site-btn sm" disabled={!deck.cards.length}
                                                  onClick={() => startDeck(deck, false, true)}>{sessionText.value.freePractice}</button>
                                                <button
                                                  onClick={() => {
                                                    if (!confirm(s.value.confirmDelete)) return;
                                                    ext.value.customDecks = ext.value.customDecks.filter(
                                                      (d) => d.id !== deck.id,
                                                    );
                                                  }}
                                                  className={View.classes('site-btn danger sm', 'view-vocabsystempage')}
                                                >
                                                  <Trash2 size={13} />
                                                </button>
                                              </div>
                                            </article>
                                          }
                                        </View.Fragment>
                                      ))}
                                    </div>
                                    {visibleActiveDeck ? (
                                      <>
                                        <div className="site-panel site-row vocab-import">
                                          <strong>{visibleActiveDeck.title}</strong>
                                          {batchInput(false)}
                                          <button className="site-btn sm" disabled={!extraCards.value.valid || !extraCards.value.pairs.length}
                                            onClick={() => {
                                              const cards = makeCards(extraCards.value);
                                              visibleActiveDeck.cards.push(...cards);
                                              report(cards.length, extraCards.value.skipped);
                                              append.value = '';
                                            }}>{sessionText.value.append}</button>
                                        </div>
                                        <form
                                          onSubmit={(e) => {
                                            e.preventDefault();
                                            appendCustomCard();
                                          }}
                                          className={View.classes('site-panel site-grid-3', 'view-vocabsystempage')}
                                          style={View.style('margin-bottom: 14px;')}
                                        >
                                          <input
                                            placeholder={s.value.cardFront}
                                            className={View.classes('inline-inp', 'view-vocabsystempage')}
                                            value={cardFront.value ?? ''}
                                            onInput={(__event) => {
                                              cardFront.value = View.inputValue(__event.currentTarget, cardFront.value);
                                            }}
                                          />
                                          <input
                                            placeholder={s.value.cardBack}
                                            className={View.classes('inline-inp', 'view-vocabsystempage')}
                                            value={cardBack.value ?? ''}
                                            onInput={(__event) => {
                                              cardBack.value = View.inputValue(__event.currentTarget, cardBack.value);
                                            }}
                                          />
                                          <input
                                            placeholder={s.value.cardHint}
                                            className={View.classes('inline-inp', 'view-vocabsystempage')}
                                            value={cardHint.value ?? ''}
                                            onInput={(__event) => {
                                              cardHint.value = View.inputValue(__event.currentTarget, cardHint.value);
                                            }}
                                          />
                                          <div className="view-vocabsystempage">
                                            <button
                                              type="submit"
                                              disabled={!cardFront.value.trim() || !cardBack.value.trim()}
                                              className={View.classes('site-btn primary sm', 'view-vocabsystempage')}
                                            >
                                              <Plus size={14} />
                                              {s.value.addCard}
                                            </button>
                                          </div>
                                        </form>
                                        <div className={View.classes('site-list', 'view-vocabsystempage')}>
                                          {View.items(visibleActiveDeck.cards).map((card, __index) => (
                                            <View.Fragment key={View.keyFor(card.id)}>
                                              {
                                                <div className={View.classes('site-list-row', 'view-vocabsystempage')}>
                                                  <div className="view-vocabsystempage">
                                                    <strong className="view-vocabsystempage">{card.front}</strong>
                                                    {' · '}
                                                    <span className={View.classes('site-note', 'view-vocabsystempage')}>
                                                      {card.back}
                                                    </span>
                                                  </div>
                                                  <button
                                                    onClick={() =>
                                                      (visibleActiveDeck.cards = visibleActiveDeck.cards.filter(
                                                        (c) => c.id !== card.id,
                                                      ))
                                                    }
                                                    className={View.classes('site-btn sm', 'view-vocabsystempage')}
                                                  >
                                                    <Trash2 size={13} />
                                                  </button>
                                                </div>
                                              }
                                            </View.Fragment>
                                          ))}
                                        </div>
                                      </>
                                    ) : null}
                                  </>

                            )}
                          </>
                        )}
                      </>
                    )}
                  </>
                )}
              </section>
            )}
          </>
        )}
      </>
    );
  };
});
export default VocabSystemPage;
