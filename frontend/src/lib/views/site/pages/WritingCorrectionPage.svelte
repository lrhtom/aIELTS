<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import { ArrowLeft, PenLine, WandSparkles } from '@lucide/svelte';
  import { apiClient } from '../../../api';
  import { siteText as s } from '../../../i18n/site';
  import { navigate, routeStore } from '../../../router';
  import { links } from '../../../site/navigation';
  import { writingPath } from '../../../site/bank';
  import { countWords } from '../../../site/storage';
  import { assessEssay, setLink } from '../../../site/writingWorkflow';
  import { writingText as w } from '../../../i18n/writing';
  import WritingImage from './WritingImage.svelte';
  import WritingReport from './WritingReport.svelte';
  import WorkflowPipelineBar from '../../../components/site/WorkflowPipelineBar.svelte';
  import type { ExtendedSiteState, WorkflowRunMeta } from '../../../site/types';

  let { ext = $bindable() }: { ext: ExtendedSiteState } = $props();

  const analysis = $derived($routeStore.path === '/writing/analysis');
  const fromBank = $derived($routeStore.query.bankId !== undefined);
  const targetId = $derived($routeStore.query.bankId ?? $routeStore.query.id);
  const essays = $derived(ext.writingDrafts.filter((d) => ['task1','task2','full_t1','full_t2'].includes(d.taskKind)));
  const draft = $derived(essays.find((d) => d.id === targetId));
  const back = $derived(fromBank ? '/practice/ai/bank?skill=writing'
    : $routeStore.query.from === 'records' ? '/writing/ai-teachers/records'
    : $routeStore.query.from === 'teachers' ? '/writing/ai-teachers' : setLink(draft) || links.writing);
  let taskKind = $state<'task1' | 'task2'>('task2');
  let prompt = $state('');
  let response = $state('');
  let imageBase64 = $state('');
  let processing = $state(false);
  const essayLink = (id: string) => '/writing/correction?id=' + encodeURIComponent(id)
    + ($routeStore.query.from === 'teachers' ? '&from=teachers' : '');

  async function saveEssay() {
    if (!response.trim() || processing) return;
    const id = crypto.randomUUID();
    ext.writingDrafts.unshift({
      id, taskKind, subType: 'manual', topic: (prompt.trim() || response.trim()).slice(0, 80), prompt: prompt.trim(),
      imageBase64: taskKind === 'task1' && imageBase64 ? imageBase64 : undefined,
      response: response.trim(), updatedAt: Date.now(), submittedAt: null, feedback: '', source: 'local',
    });
    await tick();
    navigate(essayLink(id));
  }
  const pageLink = $derived((analysis ? '/writing/correction?' : '/writing/analysis?') +
    (fromBank ? 'bankId=' : 'id=') + encodeURIComponent(targetId ?? '') +
    ($routeStore.query.from ? '&from=' + encodeURIComponent($routeStore.query.from) : ''));
  const words = $derived(draft ? countWords(draft.response) : 0);

  const controller = new AbortController();
  onDestroy(() => controller.abort());
  let wfMeta = $state<WorkflowRunMeta | null>(null);
  let busy = $state(false);
  let errorMsg = $state('');

  function backToEditor() {
    if (!draft) return navigate(back);
    return navigate(writingPath(draft, true, fromBank));
  }

  async function requestAssess() {
    const item = draft;
    if (!item || busy || !item.response.trim()) return;
    busy = true;
    errorMsg = '';
    try {
      const res = await assessEssay(item, {
        signal: controller.signal, csrfToken: apiClient.getCsrfToken(),
        onUpdate: (m) => wfMeta = m, maxRetries: ext.aiRetryLimit,
      });
      if (controller.signal.aborted || draft !== item) return;
      if (!res.ok || !res.data) throw new Error('Assessment unavailable');
      item.feedback = res.data;
      item.submittedAt = Date.now();
      if (!analysis) {
        await tick();
        if (!controller.signal.aborted) navigate(pageLink);
      }
    } catch {
      if (!controller.signal.aborted) errorMsg = $w.error;
    } finally {
      busy = false;
    }
  }
</script>

<section class="site-page">
  <div class="site-head">
    <div>
      <button class="site-btn sm" style="margin-bottom:8px;" onclick={() => navigate(back)}>
        <ArrowLeft size={14} />{$s.back}
      </button>
      <h1>{analysis ? $s.writing + ' · ' + $s.analysis : $s.correctionTitle}</h1>
      <p>{$s.correctionSubtitle}</p>
    </div>
    {#if draft}
      <div class="site-row">
        <button class="site-btn sm" onclick={backToEditor}><PenLine size={14} />{$s.editEssay}</button>
        <a class="site-btn primary sm" href={pageLink}>{analysis ? $s.returnResult : $s.reviewAnswers}</a>
      </div>
    {/if}
  </div>

  {#if errorMsg}<div class="site-alert error" role="alert">{errorMsg}</div>{/if}
  <WorkflowPipelineBar meta={wfMeta} />

  {#if draft}
    <div class="site-stat-bar">
      <div class="site-stat"><span>{$s.statWords}</span><strong>{words}</strong></div>
      <div class="site-stat"><span>Task</span><strong style="font-size:16px;">{draft.taskKind.toUpperCase()}</strong></div>
      <div class="site-stat"><span>{$s.pendingGrade}</span><strong style="font-size:16px;">{draft.feedback ? $s.done : $s.pending}</strong></div>
      <div class="site-stat"><span>Source</span><strong style="font-size:16px;">{draft.source}</strong></div>
    </div>

    <WritingReport {draft} {analysis}>
      {#snippet actions()}
        <div class="site-row">
          <button class="site-btn primary sm" disabled={busy || !draft.response.trim()} onclick={requestAssess}>
            <WandSparkles size={14} />{$s.requestAssess}
          </button>
          {#if setLink(draft)}<a class="site-btn sm" href={setLink(draft)}>{$w.fullSet}</a>{/if}
        </div>
      {/snippet}
    </WritingReport>
  {:else if targetId === undefined && !analysis}
    <div class="site-grid-2" style="align-items:start;">
      <div class="site-panel" style="display:grid;gap:14px;">
        <label class="site-field"><span>{$s.essayType}</span>
          <select bind:value={taskKind}><option value="task1">Task 1</option><option value="task2">Task 2</option></select>
        </label>
        <label class="site-field"><span>{$s.essayPrompt} · {$w.optional}</span><textarea rows="3" bind:value={prompt}></textarea></label>
        {#if taskKind === 'task1'}
          <WritingImage value={imageBase64} update={(image) => imageBase64 = image} bind:processing />
        {/if}
        {#if essays.length}
          <strong>{$s.existingEssay}</strong>
          {#each essays as item (item.id)}
            <a class="site-list-row" href={essayLink(item.id)}>{(item.prompt || item.topic).slice(0, 115)}</a>
          {/each}
        {/if}
      </div>
      <div class="site-panel" style="display:grid;gap:14px;">
        <label class="site-field"><span>{$s.essayBody}</span><textarea rows="12" bind:value={response}></textarea></label>
        <div class="site-row">
          <span class="site-note">{countWords(response)} {$s.wordCounter}</span>
          <button class="site-btn primary" disabled={processing || !response.trim()} onclick={saveEssay}>{$s.openEssay}</button>
        </div>
      </div>
    </div>
  {:else}
    <div class="site-empty">{$s.noData}</div>
  {/if}
</section>
