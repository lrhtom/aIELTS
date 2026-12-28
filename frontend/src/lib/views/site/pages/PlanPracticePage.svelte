<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { ArrowLeft, ChevronLeft, ChevronRight, PanelLeft, WandSparkles } from '@lucide/svelte';
  import { apiClient } from '../../../api';
  import { siteText as s } from '../../../i18n/site';
  import { planText as planLabels } from '../../../i18n/planPractice';
  import { todayIsoDate } from '../../../site/storage';
  import { copyProgress, finishPractice, generatePassage, normalizeCopy, passagePages, planPath,
    practiceWords, scanPassage, validTargets, type PlanActivity } from '../../../site/planPractice';
  import WorkflowPipelineBar from '../../../components/site/WorkflowPipelineBar.svelte';
  import type { ExtendedSiteState, LearningPlan, WorkflowRunMeta } from '../../../site/types';

  let { plan, activity, ext }: { plan: LearningPlan; activity: PlanActivity; ext: ExtendedSiteState } = $props();

  const article = $derived(activity === 'article');
  const label = $derived(article ? $s.articleCopy : $s.storyMode);
  const source = $derived((article ? plan.articleText : plan.storyText) ?? '');
  const title = $derived((article ? plan.articleTitle : plan.storyTitle) || label);
  const translation = $derived(article ? plan.articleTranslation : plan.storyTranslation);
  const done = $derived(article ? plan.articleCopyDone : plan.storyModeDone);
  const selected = $derived(practiceWords(plan, todayIsoDate()).map((word) => word.word));
  const meanings = $derived(new Map(plan.words.map((entry) => [normalizeCopy(entry.word).trim().toLowerCase(), entry.meaning])));
  const savedTargets = $derived(article ? plan.articleTargets : plan.storyTargets);
  const passage = $derived(scanPassage(source, savedTargets?.length ? savedTargets : [...meanings.keys()], !article));
  const targets = $derived(passage.found);
  const incomplete = $derived(!targets.length || (!!savedTargets?.length && passage.missing.length > 0));
  const pages = $derived(passagePages(passage.segments));
  const progress = $derived(copyProgress(passage.text, plan.articleCopyDraft ?? ''));
  const clicked = $derived(new Set((plan.storyClicked ?? []).map((word) => normalizeCopy(word).trim().toLowerCase())));
  const ends = $derived(new Map(passage.segments.filter((part) => !!part.word).map((part) => [part.word!, part.end])));
  const collected = $derived(targets.filter((word) => article ? (ends.get(word) ?? Infinity) <= progress.typed.length : clicked.has(word)));
  const focusPage = $derived(Math.max(0, pages.findIndex((page) => (page.at(-1)?.end ?? 0) > Math.min(progress.total - 1, progress.typed.length))));
  let page = $derived(article ? focusPage : Math.max(0, pages.findIndex((items) => items.some((item) => item.word && !clicked.has(item.word)))));
  let sidebar = $state(true);
  let sidebarWidth = $state(270);
  let translating = $state(false);
  let error = $state('');
  let meta = $state<WorkflowRunMeta | null>(null);
  let busy = $state(false);
  let elapsed = $derived((article ? plan.articleSeconds : plan.storySeconds) ?? 0);
  const controller = new AbortController();
  onDestroy(() => controller.abort());

  onMount(() => {
    const timer = window.setInterval(() => {
      if (source && !done && !busy && !document.hidden) elapsed++;
    }, 1000);
    return () => window.clearInterval(timer);
  });

  function saveTime() {
    if (article) plan.articleSeconds = elapsed;
    else plan.storySeconds = elapsed;
  }

  async function generate() {
    if (busy) return;
    const words = [...new Set(selected.map((item) => item.trim()))];
    if (!validTargets(words)) {
      error = words.length ? $planLabels.limits : $planLabels.noTargets;
      return;
    }
    if ((source || (article && plan.articleCopyDraft)) && !confirm($planLabels.replace)) return;
    const targetPlan = plan;
    error = '';
    busy = true;
    try {
      const result = await generatePassage(activity, plan.name, words, {
        signal: controller.signal, csrfToken: apiClient.getCsrfToken(), maxRetries: ext.aiRetryLimit, onUpdate: (value) => meta = value,
      });
      if (controller.signal.aborted || targetPlan !== plan) return;
      if (!result.ok || !result.data) {
        error = result.missing.length ? $planLabels.missing + ' ' + result.missing.join(', ') : $planLabels.error;
        return;
      }
      const { text, title, translation } = result.data;
      if (article) {
        Object.assign(plan, {
          articleText: text, articleTitle: title, articleTranslation: translation, articleTargets: words,
          articleCopyDraft: '', articleCopyDone: false, articleSeconds: 0,
        });
      } else {
        Object.assign(plan, {
          storyText: text, storyTitle: title, storyTranslation: translation, storyTargets: words,
          storyClicked: [], storyModeDone: false, storyModeStage: 0, storySeconds: 0,
        });
      }
      elapsed = 0;
      page = 0;
    } catch {
      if (!controller.signal.aborted) error = $planLabels.error;
    } finally {
      busy = false;
    }
  }

  function recordProgress(finished: boolean) {
    const today = todayIsoDate();
    if (plan.lockedDay !== today) {
      plan.lockedDay = today;
      plan.studiedTodayIds = [];
    }
    saveTime();
    if (!finished || incomplete) return;
    finishPractice(plan, activity, targets, today);
    if (ext.lastUndo?.scope === 'plan' && ext.lastUndo.ownerId === plan.id) ext.lastUndo = null;
  }

  function typeCopy(element: HTMLTextAreaElement) {
    if (busy || done) return;
    const input = copyProgress(passage.text, element.value);
    if (input.typed !== element.value) element.value = input.typed;
    plan.articleCopyDraft = input.typed;
    recordProgress(input.complete);
  }

  function toggle(word: string) {
    if (busy || done) return;
    const previousPage = page;
    const next = new Set(clicked);
    if (next.has(word)) next.delete(word);
    else next.add(word);
    const count = targets.filter((target) => next.has(target)).length;
    plan.storyClicked = [...next];
    page = previousPage;
    plan.storyModeStage = Math.min(2, Math.floor(count * 3 / targets.length));
    recordProgress(count === targets.length);
  }
</script>

<section class="site-page">
  <header class="site-head">
    <div>
      <a class="site-btn sm" href={planPath(plan.id)}><ArrowLeft size={14} />{plan.name}</a>
      <h1>{label}</h1>
    </div>
    <div class="site-row">
      <button class="site-btn sm" aria-expanded={sidebar} onclick={() => sidebar = !sidebar}>
        <PanelLeft size={15} />{sidebar ? $planLabels.hide : $planLabels.expand}
      </button>
      <button class="site-btn sm primary" disabled={busy || !selected.length} onclick={generate}>
        <WandSparkles size={14} />{busy ? $s.loading : source ? $planLabels.regenerate : $planLabels.generate}
      </button>
    </div>
  </header>

  <WorkflowPipelineBar {meta} />
  {#if error}<div role="alert" class="site-alert error">{error}</div>{/if}
  {#if !source}
    <article class="site-panel">
      <h2>{$planLabels.target} · {selected.length}</h2>
      <p>{selected.join(', ') || (plan.words.length ? $s.noDueInPlan : $planLabels.noTargets)}</p>
      {#if article && plan.articleCopyDraft}<p class="draft">{plan.articleCopyDraft}</p>{/if}
    </article>
  {:else}
    {#if incomplete}<p class="site-alert error" role="alert">{$planLabels.missing} {savedTargets?.length ? passage.missing.join(', ') : ''}</p>{/if}
    <div class="site-row stats">
      <span>{$planLabels.time} <b>{Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')}</b></span>
      <span>{article ? $planLabels.copied : $planLabels.collected} <b>{collected.length}/{targets.length}</b></span>
      {#if article}
        <span>{progress.typed.length}/{progress.total} {$planLabels.count}</span>
        <span>{$planLabels.accuracy} <b>{progress.accuracy}%</b></span>
      {/if}
      <progress aria-label={label} max={article ? progress.total || 1 : targets.length || 1}
        value={article ? progress.typed.length : collected.length}></progress>
    </div>
    {#if done}
      <div class="site-alert info site-row" role="status">
        <strong>{$s.done} · {$planLabels.copiedToday}</strong>
        <a class="site-btn sm" href={planPath(plan.id)}>{$s.back}</a>
      </div>
    {:else if !incomplete && (article ? progress.complete : collected.length === targets.length)}
      <button class="site-btn primary sm" disabled={busy} onclick={() => recordProgress(true)}>{$s.markComplete}</button>
    {/if}
    <div class="workspace" class:sidebar style:--sidebar={sidebarWidth + 'px'}>
      {#if sidebar}
        <aside class="site-panel">
          <div class="site-tabs">
            <button class="site-tab" aria-pressed={!translating} onclick={() => translating = false}>{$planLabels.target}</button>
            <button class="site-tab" aria-pressed={translating} onclick={() => translating = true}>{$planLabels.translation}</button>
          </div>
          <input class="width-control" type="range" min="210" max="410" aria-label={$planLabels.adjust} bind:value={sidebarWidth} />
          {#if translating}
            <p>{translation || $planLabels.noTranslation}</p>
          {:else}
            {#each targets as word}
              <div class="entry" class:collected={collected.includes(word)}>
                <strong>{word}</strong>
                <small>{passage.meanings.get(word) || meanings.get(word) || ''}</small>
              </div>
            {/each}
          {/if}
        </aside>
      {/if}
      <article class="site-panel">
        <div class="site-row heading">
          <h2>{title}</h2>
          {#if pages.length > 1}
            <div class="site-row">
              <button class="site-btn sm" aria-label={$s.prevPage} disabled={page === 0} onclick={() => page--}><ChevronLeft size={15} /></button>
              <span>{page + 1} / {pages.length}</span>
              <button class="site-btn sm" aria-label={$s.nextPage} disabled={page >= pages.length - 1} onclick={() => page++}><ChevronRight size={15} /></button>
            </div>
          {/if}
        </div>
        {#if !article}<p class="site-note">{$planLabels.storyHint}</p>{/if}
        <div class="source" class:copy={article} lang="en" aria-label={$planLabels.source} role="group">
          {#each pages[page] ?? [] as segment}
            {#if article}
              <span class:target={segment.word !== undefined} title={segment.word ? meanings.get(segment.word) : undefined}>{#each segment.text.split('') as char, i}{@const at = segment.start + i}<span
                class:correct={progress.typed[at] === char} class:wrong={at < progress.typed.length && progress.typed[at] !== char}
                class:cursor={progress.typed.length === at}>{char}</span>{/each}</span>
            {:else if segment.word}
              {@const word = segment.word}
              <button class="chip" aria-pressed={clicked.has(word)} disabled={busy || done} onclick={() => toggle(word)}>{segment.text}{#if clicked.has(word)}<small>{passage.meanings.get(word) || meanings.get(word) || ''}</small>{/if}</button>
            {:else}{segment.text}{/if}
          {/each}
        </div>
        {#if article}
          <textarea rows="6" lang="en" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label={$s.articleCopy}
            placeholder={$planLabels.input} value={plan.articleCopyDraft ?? ''} disabled={busy || done || incomplete}
            oninput={(event) => typeCopy(event.currentTarget)}></textarea>
        {/if}
      </article>
    </div>
  {/if}
</section>

<style>
  .workspace { display:grid; grid-template-columns:minmax(0, 1fr); gap:22px; align-items:start; }
  .workspace.sidebar { grid-template-columns:var(--sidebar) minmax(0, 1fr); }
  .workspace > * { min-width:0; }
  .heading { justify-content:space-between; }
  .stats { margin:10px 0 18px; font-size:14px; gap:20px; font-variant-numeric:tabular-nums; }
  progress { flex:1; min-width:120px; height:8px; accent-color:#2563d9; }
  h2 { font-size:20px; font-weight:650; overflow-wrap:anywhere; }
  aside { max-height:72dvh; overflow:auto; }
  .width-control { width:100%; height:6px; margin:8px 0 14px; accent-color:#bdccec; }
  .entry { display:grid; gap:4px; padding:10px 4px; border-bottom:1px solid #edf0f4; }
  .entry small { color:#606b7d; }
  .collected strong { color:#067651; }
  .collected strong::before { content:'✓ '; }
  p, .entry, .source, textarea { white-space:pre-wrap; line-height:1.85; overflow-wrap:anywhere; }
  .source { margin:18px 0; line-height:2.25; font-size:18px; }
  .copy, textarea { font:16px/1.95 ui-monospace, monospace; }
  .copy { color:#606b7d; }
  textarea { width:100%; padding:14px; border:1px solid #cad3e2; border-radius:10px; resize:vertical; }
  .target { text-decoration:underline; text-decoration-color:#6194e9; text-underline-offset:4px; }
  .correct { color:#08704e; }
  .wrong { color:#b42318; background:#ffe2dd; }
  .cursor { box-shadow:inset 2px 0 #2563d9; background:#e7f0ff; }
  .chip { display:inline-flex; align-items:baseline; gap:5px; line-height:1.6; font-weight:550; border-radius:6px; padding:0 6px; background:#eaf2ff; color:#174c9d; }
  .chip[aria-pressed='true'] { background:#e0f7ed; color:#066444; }
  .draft { border-left:3px solid #a4bde9; padding-left:12px; margin-top:16px; }
  @media (max-width:800px) {
    .workspace.sidebar { grid-template-columns:minmax(0, 1fr); }
    aside { max-height:26dvh; }
    .width-control { display:none; }
    .stats { gap:8px 14px; }
  }
</style>
