<script lang="ts">
  import { BookMarked, Layers, Plus, RotateCcw, Star, Trash2, Volume2, WandSparkles } from '@lucide/svelte';
  import { apiClient } from '../../api';
  import { localeStore } from '../../i18n';
  import { siteText as s } from '../../i18n/site';
  import { canUndoFor, createNewFsrsState, isDueToday, previewIntervals, scheduleLocalFsrs, type Rating } from '../../site/fsrs';
  import { onMount } from 'svelte';
  import { navigate, routeStore } from '../../router';
  import { planText as planLabels } from '../../i18n/planPractice';
  import { planPath, practiceWords, sessionWords, studiedIds } from '../../site/planPractice';
  import PlanPracticePage from './pages/PlanPracticePage.svelte';
  import { loadBook } from '../../site/catalog';
  import type { VocabBook, VocabBookWord } from '../../site/types';
  import { VOCAB_BOOKS } from '../../site/seed';
  import { todayIsoDate } from '../../site/storage';
  import { runVocabParseWorkflow } from '../../site/workflows';
  import { buildClozeSentence } from '../../site/contracts';
  import WorkflowPipelineBar from '../../components/site/WorkflowPipelineBar.svelte';
  import type {
    CustomDeck, ExtendedSiteState, LearningPlan, StudyModeId, VocabNotebook, WorkflowRunMeta,
  } from '../../site/types';
  import type { Study } from '../teacher/study';

  let {
    initialTab = 'plans',
    study = $bindable(),
    ext = $bindable(),
    authenticated = false,
  }: {
    initialTab?: 'books' | 'plans' | 'notebooks' | 'decks';
    study: Study;
    ext: ExtendedSiteState;
    authenticated?: boolean;
  } = $props();

  // svelte-ignore state_referenced_locally
  let tab = $state<'books' | 'plans' | 'notebooks' | 'decks' | 'training'>(initialTab);
  $effect(() => { tab = $routeStore.path === '/vocabulary/practice' ? 'training' : initialTab; });

  let words = $state.raw<VocabBookWord[]>([]);
  let bookSearch = $state('');
  let bookPage = $state(0);
  const pageSize = 20;
  const bookId = $derived($routeStore.path.startsWith('/vocabulary/books/') ? $routeStore.params.id : undefined);
  const books = $derived<VocabBook[]>([
    ...(words.length ? [{
      id: '1', titleZh: $s.originalBook, titleEn: $s.originalBook,
      level: 'IELTS', descZh: $s.originalBookDesc, descEn: $s.originalBookDesc, words,
    }] : []),
    ...VOCAB_BOOKS,
  ]);
  const currentBook = $derived(books.find((b) => b.id === bookId));
  const matches = $derived.by(() => {
    const q = bookSearch.trim().toLowerCase();
    return currentBook?.words.filter((w) => !q || w.word.toLowerCase().includes(q) || w.meaningZh.includes(q) || w.meaningEn.toLowerCase().includes(q)) ?? [];
  });
  onMount(() => {
    loadBook().then((data) => { words = data; }).catch(() => { errorMsg = $s.loadFailed; });
    const timer = window.setInterval(() => { today = todayIsoDate(); }, 60_000);
    return () => window.clearInterval(timer);
  });

  // Standalone training mode state (choice / dictation / cloze)
  let trainingMode = $state<'choice' | 'dictation' | 'cloze'>('choice');
  let trainingIdx = $state(0);
  let trainingInput = $state('');
  let trainingResult = $state<'idle' | 'ok' | 'bad'>('idle');
  let trainingScore = $state({ right: 0, total: 0 });
  const trainingPool = $derived.by(() => {
    const fromPlans = ext.plans.flatMap((p) => p.words.map((w) => ({ word: w.word, meaning: w.meaning, example: w.example })));
    const fromBooks = books.flatMap((b) => b.words.map((w) => ({ word: w.word, meaning: isZh ? w.meaningZh : w.meaningEn, example: w.example })));
    const seen = new Set<string>();
    const out: { word: string; meaning: string; example: string }[] = [];
    for (const item of [...fromPlans, ...fromBooks]) {
      const k = item.word.toLowerCase();
      if (!seen.has(k)) { seen.add(k); out.push(item); }
    }
    return out;
  });
  const currentTrain = $derived(trainingPool[trainingIdx % Math.max(1, trainingPool.length)] ?? null);
  const trainingChoices = $derived.by(() => {
    if (!currentTrain) return [];
    const distractors = trainingPool.filter((x) => x.word !== currentTrain.word).slice(0, 3).map((x) => x.meaning);
    return [...new Set([currentTrain.meaning, ...distractors])].sort((a, b) => a.localeCompare(b));
  });
  const trainingCloze = $derived(currentTrain ? buildClozeSentence(currentTrain.word, currentTrain.example) : { masked: '', hasBlank: false });

  function answerTrainingChoice(meaning: string) {
    if (!currentTrain || trainingResult !== 'idle') return;
    const ok = meaning === currentTrain.meaning;
    trainingResult = ok ? 'ok' : 'bad';
    trainingScore = { right: trainingScore.right + (ok ? 1 : 0), total: trainingScore.total + 1 };
  }

  function submitTrainingText() {
    if (!currentTrain || !trainingInput.trim() || trainingResult !== 'idle') return;
    const ok = trainingInput.trim().toLowerCase() === currentTrain.word.trim().toLowerCase();
    trainingResult = ok ? 'ok' : 'bad';
    trainingScore = { right: trainingScore.right + (ok ? 1 : 0), total: trainingScore.total + 1 };
  }

  function nextTrainingWord() {
    trainingIdx += 1;
    trainingInput = '';
    trainingResult = 'idle';
  }

  let statusMsg = $state('');
  let errorMsg = $state('');
  let wfMeta = $state<WorkflowRunMeta | null>(null);
  let busy = $state(false);

  // Plan state
  let newPlanName = $state('');
  let newPlanDaily = $state(10);
  let selectedPlanId = $state('');
  const studyingPlanId = $derived($routeStore.path === '/vocabulary/flashcard/doing' ? $routeStore.query.planId : undefined);
  const planId = $derived(studyingPlanId ?? ($routeStore.path.startsWith('/vocabulary/plans/') ? $routeStore.params.id : undefined));
  const activity = $derived($routeStore.path.endsWith('/article-copy') ? 'article' : $routeStore.path.endsWith('/story') ? 'story' : null);
  const reviewOnly = $derived(!!studyingPlanId && $routeStore.query.review === '1');
  let reviewIndex = $state(0);
  let planSearch = $state('');
  let favoritesOnly = $state(false);
  let planPage = $state(0);
  let choice = $state('');
  let revealed = $state(false);
  let spellingInput = $state('');
  let spellingResult = $state<'idle' | 'ok' | 'bad'>('idle');
  let parseText = $state('');
  let manualWord = $state('');
  let manualMeaning = $state('');
  function exportVocabBackup() {
    const payload = { plans: ext.plans, notebooks: ext.notebooks, customDecks: ext.customDecks };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'aielts-vocab-backup.json';
    a.click();
    URL.revokeObjectURL(url);
  }

  // Notebook state
  let newNbTitle = $state('');
  let newNbDesc = $state('');
  let selectedNbId = $state('');
  let nbWord = $state('');
  let nbPhonetic = $state('');
  let nbMeaning = $state('');
  let nbTags = $state('');
  let nbNotes = $state('');
  let nbSearch = $state('');

  // Custom Deck state
  let newDeckTitle = $state('');
  let newDeckDesc = $state('');
  let selectedDeckId = $state('');
  let studyingDeckId = $state('');
  let cardFront = $state('');
  let cardBack = $state('');
  let cardHint = $state('');

  let today = $state(todayIsoDate());
  const isZh = $derived($localeStore.startsWith('zh'));
  const activePlan = $derived(planId !== undefined
    ? ext.plans.find((plan) => plan.id === planId) ?? null
    : ext.plans.find((plan) => plan.id === selectedPlanId) ?? ext.plans[0] ?? null);
  const studyMode = $derived(activePlan?.studyMode ?? 'flashcard');
  const filteredWords = $derived(activePlan?.words.filter((entry) => {
    if (favoritesOnly && !activePlan?.favoriteWordIds?.includes(entry.id)) return false;
    const needle = planSearch.trim().toLowerCase();
    return !needle || entry.word.toLowerCase().includes(needle) || entry.meaning.toLowerCase().includes(needle);
  }) ?? []);
  const pageCount = $derived(Math.max(1, Math.ceil(filteredWords.length / pageSize)));
  const currentPage = $derived(Math.min(planPage, pageCount - 1));
  $effect(() => {
    void planId;
    reviewIndex = 0;
    choice = '';
    revealed = false;
    spellingInput = '';
    spellingResult = 'idle';
    planPage = 0;
    planSearch = '';
    favoritesOnly = false;
    manualWord = '';
    manualMeaning = '';
    parseText = '';
    errorMsg = '';
    statusMsg = '';
    wfMeta = null;
  });
  const activeNb = $derived(ext.notebooks.find((n) => n.id === selectedNbId) ?? ext.notebooks[0] ?? null);
  const activeDeck = $derived(ext.customDecks.find((d) => d.id === (studyingDeckId || selectedDeckId)) ?? ext.customDecks[0] ?? null);

  const planDueWords = $derived(!activePlan ? [] : reviewOnly
    ? practiceWords(activePlan, today).slice(reviewIndex) : sessionWords(activePlan, today));
  const currentPlanWord = $derived(planDueWords[0] ?? null);
  const deckDueCards = $derived(activeDeck ? activeDeck.cards.filter((c) => isDueToday(c.fsrs)) : []);
  const currentDeckCard = $derived(deckDueCards[0] ?? null);

  function speak(text: string) {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-GB';
    window.speechSynthesis.speak(u);
  }

  function flashStatus(msg: string) {
    errorMsg = '';
    statusMsg = msg;
  }

  // ---------- Books ----------
  function importBookToPlan(bookId: string) {
    const book = books.find((b) => b.id === bookId);
    if (!book) return;
    let target = activePlan;
    if (!target) {
      if (ext.plans.length >= 3) { errorMsg = $s.planLimitHit; return; }
      const created: LearningPlan = {
        id: crypto.randomUUID(), name: isZh ? book.titleZh : book.titleEn, dailyCount: 10,
        lockedDay: null, studiedTodayIds: [], favorite: false, createdAt: Date.now(),
        words: [], articleCopyDraft: '', articleCopyDone: false, storyModeStage: 0, storyModeDone: false,
      };
      ext.plans.unshift(created);
      selectedPlanId = created.id;
      target = ext.plans[0]!;
    }
    let added = 0;
    const known = new Set(target.words.map((item) => item.word.toLowerCase()));
    for (const w of book.words) {
      if (!known.has(w.word.toLowerCase())) {
        known.add(w.word.toLowerCase());
        const id = crypto.randomUUID();
        target.words.push({
          id, word: w.word, meaning: isZh ? w.meaningZh : w.meaningEn,
          phonetic: w.phonetic, example: w.example, fsrs: createNewFsrsState(id),
        });
        added += 1;
      }
    }
    flashStatus(`${$s.addedToPlan} (+${added})`);
  }

  function addBookWordToNotebook(word: string, phonetic: string, meaning: string) {
    const nb = activeNb;
    if (!nb) { errorMsg = $s.noData; return; }
    if (!nb.entries.some((e) => e.word.toLowerCase() === word.toLowerCase())) {
      nb.entries.unshift({
        id: crypto.randomUUID(), word, phonetic, customMeaning: meaning,
        notes: '', tags: ['book'], masteryLevel: 0, addedAt: Date.now(), lastReviewed: null,
      });
    }
    if (!study.words.some((w) => w.term.toLowerCase() === word.toLowerCase())) {
      study.words.unshift({ term: word, meaning });
    }
    flashStatus($s.addedToNotebook);
  }

  // ---------- Plans (max 3) ----------
  function createPlan() {
    const name = newPlanName.trim();
    if (!name) return;
    if (ext.plans.length >= 3) { errorMsg = $s.planLimitHit; return; }
    const plan: LearningPlan = {
      id: crypto.randomUUID(),
      name,
      dailyCount: Math.min(200, Math.max(1, Number(newPlanDaily) || 10)),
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
    ext.plans.unshift(plan);
    selectedPlanId = plan.id;
    newPlanName = '';
    navigate(planPath(plan.id));
    flashStatus($s.saved);
  }

  function addWordToPlan() {
    if (!activePlan || !manualWord.trim() || !manualMeaning.trim()) return;
    if (activePlan.words.some((item) => item.word.toLowerCase() === manualWord.trim().toLowerCase())) {
      errorMsg = $planLabels.duplicate;
      return;
    }
    const id = crypto.randomUUID();
    activePlan.words.unshift({
      id, word: manualWord.trim(), meaning: manualMeaning.trim(),
      phonetic: '', example: '', fsrs: createNewFsrsState(id),
    });
    manualWord = '';
    manualMeaning = '';
    flashStatus($s.saved);
  }

  async function parseVocabWithWorkflow() {
    if (!activePlan || busy) return;
    const destination = activePlan;
    busy = true;
    errorMsg = '';
    const controller = new AbortController();
    const res = await runVocabParseWorkflow(parseText, apiClient.getCsrfToken(), controller.signal, (m) => (wfMeta = m));
    busy = false;
    if (destination !== activePlan) return;
    if (res.ok && res.data) {
      let added = 0;
      for (const item of res.data) {
        if (!activePlan.words.some((w) => w.word.toLowerCase() === item.word.toLowerCase())) {
          const id = crypto.randomUUID();
          added++;
          activePlan.words.push({ id, word: item.word, meaning: item.meaning, phonetic: '', example: '', fsrs: createNewFsrsState(id) });
        }
      }
      parseText = '';
      flashStatus(`${$s.addedToPlan} (+${added})`);
    } else {
      // Allow user to fall back to deterministic local "word - meaning" line parsing without faking AI.
      errorMsg = $s.wfUnavailable;
    }
  }

  function importLocalLines() {
    if (!activePlan || !parseText.trim()) return;
    const lines = parseText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    let added = 0;
    for (const line of lines) {
      const parts = line.split(/\s*[-:：]\s*/);
      if (parts.length < 2) continue;
      const word = parts[0]!.trim();
      const meaning = parts.slice(1).join(' - ').trim();
      if (!word || !meaning) continue;
      if (!activePlan.words.some((w) => w.word.toLowerCase() === word.toLowerCase())) {
        const id = crypto.randomUUID();
        activePlan.words.push({ id, word, meaning, phonetic: '', example: '', fsrs: createNewFsrsState(id) });
        added += 1;
      }
    }
    if (added > 0) {
      parseText = '';
      flashStatus(`${$s.addedToPlan} (+${added})`);
    }
  }

  function ratePlanWord(rating: Rating) {
    const word = currentPlanWord;
    if (!activePlan || !word) return;
    if (reviewOnly) {
      reviewIndex++;
    } else {
      ext.lastUndo = {
        scope: 'plan', ownerId: activePlan.id, itemId: word.id, previous: { ...word.fsrs },
      };
      const learned = studiedIds(activePlan, today);
      activePlan.lockedDay = today;
      word.fsrs = scheduleLocalFsrs(word.fsrs, rating);
      if (rating >= 3) learned.add(word.id);
      activePlan.studiedTodayIds = [...learned];
    }
    choice = '';
    revealed = false;
    spellingInput = '';
    spellingResult = 'idle';
  }

  function undoRating() {
    const snap = ext.lastUndo;
    if (!snap) return;
    if (snap.scope === 'plan') {
      const plan = ext.plans.find((p) => p.id === snap.ownerId);
      const word = plan?.words.find((w) => w.id === snap.itemId);
      if (word && plan) {
        word.fsrs = { ...snap.previous };
        plan.studiedTodayIds = plan.studiedTodayIds.filter((id) => id !== word.id);
      }
    } else {
      const deck = ext.customDecks.find((d) => d.id === snap.ownerId);
      const card = deck?.cards.find((c) => c.id === snap.itemId);
      if (card) card.fsrs = { ...snap.previous };
    }
    ext.lastUndo = null;
    revealed = false;
  }

  function checkSpelling() {
    if (!currentPlanWord) return;
    const ok = spellingInput.trim().toLowerCase() === currentPlanWord.word.trim().toLowerCase();
    spellingResult = ok ? 'ok' : 'bad';
    revealed = true;
  }

  const choiceOptions = $derived.by(() => {
    if (!currentPlanWord || !activePlan) return [];
    const others = activePlan.words.filter((w) => w.id !== currentPlanWord.id).map((w) => w.meaning).slice(0, 3);
    const pool = [...new Set([currentPlanWord.meaning, ...others])];
    return pool.sort((a, b) => a.localeCompare(b));
  });

  // ---------- Notebooks (max 10) ----------
  function createNotebook() {
    const title = newNbTitle.trim();
    if (!title) return;
    if (ext.notebooks.length >= 10) { errorMsg = $s.notebookLimitHit; return; }
    const nb: VocabNotebook = {
      id: crypto.randomUUID(), title, description: newNbDesc.trim(), color: 'blue',
      isPublic: false, createdAt: Date.now(), entries: [],
    };
    ext.notebooks.unshift(nb);
    selectedNbId = nb.id;
    newNbTitle = '';
    newNbDesc = '';
    flashStatus($s.saved);
  }

  function addNotebookEntry() {
    if (!activeNb || !nbWord.trim() || !nbMeaning.trim()) return;
    activeNb.entries.unshift({
      id: crypto.randomUUID(),
      word: nbWord.trim(),
      phonetic: nbPhonetic.trim(),
      customMeaning: nbMeaning.trim(),
      notes: nbNotes.trim(),
      tags: nbTags.split(',').map((x) => x.trim()).filter(Boolean),
      masteryLevel: 0,
      addedAt: Date.now(),
      lastReviewed: null,
    });
    if (!study.words.some((w) => w.term.toLowerCase() === nbWord.trim().toLowerCase())) {
      study.words.unshift({ term: nbWord.trim(), meaning: nbMeaning.trim() });
    }
    nbWord = nbPhonetic = nbMeaning = nbTags = nbNotes = '';
    flashStatus($s.saved);
  }

  const filteredNbEntries = $derived.by(() => {
    if (!activeNb) return [];
    const q = nbSearch.trim().toLowerCase();
    if (!q) return activeNb.entries;
    return activeNb.entries.filter((e) =>
      [e.word, e.customMeaning, e.notes, ...e.tags].join(' ').toLowerCase().includes(q),
    );
  });

  // ---------- Custom Decks ----------
  function createDeck() {
    const title = newDeckTitle.trim();
    if (!title) return;
    const deck: CustomDeck = {
      id: crypto.randomUUID(), title, description: newDeckDesc.trim(),
      dailyCount: 20, favorite: false, createdAt: Date.now(), cards: [],
    };
    ext.customDecks.unshift(deck);
    selectedDeckId = deck.id;
    newDeckTitle = '';
    newDeckDesc = '';
    flashStatus($s.saved);
  }

  function appendCustomCard() {
    if (!activeDeck || !cardFront.trim() || !cardBack.trim()) return;
    const id = crypto.randomUUID();
    activeDeck.cards.push({ id, front: cardFront.trim(), back: cardBack.trim(), hint: cardHint.trim(), fsrs: createNewFsrsState(id) });
    cardFront = cardBack = cardHint = '';
    flashStatus($s.saved);
  }

  function rateCustomCard(rating: Rating) {
    if (!activeDeck || !currentDeckCard) return;
    ext.lastUndo = { scope: 'deck', ownerId: activeDeck.id, itemId: currentDeckCard.id, previous: { ...currentDeckCard.fsrs } };
    currentDeckCard.fsrs = scheduleLocalFsrs(currentDeckCard.fsrs, rating);
    revealed = false;
  }

  function sessionLink(plan: LearningPlan) {
    const review = !sessionWords(plan, today).length && studiedIds(plan, today).size > 0;
    return planPath(plan.id, 'cards') + (review ? '&review=1' : '');
  }

  const modes: { id: StudyModeId; label: () => string }[] = [
    { id: 'flashcard', label: () => $s.modeFlashcard },
    { id: 'simple_flashcard', label: () => $s.modeSimpleFlashcard },
    { id: 'read_aloud', label: () => $s.modeReadAloud },
    { id: 'choice', label: () => $s.modeChoice },
    { id: 'spelling', label: () => $s.modeSpelling },
    { id: 'copy', label: () => $s.modeCopy },
    { id: 'gaze', label: () => $s.modeGaze },
  ];
</script>

{#if planId !== undefined && !activePlan}
  <section class="site-page">
    <a class="site-btn sm" href="/vocabulary/plans">{$s.plans}</a>
    <div class="site-empty">{$planLabels.unknown}</div>
  </section>
{:else if activity && activePlan}
  {#key activePlan.id + activity}
    <PlanPracticePage plan={activePlan} {activity} {ext} />
  {/key}
{:else}
<section class="site-page">
  {#if !studyingPlanId}
  <div class="site-head">
    <div>
      <h1>{$s.groupVocab}</h1>
      <p>{$s.vocabSubtitle}</p>
    </div>
    <div class="site-row">
      <button class="site-btn sm" onclick={exportVocabBackup}>{$s.exportJson}</button>
      {#if authenticated}
        <a class="site-btn" href="/review"><Layers size={15} />{$s.openEngram}</a>
      {/if}
    </div>
  </div>

  <div class="site-tabs" role="tablist">
    <button class="site-tab" aria-pressed={tab === 'plans'} onclick={() => navigate('/vocabulary/plans')}>{$s.plans} ({ext.plans.length}/3)</button>
    <button class="site-tab" aria-pressed={tab === 'notebooks'} onclick={() => navigate('/vocabulary/notebook')}>{$s.words} ({ext.notebooks.length}/10)</button>
    <button class="site-tab" aria-pressed={tab === 'books'} onclick={() => navigate('/vocabulary/books')}>{$s.books}</button>
    <button class="site-tab" aria-pressed={tab === 'decks'} onclick={() => { navigate('/vocabulary/custom-cards'); studyingDeckId = ''; }}>{$s.customCards} ({ext.customDecks.length})</button>
    <button class="site-tab" aria-pressed={tab === 'training'} onclick={() => { navigate('/vocabulary/practice'); trainingResult = 'idle'; }}>{isZh ? '专项训练' : 'Training'}</button>
  </div>

  {/if}
  {#if statusMsg}<div class="site-alert info" role="status">{statusMsg}</div>{/if}
  {#if errorMsg}<div class="site-alert error" role="alert">{errorMsg}</div>{/if}

  {#if tab === 'books'}
    <p class="site-note" style="margin-bottom: 14px;">{$s.bookSampleNote}</p>
    {#if ext.plans.length}
      <label class="site-row" style="margin-bottom:14px;"><span>{$s.addToPlan}</span>
        <select class="inline-inp" value={activePlan?.id} onchange={(event) => selectedPlanId = event.currentTarget.value}>
          {#each ext.plans as plan}<option value={plan.id}>{plan.name}</option>{/each}
        </select>
      </label>
    {/if}
    {#if currentBook}
      <div class="site-row" style="margin-bottom:14px;">
        <a class="site-btn sm" href="/vocabulary/books">{$s.back}</a>
        <input type="search" aria-label={$s.search} placeholder={$s.search} bind:value={bookSearch} oninput={() => bookPage = 0} />
        <button class="site-btn sm" disabled={bookPage === 0} onclick={() => bookPage--}>{$s.prevPage}</button>
        <span class="site-note">{bookPage + 1} / {Math.max(1, Math.ceil(matches.length / pageSize))} · {matches.length} {$s.wordCount}</span>
        <button class="site-btn sm" disabled={(bookPage + 1) * pageSize >= matches.length} onclick={() => bookPage++}>{$s.nextPage}</button>
      </div>
    {/if}
    <div class:site-grid-3={!bookId}>
      {#each (bookId ? books.filter((b) => b.id === bookId) : books) as book (book.id)}
        <article class="site-panel" style="display:grid;gap:10px;">
          <div class="site-row" style="justify-content: space-between;">
            <span class="site-pill blue">{book.level}</span>
            <small class="site-note">{book.words.length} {$s.wordCount}</small>
          </div>
          <h3 style="font-size:15.5px;font-weight:650;">{isZh ? book.titleZh : book.titleEn}</h3>
          <p class="site-note">{isZh ? book.descZh : book.descEn}</p>
          {#if !bookId}<a class="site-btn sm" href={'/vocabulary/books/' + book.id}>{$s.open}</a>{/if}
          <button class="site-btn primary sm" onclick={() => importBookToPlan(book.id)}><Plus size={14} />{$s.importBook}</button>
          <div class="site-list" style="margin-top:4px;">
            {#each (bookId ? matches.slice(bookPage * pageSize, (bookPage + 1) * pageSize) : book.words.slice(0, 4)) as w}
              <div class="site-list-row" style="padding:8px 0;">
                <div>
                  <strong>{w.word}</strong> <small class="site-note">{w.phonetic} {w.pos}</small>
                  {#if bookId && w.example}<p class="site-note">{w.example}</p>{/if}
                  <div class="site-note">{isZh ? w.meaningZh : w.meaningEn}</div>
                </div>
                <div class="site-row" style="gap:4px;">
                  <button class="site-btn sm" aria-label={$s.pronounce} onclick={() => speak(w.word)}><Volume2 size={13} /></button>
                  <button class="site-btn sm" aria-label={$s.addToNotebook} onclick={() => addBookWordToNotebook(w.word, w.phonetic, isZh ? w.meaningZh : w.meaningEn)}><BookMarked size={13} /></button>
                </div>
              </div>
            {/each}
          </div>
        </article>
      {:else}
        <div class="site-empty">{$s.noData}</div>
      {/each}
    </div>

  {:else if tab === 'plans'}
    {#if studyingPlanId && activePlan}
      <div class="site-row" style="justify-content: space-between; margin-bottom: 12px;">
        <a class="site-btn sm" href={planPath(activePlan.id)}>{$s.back}</a>
        <h1>{activePlan.name} · {reviewOnly ? $planLabels.review : $s.startPlanStudy}</h1>
        <div class="site-row">
          {#if !reviewOnly && canUndoFor(ext.lastUndo, 'plan', activePlan.id)}
            <button class="site-btn sm" onclick={undoRating}><RotateCcw size={13} />{$s.undoRating}</button>
          {/if}
          <span class="site-pill blue">{$s.dueToday}: {planDueWords.length}</span>
        </div>
      </div>

      <div class="site-row" style="margin-bottom: 14px;">
        {#each modes as m}
          <button class="site-btn sm" class:primary={studyMode === m.id} onclick={() => { activePlan.studyMode = m.id; revealed = false; spellingResult = 'idle'; choice = ''; spellingInput = ''; }}>
            {m.label()}
          </button>
        {/each}
      </div>

      {#if studyMode === 'gaze'}
        <div class="site-alert">{$s.gazeNotice}</div>
      {/if}

      {#if currentPlanWord}
        {@const intervals = previewIntervals(currentPlanWord.fsrs)}
        <div class="study-card">
          <small class="site-note">{activePlan.name} · {studyMode}</small>
          {#if studyMode === 'spelling' || studyMode === 'copy'}
            <p style="font-size:18px;font-weight:600;">{currentPlanWord.meaning}</p>
            {#if studyMode === 'copy'}<div class="site-pill">{currentPlanWord.word}</div>{/if}
            <div class="site-row" style="width:min(360px,100%);">
              <input class="inline-inp" bind:value={spellingInput} placeholder={$s.wordInput} onkeydown={(e) => { if (e.key === 'Enter') checkSpelling(); }} />
              <button class="site-btn primary sm" onclick={checkSpelling}>{$s.submit}</button>
            </div>
            {#if spellingResult !== 'idle'}
              <span class="site-pill" class:green={spellingResult === 'ok'} class:red={spellingResult === 'bad'}>
                {spellingResult === 'ok' ? 'OK' : currentPlanWord.word}
              </span>
            {/if}
          {:else}
            <div class="site-row">
              <strong style="font-size:28px;">{currentPlanWord.word}</strong>
              <button class="site-btn sm" aria-label={$s.pronounce} onclick={() => speak(currentPlanWord.word)}><Volume2 size={15} /></button>
            </div>
            {#if currentPlanWord.phonetic && studyMode !== 'simple_flashcard'}<small class="site-note">{currentPlanWord.phonetic}</small>{/if}
            {#if studyMode === 'choice'}
              <div class="site-row" style="justify-content:center;">
                {#each choiceOptions as opt}
                  <button class="site-btn sm" class:primary={choice === opt} disabled={revealed}
                    onclick={() => { choice = opt; revealed = true; }}>{opt}</button>
                {/each}
              </div>
            {/if}
          {/if}

          {#if revealed}
            <div class="revealed">
              <p>{#if choice}<span class="site-pill" class:green={choice === currentPlanWord.meaning} class:red={choice !== currentPlanWord.meaning}>{choice === currentPlanWord.meaning ? '✓' : '✕'}</span>{/if} <strong>{currentPlanWord.meaning}</strong></p>
              {#if currentPlanWord.example && studyMode !== 'simple_flashcard'}<p class="site-note">{currentPlanWord.example}</p>{/if}
            </div>
            <div class="site-row" style="justify-content:center;">
              {#if reviewOnly}
                <button class="site-btn primary sm" onclick={() => ratePlanWord(3)}>{$s.nextPage}</button>
              {:else}
              <button class="site-btn danger sm" onclick={() => ratePlanWord(1)}>{$s.rateAgain} ({intervals[1]})</button>
              <button class="site-btn sm" onclick={() => ratePlanWord(2)}>{$s.rateHard} ({intervals[2]})</button>
              <button class="site-btn primary sm" onclick={() => ratePlanWord(3)}>{$s.rateGood} ({intervals[3]})</button>
              <button class="site-btn sm" onclick={() => ratePlanWord(4)}>{$s.rateEasy} ({intervals[4]})</button>
              {/if}
            </div>
          {:else}
            <button class="site-btn primary" onclick={() => (revealed = true)}>{$s.revealAnswer}</button>
          {/if}
        </div>
      {:else}
        <div class="site-empty">{$s.noDueInPlan}</div>
      {/if}
    {:else if planId === undefined}
      <form class="site-panel site-row" style="margin-bottom: 16px;" onsubmit={(e) => { e.preventDefault(); createPlan(); }}>
        <input class="inline-inp" style="flex:1;" placeholder={$s.planName} bind:value={newPlanName} maxlength="48" />
        <input class="inline-inp" style="width:96px;" type="number" min="1" max="200" bind:value={newPlanDaily} aria-label={$s.dailyCount} />
        <button class="site-btn primary" type="submit" disabled={ext.plans.length >= 3 || !newPlanName.trim()}><Plus size={15} />{$s.addPlan}</button>
      </form>

      <div class="site-grid-3" style="margin-bottom: 20px;">
        {#each ext.plans as plan (plan.id)}
          {@const due = sessionWords(plan, today).length}
          <article class="site-panel" style="display:grid;gap:8px;">
            <div class="site-row" style="justify-content: space-between;">
              <a style="font-weight:650;text-align:left;" href={planPath(plan.id)}>{plan.name}</a>
              <button class="site-btn sm" aria-label={plan.favorite ? $s.unfavorite : $s.favorite} onclick={() => { plan.favorite = !plan.favorite; }}>
                <Star size={13} fill={plan.favorite ? '#d97706' : 'none'} color={plan.favorite ? '#d97706' : 'currentColor'} />
              </button>
            </div>
            <div class="site-row">
              <span class="site-pill blue">{$s.dueToday}: {due}</span>
              <span class="site-pill">{$s.studiedToday}: {studiedIds(plan, today).size}/{plan.dailyCount}</span>
            </div>
            {#if plan.lockedDay === today}<small class="site-note">{$s.planQuotaLocked}</small>{/if}
            <div class="site-row">
              <a class="site-btn sm" href={planPath(plan.id)}>{$planLabels.detail}</a>
              {#if due || studiedIds(plan, today).size}
                <a class="site-btn primary sm" href={sessionLink(plan)}>{due ? $s.startPlanStudy : $planLabels.review}</a>
              {/if}
              <button class="site-btn danger sm" aria-label={$s.delete} onclick={() => {
                if (!confirm($s.confirmDelete)) return;
                ext.plans = ext.plans.filter((p) => p.id !== plan.id);
              }}><Trash2 size={13} /></button>
            </div>
          </article>
        {/each}
      </div>

    {:else if activePlan}
        <div class="site-section">
          <div class="site-row" style="justify-content:space-between;">
            <a class="site-btn sm" href="/vocabulary/plans">{$s.back}</a>
            <h2>{activePlan.name} ({activePlan.words.length})</h2>
            <span class="site-pill blue">{$s.studiedToday} · {studiedIds(activePlan, today).size}/{activePlan.dailyCount}</span>
          </div>
          <div class="site-panel plan-settings">
            <label class="site-field"><span>{$s.planName}</span>
              <input maxlength="48" value={activePlan.name} onchange={(event) => {
                const name = event.currentTarget.value.trim();
                if (name) activePlan.name = name;
                event.currentTarget.value = activePlan.name;
              }} />
            </label>
            <label class="site-field"><span>{$s.dailyCount}</span>
              <input type="number" min="1" max="200" disabled={activePlan.lockedDay === today} value={activePlan.dailyCount}
                onchange={(event) => {
                  if (event.currentTarget.validity.valid && event.currentTarget.value) activePlan.dailyCount = event.currentTarget.valueAsNumber;
                  event.currentTarget.value = String(activePlan.dailyCount);
                }} />
            </label>
            <label class="site-field"><span>{$planLabels.reviewDays}</span>
              <input type="number" min="0" max="365" disabled={activePlan.lockedDay === today} value={activePlan.articleReviewDays ?? 7}
                onchange={(event) => {
                  if (event.currentTarget.validity.valid && event.currentTarget.value) activePlan.articleReviewDays = event.currentTarget.valueAsNumber;
                  event.currentTarget.value = String(activePlan.articleReviewDays ?? 7);
                }} />
            </label>
            <label class="site-field"><span>{$s.studyMode}</span>
              <select value={studyMode} onchange={(event) => activePlan.studyMode = event.currentTarget.value as StudyModeId}>
                {#each modes as mode}<option value={mode.id}>{mode.label()}</option>{/each}
              </select>
            </label>
            {#if activePlan.lockedDay === today}<p class="site-note">{$s.planQuotaLocked}</p>{/if}
            <div class="site-row">
              {#if planDueWords.length || studiedIds(activePlan, today).size}
                <a class="site-btn primary sm" href={sessionLink(activePlan)}>{planDueWords.length ? $s.startPlanStudy : $planLabels.review}</a>
              {:else}
                <span class="site-note">{activePlan.words.length ? $s.noDueInPlan : $planLabels.noTargets}</span>
              {/if}
              <a class="site-btn sm" href={planPath(activePlan.id, 'article')}>{$s.articleCopy}{activePlan.articleCopyDone ? ' ✓' : ''}</a>
              <a class="site-btn sm" href={planPath(activePlan.id, 'story')}>{$s.storyMode}{activePlan.storyModeDone ? ' ✓' : ''}</a>
            </div>
          </div>
          <form class="site-row" style="margin-bottom: 12px;" onsubmit={(e) => { e.preventDefault(); addWordToPlan(); }}>
            <input class="inline-inp" style="width:180px;" placeholder={$s.wordInput} bind:value={manualWord} />
            <input class="inline-inp" style="flex:1;" placeholder={$s.meaningInput} bind:value={manualMeaning} />
            <button class="site-btn sm" type="submit"><Plus size={14} />{$s.add}</button>
          </form>

          <div class="site-panel" style="display:grid;gap:8px;margin-bottom:14px;">
            <textarea class="inline-inp" rows="3" placeholder={$s.aiParsePlaceholder} bind:value={parseText}></textarea>
            <div class="site-row">
              <button class="site-btn sm primary" disabled={busy || !parseText.trim()} onclick={parseVocabWithWorkflow}><WandSparkles size={13} />{$s.aiParseText}</button>
              <button class="site-btn sm" disabled={!parseText.trim()} onclick={importLocalLines}>word - meaning</button>
            </div>
            <WorkflowPipelineBar meta={wfMeta} />
          </div>

          <div class="site-row">
            <input type="search" class="inline-inp" placeholder={$planLabels.filter} aria-label={$planLabels.filter} bind:value={planSearch} oninput={() => planPage = 0} />
            <button class="site-btn sm" aria-pressed={favoritesOnly} class:primary={favoritesOnly} onclick={() => { favoritesOnly = !favoritesOnly; planPage = 0; }}>{$s.filterFavorites}</button>
            <button class="site-btn sm" disabled={!currentPage} onclick={() => planPage = currentPage - 1}>{$s.prevPage}</button>
            <span>{currentPage + 1} / {pageCount}</span>
            <button class="site-btn sm" disabled={currentPage >= pageCount - 1} onclick={() => planPage = currentPage + 1}>{$s.nextPage}</button>
          </div>
          <div class="site-list">
            {#each filteredWords.slice(currentPage * pageSize, (currentPage + 1) * pageSize) as w (w.id)}
              {@const favorite = activePlan.favoriteWordIds?.includes(w.id) ?? false}
              <div class="site-list-row">
                <div><strong>{w.word}</strong> <small class="site-note">{w.phonetic}</small>
                  <input aria-label={$s.meaningInput} class="inline-inp" value={w.meaning} onchange={(event) => {
                    w.meaning = event.currentTarget.value.trim() || w.meaning;
                    event.currentTarget.value = w.meaning;
                  }} />
                </div>
                <div class="site-row">
                  <label class="site-row">
                    <span class="site-note">{isDueToday(w.fsrs) ? $s.dueToday : $planLabels.reviewDays}</span>
                    <input type="number" class="inline-inp" style="width:74px;" min="0" max="365"
                      value={Math.max(0, Math.round((w.fsrs.dueAt - new Date(today + 'T00:00:00').getTime()) / 86_400_000))}
                      onchange={(event) => {
                        const input = event.currentTarget;
                        if (!input.value || !input.validity.valid) return;
                        const due = new Date();
                        if (input.valueAsNumber) due.setHours(input.valueAsNumber * 24, 0, 0, 0);
                        w.fsrs = { ...w.fsrs, state: 2, dueAt: due.getTime(), version: w.fsrs.version + 1 };
                        if (!input.valueAsNumber) activePlan.studiedTodayIds = activePlan.studiedTodayIds.filter((id) => id !== w.id);
                        if (ext.lastUndo?.ownerId === activePlan.id && ext.lastUndo.itemId === w.id) ext.lastUndo = null;
                      }} />
                  </label>
                  <button class="site-btn sm" aria-label={$s.pronounce} onclick={() => speak(w.word)}><Volume2 size={13} /></button>
                  <button class="site-btn sm" aria-label={favorite ? $s.unfavorite : $s.favorite} aria-pressed={favorite} onclick={() => {
                    const ids = activePlan.favoriteWordIds ?? [];
                    activePlan.favoriteWordIds = favorite ? ids.filter((id) => id !== w.id) : [...ids, w.id];
                  }}><Star size={13} fill={favorite ? '#d97706' : 'none'} /></button>
                  <button class="site-btn sm" aria-label={$s.delete} onclick={() => {
                    if (!confirm($s.confirmDelete)) return;
                    activePlan.words = activePlan.words.filter((x) => x.id !== w.id);
                    activePlan.favoriteWordIds = activePlan.favoriteWordIds?.filter((id) => id !== w.id);
                    activePlan.studiedTodayIds = activePlan.studiedTodayIds.filter((id) => id !== w.id);
                  }}><Trash2 size={13} /></button>
                </div>
              </div>
            {:else}
              <div class="site-empty">{$s.noData}</div>
            {/each}
          </div>
        </div>
    {/if}

  {:else if tab === 'notebooks'}
    <form class="site-panel site-row" style="margin-bottom: 16px;" onsubmit={(e) => { e.preventDefault(); createNotebook(); }}>
      <input class="inline-inp" style="width:200px;" placeholder={$s.notebookTitle} bind:value={newNbTitle} maxlength="48" />
      <input class="inline-inp" style="flex:1;" placeholder={$s.notebookDesc} bind:value={newNbDesc} maxlength="120" />
      <button class="site-btn primary" type="submit" disabled={ext.notebooks.length >= 10 || !newNbTitle.trim()}><Plus size={15} />{$s.addNotebook}</button>
    </form>

    <div class="site-row" style="margin-bottom: 16px;">
      {#each ext.notebooks as nb (nb.id)}
        <button class="site-btn sm" class:primary={activeNb?.id === nb.id} onclick={() => (selectedNbId = nb.id)}>
          {nb.title} ({nb.entries.length})
        </button>
      {/each}
    </div>

    {#if activeNb}
      <div class="site-section">
        <div class="site-row" style="justify-content: space-between; margin-bottom: 12px;">
          <h2 style="margin:0;">{activeNb.title}</h2>
          <button class="site-btn danger sm" onclick={() => {
            if (!confirm($s.confirmDelete)) return;
            ext.notebooks = ext.notebooks.filter((n) => n.id !== activeNb.id);
          }}><Trash2 size={13} />{$s.delete}</button>
        </div>
        <form class="site-grid-2 site-panel" style="margin-bottom: 14px;" onsubmit={(e) => { e.preventDefault(); addNotebookEntry(); }}>
          <input class="inline-inp" placeholder={$s.wordInput} bind:value={nbWord} />
          <input class="inline-inp" placeholder={$s.meaningInput} bind:value={nbMeaning} />
          <input class="inline-inp" placeholder={$s.phoneticInput} bind:value={nbPhonetic} />
          <input class="inline-inp" placeholder={$s.tagsInput} bind:value={nbTags} />
          <input class="inline-inp" style="grid-column:1/-1;" placeholder={$s.noteInput} bind:value={nbNotes} />
          <div><button class="site-btn primary sm" type="submit" disabled={!nbWord.trim() || !nbMeaning.trim()}><Plus size={14} />{$s.add}</button></div>
        </form>

        <input class="inline-inp" style="margin-bottom: 12px;" type="search" placeholder={$s.search} bind:value={nbSearch} />
        <div class="site-list">
          {#each filteredNbEntries as entry (entry.id)}
            <div class="site-list-row">
              <div>
                <strong>{entry.word}</strong> <small class="site-note">{entry.phonetic}</small> · {entry.customMeaning}
                {#if entry.notes}<div class="site-note">{entry.notes}</div>{/if}
                <div class="site-row" style="margin-top:4px;gap:4px;">
                  {#each entry.tags as tag}<span class="site-pill blue">{tag}</span>{/each}
                </div>
              </div>
              <div class="site-row">
                <select class="inline-inp" style="width:90px;padding:4px 6px;" aria-label={$s.mastery} value={entry.masteryLevel}
                  onchange={(e) => { entry.masteryLevel = Number((e.target as HTMLSelectElement).value) as 0|1|2|3|4|5; }}>
                  {#each [0,1,2,3,4,5] as lv}<option value={lv}>Lv.{lv}</option>{/each}
                </select>
                <button class="site-btn sm" aria-label={$s.delete} onclick={() => (activeNb.entries = activeNb.entries.filter((x) => x.id !== entry.id))}><Trash2 size={13} /></button>
              </div>
            </div>
          {:else}
            <div class="site-empty">{$s.noData}</div>
          {/each}
        </div>
      </div>
    {/if}

  {:else if tab === 'training'}
    <div class="site-row" style="justify-content:space-between;margin-bottom:14px;">
      <div class="site-row">
        <button class="site-btn sm" class:primary={trainingMode === 'choice'} onclick={() => { trainingMode = 'choice'; trainingResult = 'idle'; trainingInput = ''; }}>{isZh ? '选择题' : 'Choice'}</button>
        <button class="site-btn sm" class:primary={trainingMode === 'dictation'} onclick={() => { trainingMode = 'dictation'; trainingResult = 'idle'; trainingInput = ''; }}>{isZh ? '听写' : 'Dictation'}</button>
        <button class="site-btn sm" class:primary={trainingMode === 'cloze'} onclick={() => { trainingMode = 'cloze'; trainingResult = 'idle'; trainingInput = ''; }}>{isZh ? '例句补全' : 'Cloze'}</button>
      </div>
      <span class="site-pill blue">{trainingScore.right} / {trainingScore.total}</span>
    </div>

    {#if currentTrain}
      <div class="study-card">
        <small class="site-note">{trainingMode.toUpperCase()} · #{(trainingIdx % trainingPool.length) + 1} / {trainingPool.length}</small>
        {#if trainingMode === 'choice'}
          <strong style="font-size:26px;">{currentTrain.word}</strong>
          <button class="site-btn sm" onclick={() => speak(currentTrain.word)}><Volume2 size={14} />{$s.pronounce}</button>
          <div class="site-row" style="justify-content:center;">
            {#each trainingChoices as opt}
              <button
                class="site-btn sm"
                class:primary={trainingResult !== 'idle' && opt === currentTrain.meaning}
                onclick={() => answerTrainingChoice(opt)}
              >{opt}</button>
            {/each}
          </div>
        {:else if trainingMode === 'dictation'}
          <button class="site-btn primary" onclick={() => speak(currentTrain.word)}><Volume2 size={15} />{$s.pronounce}</button>
          <p class="site-note">{currentTrain.meaning}</p>
          <div class="site-row" style="width:min(340px,100%);">
            <input class="inline-inp" style="flex:1;" placeholder={$s.wordInput} bind:value={trainingInput} onkeydown={(e) => { if (e.key === 'Enter') submitTrainingText(); }} />
            <button class="site-btn primary sm" onclick={submitTrainingText}>{$s.submit}</button>
          </div>
        {:else}
          <p style="font-size:17px;max-width:520px;line-height:1.7;">{trainingCloze.masked}</p>
          <p class="site-note">{currentTrain.meaning}</p>
          <div class="site-row" style="width:min(340px,100%);">
            <input class="inline-inp" style="flex:1;" placeholder={$s.wordInput} bind:value={trainingInput} onkeydown={(e) => { if (e.key === 'Enter') submitTrainingText(); }} />
            <button class="site-btn primary sm" onclick={submitTrainingText}>{$s.submit}</button>
          </div>
        {/if}
        {#if trainingResult !== 'idle'}
          <div class="revealed">
            <span class="site-pill" class:green={trainingResult === 'ok'} class:red={trainingResult === 'bad'}>
              {trainingResult === 'ok' ? 'Correct' : `${currentTrain.word} · ${currentTrain.meaning}`}
            </span>
          </div>
          <button class="site-btn primary sm" onclick={nextTrainingWord}>{isZh ? '下一题' : 'Next'}</button>
        {/if}
      </div>
    {:else}
      <div class="site-empty">{$s.noData}</div>
    {/if}

  {:else}
    {#if studyingDeckId && activeDeck}
      <div class="site-row" style="justify-content: space-between; margin-bottom: 12px;">
        <button class="site-btn sm" onclick={() => { studyingDeckId = ''; revealed = false; }}>{$s.back}</button>
        <div class="site-row">
          {#if canUndoFor(ext.lastUndo, 'deck', activeDeck.id)}
            <button class="site-btn sm" onclick={undoRating}><RotateCcw size={13} />{$s.undoRating}</button>
          {/if}
          <a class="site-btn sm" href="/vocabulary/custom-cards/result">{isZh ? '结算报告' : 'Summary'}</a>
          <span class="site-pill blue">{$s.dueToday}: {deckDueCards.length}</span>
        </div>
      </div>
      {#if currentDeckCard}
        {@const iv = previewIntervals(currentDeckCard.fsrs)}
        <div class="study-card">
          <small class="site-note">{activeDeck.title}</small>
          <strong style="font-size:24px;">{currentDeckCard.front}</strong>
          {#if currentDeckCard.hint}<small class="site-note">{currentDeckCard.hint}</small>{/if}
          {#if revealed}
            <div class="revealed">{currentDeckCard.back}</div>
            <div class="site-row" style="justify-content:center;">
              <button class="site-btn danger sm" onclick={() => rateCustomCard(1)}>{$s.rateAgain} ({iv[1]})</button>
              <button class="site-btn sm" onclick={() => rateCustomCard(2)}>{$s.rateHard} ({iv[2]})</button>
              <button class="site-btn primary sm" onclick={() => rateCustomCard(3)}>{$s.rateGood} ({iv[3]})</button>
              <button class="site-btn sm" onclick={() => rateCustomCard(4)}>{$s.rateEasy} ({iv[4]})</button>
            </div>
          {:else}
            <button class="site-btn primary" onclick={() => (revealed = true)}>{$s.revealAnswer}</button>
          {/if}
        </div>
      {:else}
        <div class="site-empty">{$s.noDueInPlan}</div>
      {/if}
    {:else}
      <form class="site-panel site-row" style="margin-bottom: 16px;" onsubmit={(e) => { e.preventDefault(); createDeck(); }}>
        <input class="inline-inp" style="width:200px;" placeholder={$s.deckTitle} bind:value={newDeckTitle} />
        <input class="inline-inp" style="flex:1;" placeholder={$s.notebookDesc} bind:value={newDeckDesc} />
        <button class="site-btn primary" type="submit" disabled={!newDeckTitle.trim()}><Plus size={15} />{$s.customDeckAdd}</button>
      </form>
      <div class="site-grid-3" style="margin-bottom: 16px;">
        {#each ext.customDecks as deck (deck.id)}
          <article class="site-panel" style="display:grid;gap:8px;">
            <div class="site-row" style="justify-content:space-between;">
              <button style="font-weight:650;text-align:left;" onclick={() => (selectedDeckId = deck.id)}>{deck.title}</button>
              <button class="site-btn sm" onclick={() => { deck.favorite = !deck.favorite; }}>
                <Star size={13} fill={deck.favorite ? '#d97706' : 'none'} color={deck.favorite ? '#d97706' : 'currentColor'} />
              </button>
            </div>
            <p class="site-note">{deck.cards.length} cards · {$s.dueToday}: {deck.cards.filter((c) => isDueToday(c.fsrs)).length}</p>
            <div class="site-row">
              <button class="site-btn primary sm" onclick={() => { selectedDeckId = deck.id; studyingDeckId = deck.id; revealed = false; }}>{$s.studyDeck}</button>
              <button class="site-btn danger sm" onclick={() => {
                if (!confirm($s.confirmDelete)) return;
                ext.customDecks = ext.customDecks.filter((d) => d.id !== deck.id);
              }}><Trash2 size={13} /></button>
            </div>
          </article>
        {/each}
      </div>
      {#if activeDeck}
        <form class="site-panel site-grid-3" style="margin-bottom: 14px;" onsubmit={(e) => { e.preventDefault(); appendCustomCard(); }}>
          <input class="inline-inp" placeholder={$s.cardFront} bind:value={cardFront} />
          <input class="inline-inp" placeholder={$s.cardBack} bind:value={cardBack} />
          <input class="inline-inp" placeholder={$s.cardHint} bind:value={cardHint} />
          <div><button class="site-btn primary sm" type="submit" disabled={!cardFront.trim() || !cardBack.trim()}><Plus size={14} />{$s.addCard}</button></div>
        </form>
        <div class="site-list">
          {#each activeDeck.cards as card (card.id)}
            <div class="site-list-row">
              <div><strong>{card.front}</strong> · <span class="site-note">{card.back}</span></div>
              <button class="site-btn sm" onclick={() => (activeDeck.cards = activeDeck.cards.filter((c) => c.id !== card.id))}><Trash2 size={13} /></button>
            </div>
          {/each}
        </div>
      {/if}
    {/if}
  {/if}
</section>
{/if}

<style>
  .plan-settings { display:grid; grid-template-columns:repeat(auto-fit,minmax(152px,1fr)); gap:14px; margin:16px 0; }
  .plan-settings > .site-row, .plan-settings > p { grid-column:1 / -1; }
  .inline-inp {
    border: 1px solid #d9dce2;
    background: #ffffff;
    border-radius: 9px;
    padding: 8px 11px;
    font-size: 13.5px;
    color: #18181b;
    min-width: 0;
  }
  .study-card {
    display: grid;
    justify-items: center;
    gap: 18px;
    padding: 40px 24px;
    border: 1px solid #e4e7ec;
    border-radius: 14px;
    background: #fff;
    text-align: center;
  }
  .revealed {
    width: min(560px, 100%);
    padding: 14px 16px;
    border-radius: 10px;
    background: #f5f8ff;
    border: 1px solid #d9e4fa;
  }
</style>
