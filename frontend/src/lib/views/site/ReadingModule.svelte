<script lang="ts">
  import { tick, onDestroy } from 'svelte';
  import { practiceParts, practicePath, resetPractice } from '../../site/bank';
  import { ArrowLeft, Check, Highlighter, RotateCcw, Trash2, WandSparkles } from '@lucide/svelte';
  import { apiClient } from '../../api';
  import { siteText as s } from '../../i18n/site';
  import { navigate, routeStore } from '../../router';
  import { examText as e } from '../../i18n/exam';
  import { generatePaper, validWordRange, readingGroups } from '../../site/paperWorkflow';
  import { confirmSubmission, itemPath, matchesAnswer, samplePractice } from '../../site/examReview';
  import ExamVocabularyConfig from '../../components/site/ExamVocabularyConfig.svelte';
  import WorkflowPipelineBar from '../../components/site/WorkflowPipelineBar.svelte';
  import PracticeBottomBar from '../../components/site/PracticeBottomBar.svelte';
  import ExamMarkedText from '../../components/site/ExamMarkedText.svelte';
  import MatchingLetterGrid from '../../components/site/MatchingLetterGrid.svelte';
  import type {
    DifficultyBand, ExtendedSiteState, ReadingQuestionType, WorkflowRunMeta,
  } from '../../site/types';

  let { ext = $bindable(), initialTab = 'config' }: { ext: ExtendedSiteState; initialTab?: 'practice' | 'config' } = $props();

  const difficulties: DifficultyBand[] = ['6.0', '6.5', '7.0', '7.5', '8.0', '8.5'];
  const groups = Object.keys(readingGroups) as (keyof typeof readingGroups)[];
  const customMix = $derived(ext.readingConfig.mode === 'full' && ext.readingConfig.fullScope === 'single');

  function selectType(type: ReadingQuestionType) {
    if (!customMix) {
      ext.readingConfig.questionType = type;
      return;
    }
    const types = ext.readingConfig.questionTypes ?? [];
    if (!types.includes(type) && types.length >= 3) return;
    ext.readingConfig.questionTypes = types.includes(type)
      ? types.filter((value) => value !== type) : [...types, type];
  }

  const topics = ['random', 'environment', 'education', 'technology', 'history', 'science', 'society', 'urbanization'];

  const isPractice = $derived(initialTab === 'practice');
  const query = $derived($routeStore.query);
  const parts = $derived(practiceParts(ext.readingPassages, query));
  const report = $derived(practicePath('/reading/result', query));

  let activePassageIdx = $state(0);
  const passage = $derived(parts[activePassageIdx] ?? parts[0]);
  let timer = $state<ReturnType<typeof PracticeBottomBar>>();
  let article = $state<HTMLElement>();
  let showWords = $state(false);
  let showQuestions = $state(true);
  let hideMeaning = $state(false);
  let searchTerm = $state('');
  let width = $state(52);
  let selection = $state('');
  const vocabulary = $derived.by(() => {
    if (!showWords) return [];
    const words = new Map<string, string>();
    for (const row of (passage?.targetVocab ?? '').split(/\n/)) {
      const [term, ...details] = row.trim().split(/\s+-\s+/);
      if (term) words.set(term, details.join(' - '));
    }
    for (const plan of ext.plans) for (const word of plan.words) words.set(word.word, word.meaning);
    for (const book of ext.notebooks) for (const word of book.entries) words.set(word.word, word.customMeaning);
    const query = searchTerm.trim().toLowerCase();
    return [...words].filter(([term]) => term.toLowerCase().includes(query));
  });

  function captureSelection() {
    const current = window.getSelection();
    selection = current && article?.contains(current.anchorNode) && article.contains(current.focusNode)
      ? current.toString().trim().slice(0, 180) : '';
  }

  function switchPassage(index: number) {
    timer?.flushTimer();
    activePassageIdx = index;
    selection = '';
    void tick().then(() => {
      article?.scrollTo(0, 0);
      article?.parentElement?.querySelector('.questions-pane')?.scrollTo(0, 0);
    });
  }
  const controller = new AbortController();
  onDestroy(() => controller.abort());

  async function checkPart() {
    if (!passage || !confirmSubmission([passage], ext.readingAnswers, $e.confirm)) return;
    timer?.flushTimer();
    passage.submitted = true;
    const target = itemPath(practicePath('/reading/analysis', query), passage.questions[0]?.id);
    await tick();
    navigate(target);
  }

  async function submitPaper() {
    if (!confirmSubmission(parts, ext.readingAnswers, $e.confirm)) return;
    for (const part of parts) part.submitted = true;
    await tick();
    navigate(report);
  }

  let lastAutoType = $state('');
  let wfMeta = $state<WorkflowRunMeta | null>(null);
  let busy = $state(false);
  let errorMsg = $state('');

  // Auto-locate the passage containing the requested questionType when arriving from config
  $effect(() => {
    const reqType = query.type ?? '';
    if (!isPractice || !reqType || reqType === lastAutoType) return;
    const hitIdx = parts.findIndex((p) => p.questions.some((q) => q.type === reqType));
    if (hitIdx >= 0) activePassageIdx = hitIdx;
    lastAutoType = reqType;
  });

  const highlights = $derived(passage ? (ext.readingHighlights[passage.id] ?? []) : []);

  const backTarget = $derived.by(() => {
    if (query.mockId) return { href: `/mock/${encodeURIComponent(query.mockId)}`, label: $s.backToMock };
    if (query.bankId) return { href: '/practice/ai/bank?skill=reading', label: $s.backToBank };
    return { href: '/practice/ai/reading', label: $s.backToConfig };
  });

  async function jumpToQuestion(qid: string) {
    showQuestions = true;
    await tick();
    const el = document.getElementById(`rd-card-${qid}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  const bottomParts = $derived(
    parts.map((p, idx) => ({
      label: p.label,
      ids: p.questions.map((q) => q.id),
      numbers: p.questions.map((q, i) => q.number ?? i + 1),
      timing: p,
      active: idx === activePassageIdx,
    })),
  );

  const score = $derived.by(() => {
    if (!passage) return { right: 0, total: 0 };
    const checkable = passage.questions.filter((q) => q.answer);
    const right = checkable.filter((q) => matchesAnswer(q, ext.readingAnswers[q.id])).length;
    return { right, total: checkable.length };
  });

  function hasInlineBlank(prompt: string): boolean {
    return /_{3,}/.test(prompt);
  }

  function splitBlank(prompt: string): [string, string] {
    const m = prompt.match(/_{3,}/);
    if (!m || m.index === undefined) return [prompt, ''];
    return [prompt.slice(0, m.index), prompt.slice(m.index + m[0].length)];
  }

  function matrixLetters(options: string[]): string[] {
    if (options.every((o) => o.length <= 3)) return options;
    return options.map((_, i) => String.fromCharCode(65 + i));
  }

  function usesMatrix(qType: ReadingQuestionType, options?: string[]): boolean {
    if (!options?.length) return false;
    return qType === 'matching_info' || qType === 'matching_features';
  }

  function resolveMatrixChoice(options: string[], letter: string): string {
    if (options.every((o) => o.length <= 3)) return letter;
    const idx = letter.toUpperCase().charCodeAt(0) - 65;
    return options[idx] ?? letter;
  }

  function currentMatrixLetter(options: string[], stored: string): string {
    if (!stored) return '';
    if (options.every((o) => o.length <= 3)) return stored;
    const idx = options.indexOf(stored);
    return idx >= 0 ? String.fromCharCode(65 + idx) : '';
  }

  function addHighlight() {
    if (!passage || typeof window === 'undefined') return;
    const text = selection;
    if (!text) return;
    const current = ext.readingHighlights[passage.id] ?? [];
    if (!current.includes(text)) {
      ext.readingHighlights[passage.id] = [...current, text.slice(0, 180)];
    }
    selection = '';
    window.getSelection()?.removeAllRanges();
  }

  function clearHighlights() {
    if (!passage) return;
    ext.readingHighlights[passage.id] = [];
  }

  function removeHighlight(snippet: string) {
    if (!passage) return;
    ext.readingHighlights[passage.id] = (ext.readingHighlights[passage.id] ?? []).filter((h) => h !== snippet);
  }

  async function startSample() {
    const path = samplePractice(ext, 'reading');
    if (!path) {
      errorMsg = $s.noData;
      return;
    }
    await tick();
    navigate(path);
  }

  async function generateViaWorkflow() {
    if (busy || !validWordRange(ext.readingConfig)) return;
    busy = true;
    errorMsg = '';
    try {
      const config = $state.snapshot(ext.readingConfig);
      if (config.mode !== 'full' || config.fullScope !== 'single') delete config.questionTypes;
      const result = await generatePaper(
        config, apiClient.getCsrfToken(), controller.signal, (meta) => wfMeta = meta, ext.aiRetryLimit,
      );
      if (controller.signal.aborted) return;
      const paperId = result.data?.[0]?.paperId;
      if (!result.ok || !result.data || !paperId) {
        errorMsg = $s.wfUnavailable;
        return;
      }
      ext.readingPassages.unshift(...result.data);
      await tick();
      navigate('/reading?bankId=' + paperId);
    } catch {
      if (!controller.signal.aborted) errorMsg = $s.wfUnavailable;
    } finally {
      busy = false;
    }
  }
</script>

<svelte:document onselectionchange={captureSelection} />

<section class="site-page">
  <div class="site-head">
    <div>
      {#if isPractice}
        <button class="site-btn sm" style="margin-bottom:8px;" onclick={async () => { timer?.flushTimer(); await tick(); navigate(backTarget.href); }}>
          <ArrowLeft size={14} />{backTarget.label}
        </button>
      {:else}
        <a class="site-btn sm" href="/practice/ai"><ArrowLeft size={14} />{$s.hub}</a>
      {/if}
      <h1>{$s.reading}</h1>
      {#if !isPractice}<p>{$s.readingSubtitle}</p>{/if}
    </div>
    {#if isPractice}
      <span class="site-pill blue">{parts.reduce((sum, item) => sum + item.questions.length, 0)} {$s.questionCount}</span>
    {:else}
      <span class="site-pill blue">{$s.workflowTag} · {ext.readingConfig.difficulty}</span>
    {/if}
  </div>

  {#if errorMsg}<div class="site-alert error" role="alert">{errorMsg}</div>{/if}
  <WorkflowPipelineBar meta={wfMeta} />

  {#if !isPractice}
    <div class="site-panel" style="display:grid;gap:16px;">
      <div class="site-row">
        <button class="site-btn sm" class:primary={ext.readingConfig.mode === 'single'} onclick={() => (ext.readingConfig.mode = 'single')}>{$s.singleMode}</button>
        <button class="site-btn sm" class:primary={ext.readingConfig.mode === 'full'} onclick={() => (ext.readingConfig.mode = 'full')}>{$s.fullMode}</button>
        <label class="site-row" style="font-size:13px;margin-left:auto;">
          <input type="checkbox" bind:checked={ext.readingConfig.absurdMode} />{$s.absurdMode}
        </label>
      </div>

      {#if ext.readingConfig.mode === 'full'}
        <div class="site-grid-2">
          <label class="site-field"><span>{$e.scope}</span>
            <select bind:value={ext.readingConfig.fullScope}>
              <option value="all">{$e.paper}</option>
              <option value="single">{$e.passage}</option>
            </select>
          </label>
          {#if customMix}
            <label class="site-field"><span>{$e.passage}</span>
              <select bind:value={ext.readingConfig.passageNum}>
                {#each [1, 2, 3] as n}<option value={n}>Passage {n}</option>{/each}
              </select>
            </label>
          {/if}
        </div>
      {/if}

      <div class="site-grid-3">
        <label class="site-field"><span>{$s.difficulty}</span>
          <select bind:value={ext.readingConfig.difficulty}>
            {#each difficulties as d}<option value={d}>{d}</option>{/each}
          </select>
        </label>
        <label class="site-field"><span>{$s.topic}</span>
          <select bind:value={ext.readingConfig.topic}>
            {#each topics as tp}<option value={tp}>{tp}</option>{/each}
          </select>
        </label>
        {#if ext.readingConfig.mode === 'single' && ['true_false', 'yes_no'].includes(ext.readingConfig.questionType)}
          <label class="site-field"><span>{$s.judgementMode}</span>
            <select bind:value={ext.readingConfig.judgementMode}>
              <option value="normal">{$e.normal}</option>
              <option value="easy">{$e.easy}</option>
            </select>
          </label>
        {/if}
      </div>

      {#if ext.readingConfig.mode === 'single' || customMix}
      <div>
        <div class="site-note" style="margin-bottom:8px;">{customMix ? $e.mix : $s.questionType}
          {#if customMix}
            · {ext.readingConfig.questionTypes?.length ?? 0} / 3
            <button class="site-btn sm" onclick={() => ext.readingConfig.questionTypes = []}>{$e.resetMix}</button>
          {/if}</div>
        <div class="site-grid-2">
          {#each groups as g}
            <div style="border:1px solid #eef0f3;border-radius:10px;padding:10px;">
              <strong style="font-size:12.5px;color:#475467;">{$e[g]}</strong>
              <div class="site-row" style="margin-top:6px;gap:6px;">
                {#each readingGroups[g] as qt}
                  <button class="site-btn sm"
                    disabled={customMix && (ext.readingConfig.questionTypes?.length ?? 0) >= 3 && !ext.readingConfig.questionTypes?.includes(qt)}
                    class:primary={customMix ? ext.readingConfig.questionTypes?.includes(qt) : ext.readingConfig.questionType === qt} onclick={() => selectType(qt)}>
                    {qt.replaceAll('_', ' ')}
                  </button>
                {/each}
              </div>
            </div>
          {/each}
        </div>
      </div>

      {#if customMix}<p class="site-note">{$e.fullOnly}</p>{/if}
      {/if}
      <ExamVocabularyConfig bind:config={ext.readingConfig} plans={ext.plans} />
      <label class="site-field"><span>{$s.customPrompt}</span><textarea rows="2" bind:value={ext.readingConfig.customPrompt}></textarea></label>

      <div class="site-row">
        <button class="site-btn primary" onclick={startSample}>
          {$s.startReadingPractice}
        </button>
        <button class="site-btn" disabled={busy || !validWordRange(ext.readingConfig)} onclick={generateViaWorkflow}><WandSparkles size={15} />{$s.generateWorkflow}</button>
        <span class="site-note">{$e.sample}</span>
      </div>
    </div>
  {:else if passage}
    <div class="site-row" style="margin-bottom:12px;">
      {#each parts as p, idx (p.id)}
        <button class="site-btn sm" class:primary={activePassageIdx === idx} onclick={() => switchPassage(idx)}>
          {p.label}
        </button>
      {/each}
      <div class="site-row tools">
        <button class="site-btn sm" aria-pressed={showWords} onclick={() => { showWords = !showWords; }}>{$e.words}</button>
        <button class="site-btn sm" aria-pressed={showQuestions} onclick={() => { showQuestions = !showQuestions; }}>{$e.questions}</button>
        {#if showQuestions}
          <input class="width-slider" type="range" min="35" max="68" bind:value={width} aria-label={$e.width} />
        {/if}
      </div>
    </div>

    <div class="split-view" class:with-words={showWords} class:without-questions={!showQuestions}
      style:--text-width={width + 'fr'} style:--question-width={(100 - width) + 'fr'}>
      {#if showWords}
        <aside class="site-panel vocabulary">
          <h2>{$e.words}</h2>
          <input class="inline-inp" type="search" placeholder={$e.findWord} bind:value={searchTerm} />
          <label class="site-row"><input type="checkbox" bind:checked={hideMeaning} />{$e.hidden}</label>
          {#each vocabulary as [term, meaning]}
            <div><strong>{term}</strong>{#if !hideMeaning}<p class="site-note">{meaning}</p>{/if}</div>
          {:else}
            <p class="site-note">{$e.noWords}</p>
          {/each}
        </aside>
      {/if}
      <article class="site-panel passage-pane" bind:this={article}>
        <div class="site-row mark-tools" style="justify-content:space-between;margin-bottom:10px;">
          <span class="site-pill blue">{passage.label}</span>
          <div class="site-row">
            {#if selection}
              <button class="site-btn sm" onmousedown={(event) => event.preventDefault()} onclick={() => { searchTerm = selection; showWords = true; }}>{$e.words} · {selection.slice(0, 20)}</button>
            {/if}
            <button class="site-btn sm" disabled={!selection} onmousedown={(event) => event.preventDefault()} onclick={addHighlight}><Highlighter size={13} />{$s.highlightSelected}</button>
            {#if highlights.length}
              <button class="site-btn sm" aria-label={$s.clearHighlights} onclick={clearHighlights}><Trash2 size={13} /></button>
            {/if}
          </div>
        </div>
        <h2 style="font-size:18px;font-weight:650;margin-bottom:12px;">{passage.title}</h2>
        {#each passage.paragraphs as para}
          <p class="para">
            <strong>{para.key}.</strong> <ExamMarkedText text={para.text} {highlights} />
          </p>
        {/each}
        {#if highlights.length}
          <div class="hl-box">
            <strong>{$s.highlights}</strong>
            {#each highlights as h}
              <div class="site-row" style="justify-content:space-between;">
                <small style="flex:1;">{h}</small>
                <button class="site-btn sm" aria-label={$s.delete} onclick={() => removeHighlight(h)}><Trash2 size={12} /></button>
              </div>
            {/each}
          </div>
        {/if}
      </article>

      {#if showQuestions}
      <div class="questions-pane">
        {#each passage.questions as q, idx (q.id)}
          {@const isCorrect = matchesAnswer(q, ext.readingAnswers[q.id])}
          <div id={`rd-card-${q.id}`} class="site-panel" style="display:grid;gap:10px;">
            <div class="site-row" style="justify-content:space-between;">
              <span class="site-pill">Q{q.number ?? idx + 1} · {q.type.replaceAll('_', ' ')}</span>
              {#if passage.submitted && q.answer}
                <span class="site-pill" class:green={isCorrect} class:red={!isCorrect}>
                  {isCorrect ? $s.correctLabel : q.answer}
                </span>
              {/if}
            </div>

            {#if q.instructions}<p class="site-note" style="white-space:pre-line">{q.instructions}</p>{/if}
            {#if !q.options && hasInlineBlank(q.prompt)}
              {@const [before, after] = splitBlank(q.prompt)}
              <p class="inline-prompt">
                {before}
                <input
                  class="blank-inp"
                  disabled={passage.submitted}
                  aria-label={$s.inlineBlankAria.replace('{n}', String(idx + 1))}
                  placeholder={$s.answerPlaceholder}
                  bind:value={ext.readingAnswers[q.id]}
                />
                {after}
              </p>
            {:else}
              <p style="font-size:14.5px;line-height:1.6;">{q.prompt}</p>
            {/if}

            {#if usesMatrix(q.type, q.options) && q.options}
              {@const letters = matrixLetters(q.options)}
              {#if q.options.some((o) => o.length > 3)}
                <div class="legend-box">
                  {#each q.options as opt, oi}
                    <span><strong>{letters[oi]}.</strong> {opt}</span>
                  {/each}
                </div>
              {/if}
              <MatchingLetterGrid
                rows={[{ id: q.id, label: `Q${q.number ?? idx + 1}` }]}
                {letters}
                getAnswer={() => currentMatrixLetter(q.options!, ext.readingAnswers[q.id] ?? '')}
                onAnswer={(id, letter) => { ext.readingAnswers[id] = resolveMatrixChoice(q.options!, letter); }}
                reviewMode={passage.submitted}
                correctById={q.answer ? { [q.id]: currentMatrixLetter(q.options, q.answer) } : undefined}
              />
            {:else if q.type === 'matching_headings' && q.options}
              <select
                class="inline-inp"
                disabled={passage.submitted}
                aria-label={q.prompt}
                bind:value={ext.readingAnswers[q.id]}
              >
                <option value="">{$s.selectHeading}</option>
                {#each q.options as opt}<option value={opt}>{opt}</option>{/each}
              </select>
            {:else if q.options}
              <div style="display:grid;gap:6px;">
                {#each q.options as opt}
                  <label class="opt-row">
                    <input type="radio" name={q.id} value={opt} disabled={passage.submitted} bind:group={ext.readingAnswers[q.id]} />
                    <span>{opt}</span>
                  </label>
                {/each}
              </div>
            {:else if !hasInlineBlank(q.prompt)}
              <input class="inline-inp" disabled={passage.submitted} placeholder={$s.answerPlaceholder} bind:value={ext.readingAnswers[q.id]} />
            {/if}

          </div>
        {/each}

        <div class="site-row">
          {#if !passage.submitted}
            <button class="site-btn primary" onclick={checkPart}><Check size={15} />{$s.checkAnswers}</button>
          {:else}
            <span class="site-pill">{score.total ? `${$s.scoreLabel} · ${score.right} / ${score.total}` : $s.pendingGrade}</span>
            <a class="site-btn primary sm" href={report}>{$s.viewAttempt}</a>
            <button class="site-btn" onclick={() => { resetPractice(passage, ext); }}><RotateCcw size={14} />{$s.resetAttempt}</button>
          {/if}
        </div>
      </div>
      {/if}
    </div>

    <PracticeBottomBar
      bind:this={timer}
      parts={bottomParts}
      answeredMap={ext.readingAnswers}
      onSelectPart={switchPassage}
      onJump={jumpToQuestion}
      onExit={() => navigate(backTarget.href)}
      onSubmit={submitPaper}
      submitLabel={$s.submitAndReport}
      exitLabel={backTarget.label}
    />
  {:else}
    <div class="site-empty">{$s.noData}</div>
  {/if}
</section>

<style>
  .split-view { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); gap: 16px; align-items: start; }
  .tools { margin-left: auto; }
  .tools button[aria-pressed=true] { background: #edf4ff; color: #19479e; }
  .width-slider { width: 92px; accent-color: #2563d9; }
  .vocabulary { font-size: 13px; display: grid; gap: 14px; align-content: start; overflow-wrap: anywhere; }
  .mark-tools { position: sticky; top: 0; background: #fff; z-index: 1; padding: 8px 0; }
  @media (min-width: 901px) {
    .site-page .split-view { grid-template-columns: minmax(0,var(--text-width)) minmax(0,var(--question-width)); }
    .site-page .split-view.with-words { grid-template-columns: minmax(170px,19%) minmax(0,var(--text-width)) minmax(0,var(--question-width)); }
    .site-page .split-view.without-questions { grid-template-columns: minmax(0,1fr); }
    .site-page .split-view.with-words.without-questions { grid-template-columns: minmax(175px,22%) minmax(0,1fr); }
  }
  .passage-pane { position: sticky; top: 16px; max-height: 75vh; overflow-y: auto; }
  .para { font-size: 14.5px; line-height: 1.85; color: #202124; margin-bottom: 12px; padding: 4px 6px; border-radius: 6px; }
  .hl-box { border-top: 1px solid #eef0f3; margin-top: 12px; padding-top: 10px; display: grid; gap: 5px; font-size: 12.5px; }
  .hl-box small { background: #fff9db; padding: 4px 8px; border-radius: 6px; color: #5c4b00; }
  .questions-pane { display: grid; gap: 12px; }
  .opt-row { display: flex; align-items: flex-start; gap: 8px; font-size: 14px; cursor: pointer; }
  .inline-inp { border: 1px solid #d9dce2; border-radius: 8px; padding: 8px 10px; font-size: 14px; width: 100%; background: #fff; }
  .inline-prompt { font-size: 14.5px; line-height: 1.9; color: #18181b; }
  .blank-inp {
    display: inline-block;
    width: 140px;
    max-width: 100%;
    border: none;
    border-bottom: 1.5px solid #2563d9;
    background: #f8faff;
    padding: 2px 6px;
    margin: 0 4px;
    font-size: 14px;
    border-radius: 4px 4px 0 0;
  }
  .legend-box {
    display: grid;
    gap: 4px;
    font-size: 12.5px;
    color: #475467;
    background: #f8f9fa;
    border: 1px solid #eef0f3;
    border-radius: 8px;
    padding: 8px 10px;
  }
  @media (max-width: 900px) {
    .split-view { grid-template-columns: 1fr; }
    .width-slider { display: none; }
    .vocabulary { max-height: 36vh; overflow: auto; }
    .passage-pane { position: static; max-height: none; }
  }
</style>
