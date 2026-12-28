<script lang="ts">
  import { Plus, Star, Trash2, WandSparkles } from '@lucide/svelte';
  import { apiClient } from '../../api';
  import { siteText as s } from '../../i18n/site';
  import { countWords } from '../../site/storage';
  import { runAssessWorkflow, runGenerateExerciseWorkflow } from '../../site/workflows';
  import ChartSvg from '../../components/site/ChartSvg.svelte';
  import WorkflowPipelineBar from '../../components/site/WorkflowPipelineBar.svelte';
  import type {
    ExtendedSiteState, WorkflowRunMeta, WritingTask1Type, WritingTask2Type, WritingTaskDraft,
  } from '../../site/types';

  let { ext = $bindable() }: { ext: ExtendedSiteState } = $props();

  const t1Types: WritingTask1Type[] = ['line', 'bar', 'pie', 'horizontal', 'table', 'mixed', 'map', 'flowchart', 'random'];
  const t2Types: WritingTask2Type[] = ['opinion_agree', 'opinion_discuss', 'opinion_advantages', 'report', 'mixed', 'innovation', 'random'];
  const t2Topics = ['all', 'education', 'technology', 'culture', 'urbanization', 'government', 'environment', 'media', 'society', 'abstract'];

  let tab = $state<'task1' | 'task2' | 'full' | 'drill' | 'chat' | 'lessons'>('task1');
  let drillIndex = $state(0);
  let drillAnswer = $state('');
  let drillRecords = $state<{ prompt: string; answer: string }[]>([]);
  const drillPrompts = [
    'Some people argue that university education should be free for all students. State your thesis and two supporting reasons in 60–100 words.',
    'Should cities ban private cars from central shopping streets? Write a balanced topic sentence and one concrete counter-argument.',
    'Is remote work more likely to strengthen or weaken local neighbourhood economies? Give one cause-and-effect chain.',
  ];
  let chartType = $state<WritingTask1Type>('line');
  let essayType = $state<WritingTask2Type>('opinion_agree');
  let topic = $state('environment');
  let selectedDraftId = $state('');
  let wfMeta = $state<WorkflowRunMeta | null>(null);
  let busy = $state(false);
  let errorMsg = $state('');

  const filteredDrafts = $derived.by(() => {
    if (tab === 'task1') return ext.writingDrafts.filter((d) => d.taskKind === 'task1');
    if (tab === 'task2') return ext.writingDrafts.filter((d) => d.taskKind === 'task2');
    if (tab === 'full') return ext.writingDrafts.filter((d) => d.taskKind === 'full_t1' || d.taskKind === 'full_t2');
    if (tab === 'chat') return ext.writingDrafts.filter((d) => d.taskKind === 'chat' || d.taskKind === 'opinion_drill');
    return [];
  });
  const activeDraft = $derived(
    filteredDrafts.find((d) => d.id === selectedDraftId) ?? filteredDrafts[0] ?? null,
  );
  const words = $derived(activeDraft ? countWords(activeDraft.response) : 0);

  function createDraft(kind: WritingTaskDraft['taskKind']) {
    const isT1 = kind === 'task1' || kind === 'full_t1';
    const draft: WritingTaskDraft = {
      id: crypto.randomUUID(),
      taskKind: kind,
      subType: isT1 ? chartType : essayType,
      topic,
      prompt: isT1
        ? `Summarise the key features of this ${chartType} task about ${topic}. Write at least 150 words.`
        : `Write an IELTS Task 2 essay (${essayType.replaceAll('_', ' ')}) on ${topic}. Write at least 250 words.`,
      chartLabels: isT1 ? ['2015', '2020', '2025'] : undefined,
      chartSeries: isT1 && ['line', 'bar', 'pie', 'horizontal'].includes(chartType)
        ? [{ label: 'Group A', values: [42, 55, 68] }, { label: 'Group B', values: [58, 45, 32] }]
        : undefined,
      flowchartSteps: chartType === 'flowchart' ? ['Collect raw input', 'Clean & sort', 'Thermal process', 'Quality check', 'Package'] : undefined,
      response: '',
      updatedAt: Date.now(),
      submittedAt: null,
      feedback: '',
      source: 'local',
    };
    ext.writingDrafts.unshift(draft);
    selectedDraftId = draft.id;
  }

  function createFullSet() {
    createDraft('full_t2');
    createDraft('full_t1');
  }

  async function assessActive() {
    if (!activeDraft || busy || !activeDraft.response.trim()) return;
    busy = true;
    errorMsg = '';
    const controller = new AbortController();
    const res = await runAssessWorkflow(
      'writing',
      { prompt: activeDraft.prompt, table: activeDraft.table },
      activeDraft.response,
      apiClient.getCsrfToken(),
      controller.signal,
      (m) => (wfMeta = m),
      ext.aiRetryLimit,
    );
    busy = false;
    if (res.ok && res.data) {
      activeDraft.feedback = res.data;
      activeDraft.submittedAt = Date.now();
    } else {
      errorMsg = $s.wfUnavailable;
    }
  }

  async function generateLesson() {
    if (busy) return;
    busy = true;
    errorMsg = '';
    const controller = new AbortController();
    const res = await runGenerateExerciseWorkflow(
      'writing',
      `lesson:${essayType}:${topic}`,
      { mode: 'ai_teacher', essayType, topic },
      apiClient.getCsrfToken(),
      controller.signal,
      (m) => (wfMeta = m),
      ext.aiRetryLimit,
    );
    busy = false;
    if (res.ok && res.data) {
      ext.writingLessons.unshift({
        id: crypto.randomUUID(),
        kind: 'task2',
        title: `${topic} · ${essayType}`,
        subType: essayType,
        outline: [res.data.prompt],
        keyVocabulary: [],
        sampleParagraph: res.data.passage ?? '',
        favorite: false,
        createdAt: Date.now(),
        source: 'workflow',
      });
    } else {
      errorMsg = $s.wfUnavailable;
    }
  }
</script>

<section class="site-page">
  <div class="site-head">
    <div>
      <h1>{$s.writing}</h1>
      <p>{$s.writingSubtitle}</p>
    </div>
    <span class="site-pill blue">{$s.workflowTag}</span>
  </div>

  <div class="site-tabs">
    <button class="site-tab" aria-pressed={tab === 'task1'} onclick={() => { tab = 'task1'; selectedDraftId = ''; }}>{$s.tabTask1}</button>
    <button class="site-tab" aria-pressed={tab === 'task2'} onclick={() => { tab = 'task2'; selectedDraftId = ''; }}>{$s.tabTask2}</button>
    <button class="site-tab" aria-pressed={tab === 'full'} onclick={() => { tab = 'full'; selectedDraftId = ''; }}>{$s.tabFullSet}</button>
    <button class="site-tab" aria-pressed={tab === 'drill'} onclick={() => { tab = 'drill'; }}>Opinion Drill</button>
    <button class="site-tab" aria-pressed={tab === 'chat'} onclick={() => { tab = 'chat'; selectedDraftId = ''; }}>{$s.tabChat}</button>
    <button class="site-tab" aria-pressed={tab === 'lessons'} onclick={() => (tab = 'lessons')}>{$s.tabLessons}</button>
  </div>

  {#if errorMsg}<div class="site-alert error" role="alert">{errorMsg}</div>{/if}
  <WorkflowPipelineBar meta={wfMeta} />

  {#if tab === 'drill'}
    <div class="site-panel" style="display:grid;gap:12px;">
      <div class="site-row" style="justify-content:space-between;">
        <strong>Opinion Drill · {Math.min(drillIndex + 1, drillPrompts.length)} / {drillPrompts.length}</strong>
        <span class="site-pill blue">{drillRecords.length} saved</span>
      </div>
      {#if drillIndex < drillPrompts.length}
        <p style="font-size:15px;line-height:1.7;">{drillPrompts[drillIndex]}</p>
        <textarea class="editor" rows="5" bind:value={drillAnswer} placeholder="Write your concise thesis and supporting idea..."></textarea>
        <div class="site-row">
          <button class="site-btn primary sm" disabled={!drillAnswer.trim()} onclick={() => {
            drillRecords.push({ prompt: drillPrompts[drillIndex]!, answer: drillAnswer.trim() });
            drillAnswer = '';
            drillIndex += 1;
          }}>Save &amp; Next</button>
          <span class="site-note">{countWords(drillAnswer)} {$s.wordCounter}</span>
        </div>
      {:else}
        <div class="site-list">
          {#each drillRecords as rec, ri}
            <div class="site-list-row" style="display:grid;gap:4px;">
              <strong>#{ri + 1} · {rec.prompt}</strong>
              <p class="site-note" style="white-space:pre-wrap;">{rec.answer}</p>
            </div>
          {/each}
        </div>
        <div>
          <button class="site-btn sm" onclick={() => { drillIndex = 0; drillRecords = []; drillAnswer = ''; }}>Restart Drill</button>
        </div>
      {/if}
    </div>
  {:else if tab === 'lessons'}
    <div class="site-alert info">{$s.lessonScopeNote}</div>
    <div class="site-row" style="margin-bottom: 14px;">
      <select class="sel" bind:value={essayType}>{#each t2Types as t}<option value={t}>{t.replaceAll('_', ' ')}</option>{/each}</select>
      <select class="sel" bind:value={topic}>{#each t2Topics as tp}<option value={tp}>{tp}</option>{/each}</select>
      <button class="site-btn primary sm" disabled={busy} onclick={generateLesson}><WandSparkles size={14} />{$s.generateLesson}</button>
    </div>
    <div class="site-list">
      {#each ext.writingLessons as lesson (lesson.id)}
        <article class="site-panel" style="margin-bottom:12px;display:grid;gap:10px;">
          <div class="site-row" style="justify-content:space-between;">
            <strong>{lesson.title}</strong>
            <button class="site-btn sm" onclick={() => (lesson.favorite = !lesson.favorite)}>
              <Star size={13} fill={lesson.favorite ? '#d97706' : 'none'} color={lesson.favorite ? '#d97706' : 'currentColor'} />
            </button>
          </div>
          <div><strong style="font-size:13px;">{$s.outline}</strong>
            <ol style="padding-left:18px;list-style:decimal;font-size:13.5px;margin-top:4px;">
              {#each lesson.outline as step}<li>{step}</li>{/each}
            </ol>
          </div>
          {#if lesson.keyVocabulary.length}
            <div class="site-row">{#each lesson.keyVocabulary as kv}<span class="site-pill blue">{kv.term} — {kv.note}</span>{/each}</div>
          {/if}
          {#if lesson.sampleParagraph}<p class="sample-p">{lesson.sampleParagraph}</p>{/if}
        </article>
      {/each}
    </div>
  {:else}
    <div class="site-row" style="margin-bottom: 14px;">
      {#if tab === 'task1'}
        <select class="sel" aria-label={$s.chartType} bind:value={chartType}>{#each t1Types as ct}<option value={ct}>{ct}</option>{/each}</select>
        <button class="site-btn primary sm" onclick={() => createDraft('task1')}><Plus size={14} />{$s.createDraft}</button>
      {:else if tab === 'task2'}
        <select class="sel" aria-label={$s.essayType} bind:value={essayType}>{#each t2Types as et}<option value={et}>{et.replaceAll('_', ' ')}</option>{/each}</select>
        <select class="sel" aria-label={$s.topic} bind:value={topic}>{#each t2Topics as tp}<option value={tp}>{tp}</option>{/each}</select>
        <button class="site-btn primary sm" onclick={() => createDraft('task2')}><Plus size={14} />{$s.createDraft}</button>
      {:else if tab === 'full'}
        <button class="site-btn primary sm" onclick={createFullSet}><Plus size={14} />{$s.tabFullSet}</button>
      {:else}
        <button class="site-btn primary sm" onclick={() => createDraft('chat')}><Plus size={14} />{$s.createDraft}</button>
      {/if}
    </div>

    <div class="layout-2">
      <div class="site-list">
        {#each filteredDrafts as d (d.id)}
          <button class="draft-item" class:selected={activeDraft?.id === d.id} onclick={() => (selectedDraftId = d.id)}>
            <strong>{d.topic || d.subType}</strong>
            <small>{d.subType} · {countWords(d.response)} {$s.wordCounter}</small>
          </button>
        {:else}
          <div class="site-empty">{$s.noData}</div>
        {/each}
      </div>

      {#if activeDraft}
        <div class="site-panel" style="display:grid;gap:12px;">
          <div class="site-row" style="justify-content:space-between;">
            <span class="site-pill blue">{activeDraft.taskKind} · {activeDraft.subType}</span>
            <button class="site-btn danger sm" aria-label={$s.delete} onclick={() => {
              if (!confirm($s.confirmDelete)) return;
              ext.writingDrafts = ext.writingDrafts.filter((x) => x.id !== activeDraft.id);
              selectedDraftId = '';
            }}><Trash2 size={13} /></button>
          </div>
          <p style="font-size:14.5px;line-height:1.7;">{activeDraft.prompt}</p>
          {#if activeDraft.subType === 'map'}
            <ChartSvg type="map" labels={[]} series={[]} />
          {:else if activeDraft.chartLabels && activeDraft.chartSeries}
            <ChartSvg type={activeDraft.subType} labels={activeDraft.chartLabels} series={activeDraft.chartSeries} />
          {/if}
          {#if activeDraft.flowchartSteps}
            <div class="site-row">{#each activeDraft.flowchartSteps as step, idx}<span class="site-pill blue">{idx + 1}. {step}</span>{/each}</div>
          {/if}
          {#if activeDraft.table}
            <div class="site-table-wrap">
              <table class="site-table">
                <tbody>
                  {#each activeDraft.table as row, ri}
                    <tr>{#each row as cell}{#if ri === 0}<th>{cell}</th>{:else}<td>{cell}</td>{/if}{/each}</tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {/if}
          <textarea class="editor" rows="10" bind:value={activeDraft.response} oninput={() => { activeDraft.updatedAt = Date.now(); }} placeholder="Write your essay here..."></textarea>
          <div class="site-row" style="justify-content:space-between;">
            <span class="site-note">{words} {$s.wordCounter} · {activeDraft.taskKind.includes('t1') || activeDraft.taskKind === 'task1' ? $s.minWords150 : $s.minWords250}</span>
            <div class="site-row">
              <a class="site-btn sm" href="/writing/full">Full Set Hub</a>
              <a class="site-btn sm" href={`/writing/correction?id=${encodeURIComponent(activeDraft.id)}`}>Correction Page</a>
              <button class="site-btn primary sm" disabled={busy || !activeDraft.response.trim()} onclick={assessActive}>{$s.requestAssess}</button>
            </div>
          </div>
          {#if activeDraft.feedback}
            <div class="site-alert info" style="white-space:pre-wrap;">{activeDraft.feedback}</div>
          {/if}
        </div>
      {/if}
    </div>
  {/if}
</section>

<style>
  .sel { border: 1px solid #d9dce2; border-radius: 8px; padding: 6px 10px; font-size: 13.5px; background: #fff; }
  .layout-2 { display: grid; grid-template-columns: 230px minmax(0, 1fr); gap: 16px; align-items: start; }
  .draft-item { display: grid; gap: 4px; text-align: left; padding: 10px 12px; border: 1px solid #e7e8eb; border-radius: 9px; margin-bottom: 8px; background: #fff; }
  .draft-item.selected { border-color: #2563d9; background: #f4f8ff; }
  .draft-item small { color: #667085; font-size: 12px; }
  .editor { border: 1px solid #d9dce2; border-radius: 9px; padding: 10px 12px; font-size: 14.5px; line-height: 1.75; width: 100%; resize: vertical; }
  .sample-p { background: #f5f8ff; border-left: 3px solid #2563d9; padding: 10px 12px; border-radius: 0 8px 8px 0; font-size: 13.5px; line-height: 1.7; }
  @media (max-width: 760px) { .layout-2 { grid-template-columns: 1fr; } }
</style>
