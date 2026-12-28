<script lang="ts">
  import { ArrowLeft, BookMarked, CheckCircle2, RotateCcw, XCircle } from '@lucide/svelte';
  import { localeStore } from '../../../i18n';
  import { siteText as s } from '../../../i18n/site';
  import { navigate, routeStore } from '../../../router';
  import { tick } from 'svelte';
  import { copyPaper, practiceParts, practicePath } from '../../../site/bank';
  import { examText as e } from '../../../i18n/exam';
  import { matchesAnswer, elapsedTime, estimatedBand, itemPath, locateSource } from '../../../site/examReview';
  import ExamMarkedText from '../../../components/site/ExamMarkedText.svelte';
  import ExamSpeech from '../../../components/site/ExamSpeech.svelte';
  import PracticeBottomBar from '../../../components/site/PracticeBottomBar.svelte';
  import type { ExtendedSiteState } from '../../../site/types';
  import type { Study } from '../../teacher/study';

  let {
    skill,
    study = $bindable(),
    ext = $bindable(),
  }: {
    skill: 'reading' | 'listening';
    study: Study;
    ext: ExtendedSiteState;
  } = $props();

  const isZh = $derived($localeStore.startsWith('zh'));
  let savedMsg = $state('');

  const query = $derived($routeStore.query);
  const practice = $derived(practicePath('/' + skill, query));
  const analysis = $derived($routeStore.path.endsWith('/analysis'));
  const report = $derived(practicePath('/' + skill + '/result', query));
  const review = $derived(practicePath('/' + skill + '/analysis', query));
  const back = $derived(analysis ? report : query.mockId ? '/mock/' + encodeURIComponent(query.mockId)
    : query.bankId ? '/practice/ai/bank?skill=' + skill : practice);
  const paper = $derived(skill === 'reading' ? practiceParts(ext.readingPassages, query)
    : practiceParts(ext.listeningSections, query));
  const parts = $derived(paper.filter((part) => part.submitted));
  const elapsed = $derived(parts.reduce((sum, part) => sum + (part.elapsedSeconds ?? 0), 0));
  const items = $derived(parts.flatMap((part) => part.questions.map((q) => {
    const userAnswer = (answeredMap[q.id] ?? '').trim();
    const expected = (q.answer ?? '').trim();
    return {
      ...q,
      group: 'label' in part ? part.label : 'Section ' + part.number,
      userAnswer,
      expected,
      evidence: 'evidence' in q ? q.evidence : '',
      correct: matchesAnswer(q, userAnswer),
    };
  })));
  const graded = $derived(items.filter((i) => i.expected));
  const rightCount = $derived(graded.filter((i) => i.correct).length);
  const wrongCount = $derived(graded.filter((i) => i.userAnswer && !i.correct).length);
  const blankCount = $derived(graded.length - rightCount - wrongCount);
  const band = $derived(graded.length === items.length && parts.length === paper.length
    ? estimatedBand(skill, rightCount, graded.length) : null);
  const typeStats = $derived([...new Set(items.map((item) => item.type))].map((type) => {
    const group = graded.filter((item) => item.type === type);
    return { type, right: group.filter((item) => item.correct).length, total: group.length };
  }));
  const accuracy = $derived(graded.length ? Math.round(rightCount / graded.length * 100) + '%' : '—');
  const bottomParts = $derived(parts.map((part) => ({
    label: 'label' in part ? part.label : 'Section ' + part.number,
    ids: part.questions.map((q) => q.id),
    numbers: part.questions.map((q, i) => q.number ?? i + 1),
    timing: part,
  })));
  const answeredMap = $derived(skill === 'reading' ? ext.readingAnswers : ext.listeningAnswers);
  const resultMap = $derived.by(() => {
    const map: Record<string, boolean> = {};
    for (const item of graded) map[item.id] = item.correct;
    return map;
  });

  let activeReviewPart = $state(0);
  const material = $derived(parts[activeReviewPart]);
  let focused = $state('');
  let source = $state<HTMLElement>();
  const paragraphs = $derived(!material ? [] : 'paragraphs' in material ? material.paragraphs
    : [{ key: '', text: material.transcript }]);
  const match = $derived.by(() => {
    const item = items.find((value) => value.id === focused);
    return item && locateSource(item, paragraphs);
  });

  async function locate(id: string) {
    focused = id;
    showSource = true;
    await tick();
    source?.querySelector('mark')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function jumpToItem(id: string) {
    focused = id;
    if (showSource && window.innerWidth > 900) void locate(id);
    document.getElementById(`rv-card-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  let showSource = $state(true);
  let width = $state(50);
  const activeBottomParts = $derived(bottomParts.map((p, idx) => ({ ...p, active: idx === activeReviewPart })));

  $effect(() => {
    const target = query.question;
    if (!analysis || !target) return;
    const index = bottomParts.findIndex((part) => part.ids.includes(target));
    if (index < 0) return;
    activeReviewPart = index;
    void tick().then(() => jumpToItem(target));
  });

  function saveMistakeToNotebook(prompt: string, expected: string) {
    const term = expected || prompt.slice(0, 32);
    if (!study.words.some((w) => w.term.toLowerCase() === term.toLowerCase())) {
      study.words.unshift({ term, meaning: prompt.slice(0, 80) });
    }
    const nb = ext.notebooks[0];
    if (nb && !nb.entries.some((e) => e.word.toLowerCase() === term.toLowerCase())) {
      nb.entries.unshift({
        id: crypto.randomUUID(),
        word: term,
        phonetic: '',
        customMeaning: prompt.slice(0, 100),
        notes: `${skill} review mistake`,
        tags: [skill, 'mistake'],
        masteryLevel: 0,
        addedAt: Date.now(),
        lastReviewed: null,
      });
    }
    savedMsg = isZh ? `已将「${term}」加入生词本` : `Saved "${term}" to notebook`;
  }

  async function retryPractice() {
    let paperId: string | undefined;
    if (skill === 'reading') {
      const copies = copyPaper($state.snapshot(practiceParts(ext.readingPassages, query)));
      paperId = copies[0]?.paperId;
      ext.readingPassages.unshift(...copies);
    } else {
      const copies = copyPaper($state.snapshot(practiceParts(ext.listeningSections, query)));
      paperId = copies[0]?.paperId;
      ext.listeningSections.unshift(...copies);
    }
    if (!paperId) return;
    await tick();
    navigate('/' + skill + '?bankId=' + paperId);
  }
</script>

<section class="site-page">
  <div class="site-head">
    <div>
      <button class="site-btn sm" style="margin-bottom:8px;" onclick={() => navigate(back)}>
        <ArrowLeft size={14} />{$s.back}
      </button>
      {#if parts[0]?.customName}<span class="site-note">{parts[0].customName}</span>{/if}
      <h1>{analysis ? $s[skill] + ' · ' + $s.analysis : skill === 'reading' ? $s.readingResult : $s.listeningResult}</h1>
    </div>
    <div class="site-row">
      {#if parts.length < paper.length}
        <a class="site-btn sm" href={practice}>{$e.returnPractice}</a>
      {/if}
      {#if analysis}
        {#if showSource}
          <input class="resize" type="range" min="32" max="65" bind:value={width} aria-label={$e.width} />
        {/if}
        <button class="site-btn sm" aria-pressed={showSource} onclick={() => showSource = !showSource}>{$s.referenceText}</button>
        <a class="site-btn primary sm" href={report}>{$s.returnResult}</a>
      {:else if items.length}
        {#if !query.mockId}
          <button class="site-btn sm" onclick={retryPractice}><RotateCcw size={14} />{$s.resetAttempt}</button>
        {/if}
        <a class="site-btn primary sm" href={review}>{$s.reviewAnswers}</a>
      {/if}
    </div>
  </div>

  {#if savedMsg}<div class="site-alert info" role="status">{savedMsg}</div>{/if}

  {#if !items.length}
    <div class="site-empty">{$s.noSubmission}</div>
  {:else}
  <div class="site-stat-bar">
    {#if band !== null}<div class="site-stat"><span>{$e.band}</span><strong>{band.toFixed(1)}</strong></div>{/if}
    {#if items.length > graded.length}<div class="site-stat"><span>{$e.pending}</span><strong>{items.length - graded.length}</strong></div>{/if}
    <div class="site-stat"><span>{isZh ? '正确率' : 'Accuracy'}</span><strong>{accuracy}</strong></div>
    <div class="site-stat"><span>{isZh ? '答对' : 'Correct'}</span><strong style="color:#067647;">{rightCount} / {graded.length}</strong></div>
    <div class="site-stat"><span>{isZh ? '答错' : 'Wrong'}</span><strong style="color:#b42318;">{wrongCount}</strong></div>
    <div class="site-stat"><span>{isZh ? '未作答' : 'Blank'}</span><strong>{blankCount}</strong></div>
  </div>

  {#if !analysis}
    <div class="site-row summary">
      <span class="site-pill">{$e.elapsed} · {elapsedTime(elapsed)}</span>
      <strong>{$e.mixed}</strong>
      {#each typeStats as stat}
        <span class="site-pill">{stat.type.replaceAll('_', ' ')} · {stat.total ? stat.right + '/' + stat.total : $e.pending}</span>
      {/each}
    </div>
    {#each bottomParts as group, i}
      <section class="site-panel" style="margin-bottom:14px;">
        <strong>{group.label} · {parts[i]?.title}</strong>
        <div class="site-row" style="margin-top:12px;">
          {#each group.ids as id, j}
            <a class="site-btn sm" class:correct={resultMap[id]} class:incorrect={resultMap[id] === false}
              href={itemPath(review, id)}>
              Q{parts[i]?.questions[j]?.number ?? j + 1} {resultMap[id] === undefined ? '—' : resultMap[id] ? '✓' : '×'}
            </a>
          {/each}
        </div>
      </section>
    {/each}
  {:else}
  <div class="analysis-layout" class:wide={!showSource} style:--text-width={width + 'fr'} style:--question-width={(100 - width) + 'fr'}>
  <div style="display:grid;gap:12px;">
    {#each items.filter((item) => activeBottomParts[activeReviewPart]?.ids.includes(item.id)) as item, idx (item.id)}
      <article id={`rv-card-${item.id}`} class="site-panel" class:focused={focused === item.id} style="display:grid;gap:8px;">
        <div class="site-row" style="justify-content:space-between;">
          <span class="site-row">
            {#if !item.expected}
              <span class="site-pill">{$s.pendingGrade}</span>
            {:else if item.correct}
              <CheckCircle2 size={16} color="#067647" />
            {:else}
              <XCircle size={16} color="#b42318" />
            {/if}
            <strong>Q{item.number ?? idx + 1} · {item.group}</strong>
            <span class="site-pill">{item.type.replaceAll('_', ' ')}</span>
          </span>
          {#if !item.correct && item.expected}
            <button class="site-btn sm" onclick={() => saveMistakeToNotebook(item.prompt, item.expected)}>
              <BookMarked size={13} />{isZh ? '错题存生词本' : 'Save mistake'}
            </button>
          {/if}
        </div>
        {#if item.instructions}<p class="site-note">{item.instructions}</p>{/if}
        <p style="font-size:14px;">{item.prompt}</p>
        {#if item.options?.length}
          <div class="choices">
            {#each item.options as option}
              <span class:correct={matchesAnswer(item, option)} class:incorrect={option === item.userAnswer && !item.correct}>
                {option}
              </span>
            {/each}
          </div>
        {/if}
        <div class="site-row">
          <span class="site-pill" class:green={item.correct} class:red={Boolean(item.expected) && !item.correct}>
            {isZh ? '你的作答' : 'Your answer'}: {item.userAnswer || (isZh ? '未答' : '—')}
          </span>
          <span class="site-pill blue">{isZh ? '参考答案' : 'Answer'}: {item.expected || '—'}</span>
        </div>
        {#if item.explanation}<p class="site-note">{item.explanation}</p>{/if}
        {#if item.evidence}<p class="site-note" style="background:#f5f8ff;padding:6px 10px;border-radius:6px;">{$e.evidence} · “{item.evidence}”</p>{/if}
        {#if locateSource(item, paragraphs)}
          <button class="site-btn sm locate" onclick={() => locate(item.id)}>{$e.locate}</button>
        {/if}
      </article>
    {/each}
  </div>

    {#if showSource && material}
      {#key activeReviewPart}
        <aside class="source-panel site-panel" bind:this={source}>
          <h2>{material.title}</h2>
          {#if 'transcript' in material}
            <ExamSpeech transcript={material.transcript} />
          {/if}
          {#each paragraphs as paragraph}
            <p>{#if paragraph.key}<strong>{paragraph.key}.</strong> {/if}<ExamMarkedText
              text={paragraph.text} highlights={match?.key === paragraph.key ? [match.text] : []} /></p>
          {/each}
          {#if material.targetVocab}
            <h3>{$e.target}</h3>
            <div class="site-row">
              {#each material.targetVocab.split('\n') as word}
                {#if word.trim()}<span class="site-pill">{word.trim()}</span>{/if}
              {/each}
            </div>
          {/if}
        </aside>
      {/key}
    {/if}
  </div>
  <PracticeBottomBar
    parts={activeBottomParts}
    {answeredMap}
    {resultMap}
    onSelectPart={async (idx) => {
      activeReviewPart = idx;
      await tick();
      const firstId = bottomParts[idx]?.ids[0];
      if (firstId) jumpToItem(firstId);
    }}
    onJump={jumpToItem}
    onExit={() => navigate(back)}
    exitLabel={$s.back}
  />
  {/if}
  {/if}
</section>

<style>
  .resize { width: 86px; accent-color: #2563d9; }
  @media (min-width: 901px) {
    .site-page .analysis-layout { grid-template-columns: minmax(0,var(--question-width)) minmax(0,var(--text-width)); }
    .site-page .analysis-layout.wide { grid-template-columns: minmax(0,1fr); }
  }
  @media (max-width: 900px) { .resize { display: none; } }
  .summary { margin: 0 0 16px; font-size: 13px; }
  .choices { display: grid; gap: 4px; font-size: 13px; }
  .choices span { border-radius: 6px; padding: 4px 8px; }
  .locate { justify-self: start; }
  .focused { border-color: #99bef8; }
  .source-panel p { white-space: pre-line; }
  .choices .correct, .site-btn.correct { color: #067647; background: #ecfdf3; border-color: #bce8d0; }
  .choices .incorrect, .site-btn.incorrect { color: #b42318; background: #fff5f4; border-color: #ffcdc7; }
  .source-panel h2 { font-size: 19px; font-weight: 650; margin-bottom: 14px; }
</style>
