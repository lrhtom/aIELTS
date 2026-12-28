<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import { ArrowLeft, CirclePlay, FileCheck2, Plus } from '@lucide/svelte';
  import { siteText as s } from '../../../i18n/site';
  import { navigate, routeStore } from '../../../router';
  import { links } from '../../../site/navigation';
  import { countWords } from '../../../site/storage';
  import { apiClient } from '../../../api';
  import { writingText as w } from '../../../i18n/writing';
  import { createWritingDraft, visuals, essays, topics } from '../../../site/writingWorkflow';
  import WritingOptions from './WritingOptions.svelte';
  import WorkflowPipelineBar from '../../../components/site/WorkflowPipelineBar.svelte';
  import type { ExtendedSiteState, WritingTaskDraft, WritingTask1Type, WritingTask2Type, WorkflowRunMeta } from '../../../site/types';

  let { ext = $bindable() }: { ext: ExtendedSiteState } = $props();
  const setId = $derived($routeStore.params.id ?? '');

  const latest = $derived(ext.writingDrafts.find((draft) => /^ft[12]-/.test(draft.id))?.id.slice(4));
  const pair = $derived(setId || latest);
  const t1 = $derived(ext.writingDrafts.find((d) => d.id === 'ft1-' + pair));
  const t2 = $derived(ext.writingDrafts.find((d) => d.id === 'ft2-' + pair));

  let name = $state('');
  let type1 = $state<WritingTask1Type>('random');
  let type2 = $state<WritingTask2Type>('opinion');
  let topic = $state('all');
  let instructions = $state('');
  let sample = $state(false);
  let busy = $state(false);
  let failed = $state(false);
  let meta = $state<WorkflowRunMeta | null>(null);
  const controller = new AbortController();
  onDestroy(() => controller.abort());

  async function createFullSet() {
    if (busy) return;
    const sid = crypto.randomUUID();
    const settings = sample ? null : {
      csrfToken: apiClient.getCsrfToken(), signal: controller.signal,
      maxRetries: ext.aiRetryLimit, onUpdate: (value: WorkflowRunMeta) => meta = value,
    };
    busy = true;
    failed = false;
    meta = null;
    try {
      const d1 = await createWritingDraft({ kind: 'task1', subType: type1 }, 'Task 1', instructions.trim(), settings);
      if (!d1) throw new Error('Incomplete Task 1');
      if (controller.signal.aborted || setId) return;
      const d2 = await createWritingDraft({ kind: 'task2', subType: type2 }, topic, instructions.trim(), settings);
      if (!d2) throw new Error('Incomplete Task 2');
      if (controller.signal.aborted || setId) return;
      const setName = name.trim() || $s.fullSetTitle + ' · ' + sid.slice(0, 8);
      ext.writingDrafts.unshift(
        { ...d2, id: 'ft2-' + sid, taskKind: 'full_t2', setName, topic: setName + ' · ' + d2.topic },
        { ...d1, id: 'ft1-' + sid, taskKind: 'full_t1', setName, topic: setName + ' · Task 1' },
      );
      await tick();
      if (!controller.signal.aborted) navigate('/writing/full/' + sid);
    } catch {
      if (!controller.signal.aborted) failed = true;
    } finally {
      busy = false;
    }
  }

  function editorHref(item: WritingTaskDraft): string {
    const base = item.taskKind === 'task1' || item.taskKind === 'full_t1' ? '/writing/chart/doing' : '/writing/task2/doing';
    return `${base}?id=${encodeURIComponent(item.id)}`;
  }
</script>

<section class="site-page">
  <div class="site-head">
    <div>
      <button class="site-btn sm" style="margin-bottom:8px;" onclick={() => navigate(links.writing)}>
        <ArrowLeft size={14} />{$s.writing}
      </button>
      <h1>{setId && t1?.setName ? t1.setName : $s.fullSetTitle}</h1>
      <p>{$w.fullHint}</p>
    </div>
    {#if setId}<a class="site-btn sm" href="/writing/full"><Plus size={14} />{$s.createFullSet}</a>{/if}
  </div>

  {#if !setId}
    <div class="site-panel">
      <div class="site-grid-2">
        <label class="site-field"><span>Task 1</span>
          <select bind:value={type1} disabled={busy}>
            {#each ['random', ...visuals] as item}<option value={item}>{item}</option>{/each}
          </select>
        </label>
        <label class="site-field"><span>Task 2</span>
          <select bind:value={type2} disabled={busy}>
            {#each ['random', 'opinion', ...essays] as item}<option value={item}>{item.replaceAll('_', ' ')}</option>{/each}
          </select>
        </label>
        <label class="site-field"><span>{$w.name}</span><input bind:value={name} maxlength="120" disabled={busy} /></label>
        <label class="site-field"><span>Task 2 · {$s.topic}</span>
          <select bind:value={topic} disabled={busy}>
            {#each topics as item}<option value={item}>{item}</option>{/each}
          </select>
        </label>
      </div>
      <WritingOptions bind:sample bind:instructions disabled={busy} />
      <button class="site-btn primary" disabled={busy} onclick={createFullSet}>
        <Plus size={14} />{$s.createFullSet}
      </button>
      <WorkflowPipelineBar {meta} />
      {#if failed}<p class="site-alert error" role="alert">{$w.error}</p>{/if}
    </div>
    <div class="site-list">
      {#each ext.writingDrafts.filter((d) => d.taskKind === 'full_t1' && d.id.startsWith('ft1-')) as draft}
        <a class="site-list-row" href={'/writing/full/' + encodeURIComponent(draft.id.slice(4))}>{draft.setName || draft.topic}</a>
      {/each}
    </div>
  {:else}

  <div class="site-grid-2">
    {#each [
      { label: 'Task 1 (20 min · ≥150 words)', item: t1 },
      { label: 'Task 2 (40 min · ≥250 words)', item: t2 },
    ] as slot}
      <article class="site-panel" style="display:grid;gap:12px;">
        <div class="site-row" style="justify-content:space-between;">
          <strong>{slot.label}</strong>
          <span class="site-pill" class:green={Boolean(slot.item?.feedback)}>
            {slot.item?.feedback ? $s.done : slot.item?.response.trim() ? $s.resumeAttempt : $s.pending}
          </span>
        </div>
        {#if slot.item}
          <p class="site-note">{slot.item.prompt}</p>
          <span class="site-note">{countWords(slot.item.response)} {$s.wordCounter}</span>
          <div class="site-row">
            <button class="site-btn primary sm" onclick={() => navigate(editorHref(slot.item!))}>
              <CirclePlay size={13} />{$s.openEditor}
            </button>
            <button class="site-btn sm" onclick={() => navigate(`/writing/correction?id=${encodeURIComponent(slot.item!.id)}`)}>
              <FileCheck2 size={13} />{$s.openCorrection}
            </button>
          </div>
        {:else}
          <div class="site-empty">{$s.noData}</div>
        {/if}
      </article>
    {/each}
  </div>
  {/if}
</section>
