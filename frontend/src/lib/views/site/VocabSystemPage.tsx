import * as View from '../../react/view';
import './VocabSystemPage.css';
import { BookMarked, Layers, Plus, RotateCcw, Star, Trash2, Volume2, WandSparkles } from 'lucide-react';
import { apiClient } from '../../api';
import { localeStore } from '../../i18n';
import { siteText as s } from '../../i18n/site';
import {
  canUndoFor,
  createNewFsrsState,
  isDueToday,
  previewIntervals,
  scheduleLocalFsrs,
  type Rating,
} from '../../site/fsrs';
import { onMount } from '../../react/view';
import { navigate, routeStore } from '../../router';
import { planText as planLabels } from '../../i18n/planPractice';
import { planPath, practiceWords, sessionWords, studiedIds } from '../../site/planPractice';
import PlanPracticePage from './pages/PlanPracticePage';
import { loadBook } from '../../site/catalog';
import type { VocabBook, VocabBookWord } from '../../site/types';
import { VOCAB_BOOKS } from '../../site/seed';
import { todayIsoDate } from '../../site/storage';
import { runVocabParseWorkflow } from '../../site/workflows';
import { buildClozeSentence } from '../../site/contracts';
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
  const authenticated = View.prop(__input, 'authenticated', () => false);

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

  // Standalone training mode state (choice / dictation / cloze)
  const trainingMode = View.state<'choice' | 'dictation' | 'cloze'>('choice');
  const trainingIdx = View.state(0);
  const trainingInput = View.state('');
  const trainingResult = View.state<'idle' | 'ok' | 'bad'>('idle');
  const trainingScore = View.state({ right: 0, total: 0 });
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
  const currentTrain = View.computed(
    () => trainingPool.value[trainingIdx.value % Math.max(1, trainingPool.value.length)] ?? null,
  );
  const trainingChoices = View.computed(() => {
    if (!currentTrain.value) return [];
    const distractors = trainingPool.value
      .filter((x) => x.word !== currentTrain.value?.word)
      .slice(0, 3)
      .map((x) => x.meaning);
    return [...new Set([currentTrain.value.meaning, ...distractors])].sort((a, b) => a.localeCompare(b));
  });
  const trainingCloze = View.computed(() =>
    currentTrain.value
      ? buildClozeSentence(currentTrain.value.word, currentTrain.value.example)
      : { masked: '', hasBlank: false },
  );

  function answerTrainingChoice(meaning: string) {
    if (!currentTrain.value || trainingResult.value !== 'idle') return;
    const ok = meaning === currentTrain.value.meaning;
    trainingResult.value = ok ? 'ok' : 'bad';
    trainingScore.value = { right: trainingScore.value.right + (ok ? 1 : 0), total: trainingScore.value.total + 1 };
  }

  function submitTrainingText() {
    if (!currentTrain.value || !trainingInput.value.trim() || trainingResult.value !== 'idle') return;
    const ok = trainingInput.value.trim().toLowerCase() === currentTrain.value.word.trim().toLowerCase();
    trainingResult.value = ok ? 'ok' : 'bad';
    trainingScore.value = { right: trainingScore.value.right + (ok ? 1 : 0), total: trainingScore.value.total + 1 };
  }

  function nextTrainingWord() {
    trainingIdx.value += 1;
    trainingInput.value = '';
    trainingResult.value = 'idle';
  }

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
  const selectedNbId = View.state('');
  const nbWord = View.state('');
  const nbPhonetic = View.state('');
  const nbMeaning = View.state('');
  const nbTags = View.state('');
  const nbNotes = View.state('');
  const nbSearch = View.state('');

  // Custom Deck state
  const newDeckTitle = View.state('');
  const newDeckDesc = View.state('');
  const selectedDeckId = View.state('');
  const studyingDeckId = View.state('');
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
      activePlan.value?.words.filter((entry) => {
        if (favoritesOnly.value && !activePlan.value?.favoriteWordIds?.includes(entry.id)) return false;
        const needle = planSearch.value.trim().toLowerCase();
        return !needle || entry.word.toLowerCase().includes(needle) || entry.meaning.toLowerCase().includes(needle);
      }) ?? [],
  );
  const pageCount = View.computed(() => Math.max(1, Math.ceil(filteredWords.value.length / pageSize)));
  const currentPage = View.computed(() => Math.min(planPage.value, pageCount.value - 1));

  View.watch(() => {
    void planId.value;
    reviewIndex.value = 0;
    choice.value = '';
    revealed.value = false;
    spellingInput.value = '';
    spellingResult.value = 'idle';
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
  const activeNb = View.computed(
    () => ext.value.notebooks.find((n) => n.id === selectedNbId.value) ?? ext.value.notebooks[0] ?? null,
  );
  const activeDeck = View.computed(
    () =>
      ext.value.customDecks.find((d) => d.id === (studyingDeckId.value || selectedDeckId.value)) ??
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
  const deckDueCards = View.computed(() =>
    activeDeck.value ? activeDeck.value.cards.filter((c) => isDueToday(c.fsrs)) : [],
  );
  const currentDeckCard = View.computed(() => deckDueCards.value[0] ?? null);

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
  function importBookToPlan(bookId: string) {
    const book = books.value.find((b) => b.id === bookId);
    if (!book) return;
    let target = activePlan.value;
    if (!target) {
      if (ext.value.plans.length >= 3) {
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
    let added = 0;
    const known = new Set(target.words.map((item) => item.word.toLowerCase()));
    for (const w of book.words) {
      if (!known.has(w.word.toLowerCase())) {
        known.add(w.word.toLowerCase());
        const id = crypto.randomUUID();
        target.words.push({
          id,
          word: w.word,
          meaning: isZh.value ? w.meaningZh : w.meaningEn,
          phonetic: w.phonetic,
          example: w.example,
          fsrs: createNewFsrsState(id),
        });
        added += 1;
      }
    }
    flashStatus(`${s.value.addedToPlan} (+${added})`);
  }

  function addBookWordToNotebook(word: string, phonetic: string, meaning: string) {
    const nb = activeNb.value;
    if (!nb) {
      errorMsg.value = s.value.noData;
      return;
    }
    if (!nb.entries.some((e) => e.word.toLowerCase() === word.toLowerCase())) {
      nb.entries.unshift({
        id: crypto.randomUUID(),
        word,
        phonetic,
        customMeaning: meaning,
        notes: '',
        tags: ['book'],
        masteryLevel: 0,
        addedAt: Date.now(),
        lastReviewed: null,
      });
    }
    if (!study.value.words.some((w) => w.term.toLowerCase() === word.toLowerCase())) {
      study.value.words.unshift({ term: word, meaning });
    }
    flashStatus(s.value.addedToNotebook);
  }

  // ---------- Plans (max 3) ----------
  function createPlan() {
    const name = newPlanName.value.trim();
    if (!name) return;
    if (ext.value.plans.length >= 3) {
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

  function ratePlanWord(rating: Rating) {
    const word = currentPlanWord.value;
    if (!activePlan.value || !word) return;
    if (reviewOnly.value) {
      reviewIndex.value++;
    } else {
      ext.value.lastUndo = {
        scope: 'plan',
        ownerId: activePlan.value.id,
        itemId: word.id,
        previous: { ...word.fsrs },
      };
      const learned = studiedIds(activePlan.value, today.value);
      activePlan.value.lockedDay = today.value;
      word.fsrs = scheduleLocalFsrs(word.fsrs, rating);
      if (rating >= 3) learned.add(word.id);
      activePlan.value.studiedTodayIds = [...learned];
    }
    choice.value = '';
    revealed.value = false;
    spellingInput.value = '';
    spellingResult.value = 'idle';
  }

  function undoRating() {
    const snap = ext.value.lastUndo;
    if (!snap) return;
    if (snap.scope === 'plan') {
      const plan = ext.value.plans.find((p) => p.id === snap.ownerId);
      const word = plan?.words.find((w) => w.id === snap.itemId);
      if (word && plan) {
        word.fsrs = { ...snap.previous };
        plan.studiedTodayIds = plan.studiedTodayIds.filter((id) => id !== word.id);
      }
    } else {
      const deck = ext.value.customDecks.find((d) => d.id === snap.ownerId);
      const card = deck?.cards.find((c) => c.id === snap.itemId);
      if (card) card.fsrs = { ...snap.previous };
    }
    ext.value.lastUndo = null;
    revealed.value = false;
  }

  function checkSpelling() {
    if (!currentPlanWord.value) return;
    const ok = spellingInput.value.trim().toLowerCase() === currentPlanWord.value.word.trim().toLowerCase();
    spellingResult.value = ok ? 'ok' : 'bad';
    revealed.value = true;
  }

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
    if (ext.value.notebooks.length >= 10) {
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
    selectedNbId.value = nb.id;
    newNbTitle.value = '';
    newNbDesc.value = '';
    flashStatus(s.value.saved);
  }

  function addNotebookEntry() {
    if (!activeNb.value || !nbWord.value.trim() || !nbMeaning.value.trim()) return;
    activeNb.value.entries.unshift({
      id: crypto.randomUUID(),
      word: nbWord.value.trim(),
      phonetic: nbPhonetic.value.trim(),
      customMeaning: nbMeaning.value.trim(),
      notes: nbNotes.value.trim(),
      tags: nbTags.value
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
      masteryLevel: 0,
      addedAt: Date.now(),
      lastReviewed: null,
    });
    if (!study.value.words.some((w) => w.term.toLowerCase() === nbWord.value.trim().toLowerCase())) {
      study.value.words.unshift({ term: nbWord.value.trim(), meaning: nbMeaning.value.trim() });
    }
    nbWord.value = nbPhonetic.value = nbMeaning.value = nbTags.value = nbNotes.value = '';
    flashStatus(s.value.saved);
  }

  const filteredNbEntries = View.computed(() => {
    if (!activeNb.value) return [];
    const q = nbSearch.value.trim().toLowerCase();
    if (!q) return activeNb.value.entries;
    return activeNb.value.entries.filter((e) =>
      [e.word, e.customMeaning, e.notes, ...e.tags].join(' ').toLowerCase().includes(q),
    );
  });

  // ---------- Custom Decks ----------
  function createDeck() {
    const title = newDeckTitle.value.trim();
    if (!title) return;
    const deck: CustomDeck = {
      id: crypto.randomUUID(),
      title,
      description: newDeckDesc.value.trim(),
      dailyCount: 20,
      favorite: false,
      createdAt: Date.now(),
      cards: [],
    };
    ext.value.customDecks.unshift(deck);
    selectedDeckId.value = deck.id;
    newDeckTitle.value = '';
    newDeckDesc.value = '';
    flashStatus(s.value.saved);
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

  function rateCustomCard(rating: Rating) {
    if (!activeDeck.value || !currentDeckCard.value) return;
    ext.value.lastUndo = {
      scope: 'deck',
      ownerId: activeDeck.value.id,
      itemId: currentDeckCard.value.id,
      previous: { ...currentDeckCard.value.fsrs },
    };
    currentDeckCard.value.fsrs = scheduleLocalFsrs(currentDeckCard.value.fsrs, rating);
    revealed.value = false;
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
    { id: 'gaze', label: () => s.value.modeGaze },
  ];
  return () => {
    const visibleCurrentTrain = currentTrain.value;
    const visibleCurrentPlanWord = currentPlanWord.value;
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
                        {authenticated.value ? (
                          <a href="/review" className={View.classes('site-btn', 'view-vocabsystempage')}>
                            <Layers size={15} />
                            {s.value.openEngram}
                          </a>
                        ) : null}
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
                        {'/3)'}
                      </button>
                      <button
                        aria-pressed={tab.value === 'notebooks'}
                        onClick={() => navigate('/vocabulary/notebook')}
                        className={View.classes('site-tab', 'view-vocabsystempage')}
                      >
                        {s.value.words}
                        {' ('}
                        {ext.value.notebooks.length}
                        {'/10)'}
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
                          studyingDeckId.value = '';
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
                          trainingResult.value = 'idle';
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
                    {ext.value.plans.length ? (
                      <label
                        className={View.classes('site-row', 'view-vocabsystempage')}
                        style={View.style('margin-bottom:14px;')}
                      >
                        <span className="view-vocabsystempage">{s.value.addToPlan}</span>
                        <select
                          value={visibleActivePlan?.id}
                          onChange={(event) => (selectedPlanId.value = event.currentTarget.value)}
                          className={View.classes('inline-inp', 'view-vocabsystempage')}
                        >
                          {View.items(ext.value.plans).map((plan, __index) => (
                            <View.Fragment key={View.keyFor(__index)}>
                              {
                                <option value={plan.id} className="view-vocabsystempage">
                                  {plan.name}
                                </option>
                              }
                            </View.Fragment>
                          ))}
                        </select>
                      </label>
                    ) : null}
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
                                  <button
                                    onClick={() => importBookToPlan(book.id)}
                                    className={View.classes('site-btn primary sm', 'view-vocabsystempage')}
                                  >
                                    <Plus size={14} />
                                    {s.value.importBook}
                                  </button>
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
                                              <button
                                                aria-label={s.value.pronounce}
                                                onClick={() => speak(w.word)}
                                                className={View.classes('site-btn sm', 'view-vocabsystempage')}
                                              >
                                                <Volume2 size={13} />
                                              </button>
                                              <button
                                                aria-label={s.value.addToNotebook}
                                                onClick={() =>
                                                  addBookWordToNotebook(
                                                    w.word,
                                                    w.phonetic,
                                                    isZh.value ? w.meaningZh : w.meaningEn,
                                                  )
                                                }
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
                                {!reviewOnly.value && canUndoFor(ext.value.lastUndo, 'plan', visibleActivePlan.id) ? (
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
                                        revealed.value = false;
                                        spellingResult.value = 'idle';
                                        choice.value = '';
                                        spellingInput.value = '';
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
                            {studyMode.value === 'gaze' ? (
                              <div className={View.classes('site-alert', 'view-vocabsystempage')}>
                                {s.value.gazeNotice}
                              </div>
                            ) : null}
                            {visibleCurrentPlanWord ? (
                              (() => {
                                const intervals = previewIntervals(visibleCurrentPlanWord.fsrs);
                                return (
                                  <div className={View.classes('study-card', 'view-vocabsystempage')}>
                                    <small className={View.classes('site-note', 'view-vocabsystempage')}>
                                      {visibleActivePlan.name}
                                      {' · '}
                                      {studyMode.value}
                                    </small>
                                    {studyMode.value === 'spelling' || studyMode.value === 'copy' ? (
                                      <>
                                        <p
                                          className="view-vocabsystempage"
                                          style={View.style('font-size:18px;font-weight:600;')}
                                        >
                                          {visibleCurrentPlanWord.meaning}
                                        </p>
                                        {studyMode.value === 'copy' ? (
                                          <div className={View.classes('site-pill', 'view-vocabsystempage')}>
                                            {visibleCurrentPlanWord.word}
                                          </div>
                                        ) : null}
                                        <div
                                          className={View.classes('site-row', 'view-vocabsystempage')}
                                          style={View.style('width:min(360px,100%);')}
                                        >
                                          <input
                                            placeholder={s.value.wordInput}
                                            onKeyDown={(e) => {
                                              if (e.key === 'Enter') checkSpelling();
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
                                              onClick={() => ratePlanWord(3)}
                                              className={View.classes('site-btn primary sm', 'view-vocabsystempage')}
                                            >
                                              {s.value.nextPage}
                                            </button>
                                          ) : (
                                            <>
                                              <button
                                                onClick={() => ratePlanWord(1)}
                                                className={View.classes('site-btn danger sm', 'view-vocabsystempage')}
                                              >
                                                {s.value.rateAgain}
                                                {' ('}
                                                {intervals[1]}
                                                {')'}
                                              </button>
                                              <button
                                                onClick={() => ratePlanWord(2)}
                                                className={View.classes('site-btn sm', 'view-vocabsystempage')}
                                              >
                                                {s.value.rateHard}
                                                {' ('}
                                                {intervals[2]}
                                                {')'}
                                              </button>
                                              <button
                                                onClick={() => ratePlanWord(3)}
                                                className={View.classes('site-btn primary sm', 'view-vocabsystempage')}
                                              >
                                                {s.value.rateGood}
                                                {' ('}
                                                {intervals[3]}
                                                {')'}
                                              </button>
                                              <button
                                                onClick={() => ratePlanWord(4)}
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
                                    ) : (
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
                                    disabled={ext.value.plans.length >= 3 || !newPlanName.value.trim()}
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
                                  {View.items(ext.value.plans).map((plan, __index) => (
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
                                                  plan.favorite = !plan.favorite;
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
                                          {visibleActivePlan.articleCopyDone ? ' ✓' : ''}
                                        </a>
                                        <a
                                          href={planPath(visibleActivePlan.id, 'story')}
                                          className={View.classes('site-btn sm', 'view-vocabsystempage')}
                                        >
                                          {s.value.storyMode}
                                          {visibleActivePlan.storyModeDone ? ' ✓' : ''}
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
                                disabled={ext.value.notebooks.length >= 10 || !newNbTitle.value.trim()}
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
                                      onClick={() => (selectedNbId.value = nb.id)}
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
                                    }}
                                    className={View.classes('site-btn danger sm', 'view-vocabsystempage')}
                                  >
                                    <Trash2 size={13} />
                                    {s.value.delete}
                                  </button>
                                </div>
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
                                    placeholder={s.value.meaningInput}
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
                                      disabled={!nbWord.value.trim() || !nbMeaning.value.trim()}
                                      className={View.classes('site-btn primary sm', 'view-vocabsystempage')}
                                    >
                                      <Plus size={14} />
                                      {s.value.add}
                                    </button>
                                  </div>
                                </form>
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
                                              <strong className="view-vocabsystempage">{entry.word}</strong>{' '}
                                              <small className={View.classes('site-note', 'view-vocabsystempage')}>
                                                {entry.phonetic}
                                              </small>
                                              {' · '}
                                              {entry.customMeaning}{' '}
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
                              <>
                                <div
                                  className={View.classes('site-row', 'view-vocabsystempage')}
                                  style={View.style('justify-content:space-between;margin-bottom:14px;')}
                                >
                                  <div className={View.classes('site-row', 'view-vocabsystempage')}>
                                    <button
                                      onClick={() => {
                                        trainingMode.value = 'choice';
                                        trainingResult.value = 'idle';
                                        trainingInput.value = '';
                                      }}
                                      className={View.classes(
                                        'site-btn sm',
                                        trainingMode.value === 'choice' && 'primary',
                                        'view-vocabsystempage',
                                      )}
                                    >
                                      {isZh.value ? '选择题' : 'Choice'}
                                    </button>
                                    <button
                                      onClick={() => {
                                        trainingMode.value = 'dictation';
                                        trainingResult.value = 'idle';
                                        trainingInput.value = '';
                                      }}
                                      className={View.classes(
                                        'site-btn sm',
                                        trainingMode.value === 'dictation' && 'primary',
                                        'view-vocabsystempage',
                                      )}
                                    >
                                      {isZh.value ? '听写' : 'Dictation'}
                                    </button>
                                    <button
                                      onClick={() => {
                                        trainingMode.value = 'cloze';
                                        trainingResult.value = 'idle';
                                        trainingInput.value = '';
                                      }}
                                      className={View.classes(
                                        'site-btn sm',
                                        trainingMode.value === 'cloze' && 'primary',
                                        'view-vocabsystempage',
                                      )}
                                    >
                                      {isZh.value ? '例句补全' : 'Cloze'}
                                    </button>
                                  </div>
                                  <span className={View.classes('site-pill blue', 'view-vocabsystempage')}>
                                    {trainingScore.value.right}
                                    {' / '}
                                    {trainingScore.value.total}
                                  </span>
                                </div>
                                {visibleCurrentTrain ? (
                                  <div className={View.classes('study-card', 'view-vocabsystempage')}>
                                    <small className={View.classes('site-note', 'view-vocabsystempage')}>
                                      {trainingMode.value.toUpperCase()}
                                      {' · #'}
                                      {(trainingIdx.value % trainingPool.value.length) + 1}
                                      {' / '}
                                      {trainingPool.value.length}
                                    </small>
                                    {trainingMode.value === 'choice' ? (
                                      <>
                                        <strong className="view-vocabsystempage" style={View.style('font-size:26px;')}>
                                          {visibleCurrentTrain.word}
                                        </strong>
                                        <button
                                          onClick={() => speak(visibleCurrentTrain.word)}
                                          className={View.classes('site-btn sm', 'view-vocabsystempage')}
                                        >
                                          <Volume2 size={14} />
                                          {s.value.pronounce}
                                        </button>
                                        <div
                                          className={View.classes('site-row', 'view-vocabsystempage')}
                                          style={View.style('justify-content:center;')}
                                        >
                                          {View.items(trainingChoices.value).map((opt, __index) => (
                                            <View.Fragment key={View.keyFor(__index)}>
                                              {
                                                <button
                                                  onClick={() => answerTrainingChoice(opt)}
                                                  className={View.classes(
                                                    'site-btn sm',
                                                    trainingResult.value !== 'idle' &&
                                                      opt === visibleCurrentTrain.meaning &&
                                                      'primary',
                                                    'view-vocabsystempage',
                                                  )}
                                                >
                                                  {opt}
                                                </button>
                                              }
                                            </View.Fragment>
                                          ))}
                                        </div>
                                      </>
                                    ) : (
                                      <>
                                        {trainingMode.value === 'dictation' ? (
                                          <>
                                            <button
                                              onClick={() => speak(visibleCurrentTrain.word)}
                                              className={View.classes('site-btn primary', 'view-vocabsystempage')}
                                            >
                                              <Volume2 size={15} />
                                              {s.value.pronounce}
                                            </button>
                                            <p className={View.classes('site-note', 'view-vocabsystempage')}>
                                              {visibleCurrentTrain.meaning}
                                            </p>
                                            <div
                                              className={View.classes('site-row', 'view-vocabsystempage')}
                                              style={View.style('width:min(340px,100%);')}
                                            >
                                              <input
                                                placeholder={s.value.wordInput}
                                                onKeyDown={(e) => {
                                                  if (e.key === 'Enter') submitTrainingText();
                                                }}
                                                className={View.classes('inline-inp', 'view-vocabsystempage')}
                                                style={View.style('flex:1;')}
                                                value={trainingInput.value ?? ''}
                                                onInput={(__event) => {
                                                  trainingInput.value = View.inputValue(
                                                    __event.currentTarget,
                                                    trainingInput.value,
                                                  );
                                                }}
                                              />
                                              <button
                                                onClick={submitTrainingText}
                                                className={View.classes('site-btn primary sm', 'view-vocabsystempage')}
                                              >
                                                {s.value.submit}
                                              </button>
                                            </div>
                                          </>
                                        ) : (
                                          <>
                                            <p
                                              className="view-vocabsystempage"
                                              style={View.style('font-size:17px;max-width:520px;line-height:1.7;')}
                                            >
                                              {trainingCloze.value.masked}
                                            </p>
                                            <p className={View.classes('site-note', 'view-vocabsystempage')}>
                                              {visibleCurrentTrain.meaning}
                                            </p>
                                            <div
                                              className={View.classes('site-row', 'view-vocabsystempage')}
                                              style={View.style('width:min(340px,100%);')}
                                            >
                                              <input
                                                placeholder={s.value.wordInput}
                                                onKeyDown={(e) => {
                                                  if (e.key === 'Enter') submitTrainingText();
                                                }}
                                                className={View.classes('inline-inp', 'view-vocabsystempage')}
                                                style={View.style('flex:1;')}
                                                value={trainingInput.value ?? ''}
                                                onInput={(__event) => {
                                                  trainingInput.value = View.inputValue(
                                                    __event.currentTarget,
                                                    trainingInput.value,
                                                  );
                                                }}
                                              />
                                              <button
                                                onClick={submitTrainingText}
                                                className={View.classes('site-btn primary sm', 'view-vocabsystempage')}
                                              >
                                                {s.value.submit}
                                              </button>
                                            </div>
                                          </>
                                        )}
                                      </>
                                    )}
                                    {trainingResult.value !== 'idle' ? (
                                      <>
                                        <div className={View.classes('revealed', 'view-vocabsystempage')}>
                                          <span
                                            className={View.classes(
                                              'site-pill',
                                              trainingResult.value === 'ok' && 'green',
                                              trainingResult.value === 'bad' && 'red',
                                              'view-vocabsystempage',
                                            )}
                                          >
                                            {trainingResult.value === 'ok'
                                              ? 'Correct'
                                              : `${visibleCurrentTrain.word} · ${visibleCurrentTrain.meaning}`}
                                          </span>
                                        </div>
                                        <button
                                          onClick={nextTrainingWord}
                                          className={View.classes('site-btn primary sm', 'view-vocabsystempage')}
                                        >
                                          {isZh.value ? '下一题' : 'Next'}
                                        </button>
                                      </>
                                    ) : null}
                                  </div>
                                ) : (
                                  <div className={View.classes('site-empty', 'view-vocabsystempage')}>
                                    {s.value.noData}
                                  </div>
                                )}
                              </>
                            ) : (
                              <>
                                {studyingDeckId.value && visibleActiveDeck ? (
                                  <>
                                    <div
                                      className={View.classes('site-row', 'view-vocabsystempage')}
                                      style={View.style('justify-content: space-between; margin-bottom: 12px;')}
                                    >
                                      <button
                                        onClick={() => {
                                          studyingDeckId.value = '';
                                          revealed.value = false;
                                        }}
                                        className={View.classes('site-btn sm', 'view-vocabsystempage')}
                                      >
                                        {s.value.back}
                                      </button>
                                      <div className={View.classes('site-row', 'view-vocabsystempage')}>
                                        {canUndoFor(ext.value.lastUndo, 'deck', visibleActiveDeck.id) ? (
                                          <button
                                            onClick={undoRating}
                                            className={View.classes('site-btn sm', 'view-vocabsystempage')}
                                          >
                                            <RotateCcw size={13} />
                                            {s.value.undoRating}
                                          </button>
                                        ) : null}
                                        <a
                                          href="/vocabulary/custom-cards/result"
                                          className={View.classes('site-btn sm', 'view-vocabsystempage')}
                                        >
                                          {isZh.value ? '结算报告' : 'Summary'}
                                        </a>
                                        <span className={View.classes('site-pill blue', 'view-vocabsystempage')}>
                                          {s.value.dueToday}
                                          {': '}
                                          {deckDueCards.value.length}
                                        </span>
                                      </div>
                                    </div>
                                    {currentDeckCard.value ? (
                                      (() => {
                                        const iv = previewIntervals(currentDeckCard.value.fsrs);
                                        return (
                                          <div className={View.classes('study-card', 'view-vocabsystempage')}>
                                            <small className={View.classes('site-note', 'view-vocabsystempage')}>
                                              {visibleActiveDeck.title}
                                            </small>
                                            <strong
                                              className="view-vocabsystempage"
                                              style={View.style('font-size:24px;')}
                                            >
                                              {currentDeckCard.value.front}
                                            </strong>
                                            {currentDeckCard.value.hint ? (
                                              <small className={View.classes('site-note', 'view-vocabsystempage')}>
                                                {currentDeckCard.value.hint}
                                              </small>
                                            ) : null}
                                            {revealed.value ? (
                                              <>
                                                <div className={View.classes('revealed', 'view-vocabsystempage')}>
                                                  {currentDeckCard.value.back}
                                                </div>
                                                <div
                                                  className={View.classes('site-row', 'view-vocabsystempage')}
                                                  style={View.style('justify-content:center;')}
                                                >
                                                  <button
                                                    onClick={() => rateCustomCard(1)}
                                                    className={View.classes(
                                                      'site-btn danger sm',
                                                      'view-vocabsystempage',
                                                    )}
                                                  >
                                                    {s.value.rateAgain}
                                                    {' ('}
                                                    {iv[1]}
                                                    {')'}
                                                  </button>
                                                  <button
                                                    onClick={() => rateCustomCard(2)}
                                                    className={View.classes('site-btn sm', 'view-vocabsystempage')}
                                                  >
                                                    {s.value.rateHard}
                                                    {' ('}
                                                    {iv[2]}
                                                    {')'}
                                                  </button>
                                                  <button
                                                    onClick={() => rateCustomCard(3)}
                                                    className={View.classes(
                                                      'site-btn primary sm',
                                                      'view-vocabsystempage',
                                                    )}
                                                  >
                                                    {s.value.rateGood}
                                                    {' ('}
                                                    {iv[3]}
                                                    {')'}
                                                  </button>
                                                  <button
                                                    onClick={() => rateCustomCard(4)}
                                                    className={View.classes('site-btn sm', 'view-vocabsystempage')}
                                                  >
                                                    {s.value.rateEasy}
                                                    {' ('}
                                                    {iv[4]}
                                                    {')'}
                                                  </button>
                                                </div>
                                              </>
                                            ) : (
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
                                      <button
                                        type="submit"
                                        disabled={!newDeckTitle.value.trim()}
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
                                      {View.items(ext.value.customDecks).map((deck, __index) => (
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
                                                  onClick={() => (selectedDeckId.value = deck.id)}
                                                  className="view-vocabsystempage"
                                                  style={View.style('font-weight:650;text-align:left;')}
                                                >
                                                  {deck.title}
                                                </button>
                                                <button
                                                  onClick={() => {
                                                    deck.favorite = !deck.favorite;
                                                  }}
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
                                                {' cards · '}
                                                {s.value.dueToday}
                                                {': '}
                                                {deck.cards.filter((c) => isDueToday(c.fsrs)).length}
                                              </p>
                                              <div className={View.classes('site-row', 'view-vocabsystempage')}>
                                                <button
                                                  onClick={() => {
                                                    selectedDeckId.value = deck.id;
                                                    studyingDeckId.value = deck.id;
                                                    revealed.value = false;
                                                  }}
                                                  className={View.classes(
                                                    'site-btn primary sm',
                                                    'view-vocabsystempage',
                                                  )}
                                                >
                                                  {s.value.studyDeck}
                                                </button>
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
