<script lang="ts">
  import { onDestroy } from 'svelte';
  import { apiClient } from '../../../api';
  import { teacherText as t } from '../../../i18n/teacher';
  import { examText as m } from '../../../i18n/SpeakingMock';
  import { routeStore } from '../../../router';
  import { runAssessWorkflow } from '../../../site/workflows';
  import { assessEssay } from '../../../site/writingWorkflow';
  import type { WorkflowRunMeta } from '../../../site/types';
  import type { Exam } from '../../teacher/exams';
  import type { Attempt } from '../../teacher/study';
  import WorkflowPipelineBar from '../../../components/site/WorkflowPipelineBar.svelte';
  import MockPaperView from './MockPaperView.svelte';
  import SpeakingFeedback from './SpeakingFeedback.svelte';
  import { assessOral, assessmentInput } from './SpeakingSession';
  import WritingReport from './WritingReport.svelte';
  import WritingVisual from './WritingVisual.svelte';

  let { exam = $bindable(), maxRetries }: { exam: Exam; maxRetries: number } = $props();
  const section = $derived(exam.parts.find((part) => part.skill === $routeStore.query.skill) ?? exam.parts[0]);
  let error = $state('');
  let pendingId = $state('');
  let request: AbortController | undefined;
  let wfMeta = $state<WorkflowRunMeta | null>(null);
  onDestroy(() => request?.abort());

  async function review(task?: Attempt, index = 0) {
    if (!section || pendingId) return;
    const oral = section.oral;
    if (!task && !oral) return;
    if (task && (task.feedback || !task.response.trim())) return;
    const id = task?.id ?? oral!.id;
    pendingId = id;
    error = '';
    const draft = section.drafts?.[index];
    request = new AbortController();
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(90000)]);
    const csrfToken = apiClient.getCsrfToken();
    const onUpdate = (meta: WorkflowRunMeta) => wfMeta = meta;
    try {
      let result;
      if (!task && oral) {
        const { prompt, answer } = assessmentInput(oral);
        result = await assessOral(prompt, answer, csrfToken, signal, onUpdate, maxRetries);
      } else if (!task) {
        return;
      } else if (draft) {
        result = await assessEssay({ ...draft, response: task.response }, { signal, csrfToken, onUpdate, maxRetries });
      } else if (section.skill === 'speaking') {
        result = await assessOral(task.exercise.prompt, task.response, csrfToken, signal, onUpdate, maxRetries);
      } else {
        result = await runAssessWorkflow(section.skill, task.exercise, task.response, csrfToken, signal, onUpdate, maxRetries);
      }
      signal.throwIfAborted();
      if (!result.ok || !result.data) error = id;
      else if (task) task.feedback = result.data;
      else if (oral) oral.feedback = result.data;
    } catch {
      if (!request.signal.aborted) error = id;
    } finally {
      pendingId = '';
    }
  }
</script>

<nav class="site-row">
  {#each exam.parts as part}
    <a class="site-btn sm" class:primary={part === section} href={'/mock/' + encodeURIComponent(exam.id) + '/analysis?skill=' + part.skill}>{$t[part.skill]}</a>
  {/each}
</nav>
{#if section}
  {#key section.skill}
    {#if section.state === 'forfeited'}
      <p class="site-empty">{$t.forfeited}</p>
    {:else if section.paper}
      <MockPaperView part={section} analysis />
    {:else}
      <WorkflowPipelineBar meta={wfMeta} />
      {#if section.skill === 'speaking'}<p class="site-note">{$m.textReview}</p>{/if}
      {#if section.oral}
        <article class="site-panel">
          {#if section.oral.feedback}
            <SpeakingFeedback feedback={section.oral.feedback} />
          {:else if section.tasks.some((task) => task.response.trim())}
            <button class="site-btn primary sm" disabled={Boolean(pendingId)} onclick={() => review()}>
              {$m.full} · {pendingId === section.oral.id ? $t.pending : $t.assess}
            </button>
            {#if error === section.oral.id}<p role="alert" class="site-alert error">{$m.failure}</p>{/if}
          {:else}
            <p>{$m.noAnswer}</p>
          {/if}
        </article>
      {/if}
      {#each section.tasks as task, index (task.id)}
        {@const exercise = task.exercise}
        {@const draft = section.drafts?.[index]}
        <article class="site-panel">
          <strong>{section.skill === 'writing' ? $m.task : $m.question} {index + 1}</strong>
          {#if draft && task.feedback}
            <WritingReport draft={{ ...draft, response: task.response, feedback: task.feedback }} analysis />
          {:else}
            {#if draft}<WritingVisual {draft} />{/if}
            {#if exercise.passage}<p>{exercise.passage}</p>{/if}
            <p>{exercise.prompt}</p>
            <p><strong>{$t.yourAnswer}</strong> · {task.response ? exercise.choices?.[Number(task.response)] ?? task.response : $t.unanswered}</p>
            {#if exercise.choices && exercise.correct !== undefined}
              <p><strong>{$t.reference}</strong> · {exercise.choices[exercise.correct]} · {exercise.explanation}</p>
            {:else if task.feedback && section.skill === 'speaking'}
              <SpeakingFeedback feedback={task.feedback} />
            {:else if task.feedback}
              <p class="site-alert info">{task.feedback}</p>
            {:else if task.response.trim()}
              <button class="site-btn sm" disabled={Boolean(pendingId)} onclick={() => review(task, index)}>
                {pendingId === task.id ? $t.pending : $t.assess + ' · Workflow'}
              </button>
              {#if error === task.id}<p role="alert" class="site-alert error">{$m.failure}</p>{/if}
            {/if}
          {/if}
        </article>
      {/each}
    {/if}
  {/key}
{/if}

<style>
  nav { margin-bottom: 12px; }
  article { margin-block: 12px; display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
  p { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 14px; line-height: 1.75; }
  button { justify-self: start; }
</style>
