<script lang="ts">
  import { onMount } from 'svelte';
  import { ArrowRight, Check, ChevronRight, Clock3, Flag, Plus, Timer } from '@lucide/svelte';
  import { apiClient } from '../../api';
  import { localeStore } from '../../i18n';
  import { teacherText as t } from '../../i18n/teacher';
  import { navigate } from '../../router';
  import { links } from './navigation';
  import { assess } from './transport';
  import { clockText, createExam, currentPart, finishPart, minutes, sectionOrder, startPart, type Exam } from './exams';
  import type { Attempt, Skill } from './study';
  import Practice from './Practice.svelte';

  let { exams = $bindable(), id, save }: {
    exams: Exam[]; id?: string; save: () => void;
  } = $props();
  let name = $state('');
  let now = $state(Date.now());
  let tab = $state(0);
  let error = $state('');
  let pendingId = $state('');
  let request: AbortController | undefined;
  const exam = $derived(exams.find(item => item.id === id));
  const part = $derived(exam && currentPart(exam));
  const running = $derived(part?.state === 'running');
  const defaultName = $derived($t.examSample + ' ' + String(exams.length + 1).padStart(2, '0'));

  function checkClock() {
    now = Date.now();
    if (exam && running) finishPart(exam, 'tick', now);
    if (!exam) {
      for (const saved of exams) finishPart(saved, 'tick', now);
    }
  }
  onMount(() => {
    checkClock();
    const timer = setInterval(checkClock, 1000);
    document.addEventListener('visibilitychange', checkClock);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', checkClock);
      request?.abort();
    };
  });

  function create() {
    const next = createExam(name.trim() || defaultName);
    exams.unshift(next);
    save();
    navigate('/mock/' + next.id);
  }

  function start() {
    if (!exam) return;
    now = Date.now();
    tab = 0;
    startPart(exam, now);
  }

  function end(action: 'forfeit' | 'submit') {
    if (!exam || !part) return;
    const blank = part.tasks.some(task => !task.response.trim());
    const message = action === 'forfeit' ? $t.forfeitConfirm : (blank ? $t.missing : '') + $t.submitConfirm;
    if (!confirm(message)) return;
    finishPart(exam, action);
    tab = 0;
  }

  async function review(task: Attempt, skill: Skill) {
    if (pendingId || task.feedback || !task.response.trim()) return;
    pendingId = task.id;
    error = '';
    request = new AbortController();
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(60000)]);
    try {
      const feedback = await assess(skill, task.exercise, task.response, apiClient.getCsrfToken(), signal);
      signal.throwIfAborted();
      task.feedback = feedback;
    } catch {
      if (!request.signal.aborted) error = task.id;
    } finally {
      pendingId = '';
    }
  }
</script>

<section class="study-page mock-page">
  {#if !id}
    <h1>{$t.mock}</h1>
    <form onsubmit={event => { event.preventDefault(); create(); }}>
      <div class="heading"><Timer />{$t.examSample}</div>
      <p>{$t.examInfo}</p>
      <div class="durations">
        {#each sectionOrder as skill}
          <div>{$t[skill]}<strong>{minutes[skill] ? minutes[skill] + ' ' + $t.minutes : $t.unlimited}</strong></div>
        {/each}
      </div>
      <label for="exam-name">{$t.examName}</label>
      <div class="study-row">
        <input id="exam-name" maxlength="64" bind:value={name} placeholder={defaultName} />
        <button class="solid"><Plus />{$t.startExam}</button>
      </div>
      <small>{$t.local} · {$t.localTimer}</small>
    </form>
    {#if exams.length}
      <h2>{$t.examHistory}</h2>
      {#each exams as saved (saved.id)}
        {@const next = currentPart(saved)}
        <a class="entry" href={'/mock/' + saved.id}>
          <div><b>{saved.name}</b><small>{new Date(saved.created).toLocaleString($localeStore)}</small></div>
          <span>{next ? $t[next.skill] + ' · ' + $t[next.state] : $t.report}</span><ChevronRight />
        </a>
      {/each}
    {/if}
  {:else if !exam}
    <h1>{$t.noExam}</h1><a class="stroke" href={links.mock}>{$t.mock}</a>
  {:else}
    <div class="exam-title">
      <a href={links.mock}>{$t.mock}</a><ChevronRight /><span>{exam.name}</span>
    </div>
    {#if running && part}
      <div class="time">
        <strong>{$t[part.skill]}</strong>
        <span><Clock3 />{part.deadline ? clockText(part.deadline - now) : $t.unlimited}</span>
      </div>
      <small>{part.skill === 'writing' ? $t.shareTime : $t.localTimer} · {$t.warningTime}</small>
      {#if part.tasks.length > 1}
        <div class="study-row">
          {#each part.tasks as task, index}
            <button class={tab === index ? 'solid' : 'stroke'} aria-pressed={tab === index} onclick={() => tab = index}>
              Task {index + 1}{#if task.response.trim()}<Check />{/if}
            </button>
          {/each}
        </div>
      {/if}
      {#each part.tasks as task, i (task.id)}
        {#if tab === i}
          <Practice skill={part.skill} bind:attempt={part.tasks[i]!} exam />
        {/if}
      {/each}
      <div class="finish">
        <button class="stroke" onclick={() => end('forfeit')}><Flag />{$t.exitPart}</button>
        <button class="solid" onclick={() => end('submit')}>{$t.turnIn}<ArrowRight /></button>
      </div>
    {:else}
      <h1>{part ? $t.progress : $t.report}<small>{part ? exam.parts.indexOf(part) : 4} / 4</small></h1>
      {#each exam.parts as section, index (section.skill)}
        <div class="entry">
          <span class="step">{index + 1}</span>
          <div><b>{$t[section.skill]}</b>
            <small>{minutes[section.skill] ? minutes[section.skill] + ' ' + $t.minutes : $t.unlimited}</small>
          </div>
          {#if section === part}
            <button class="solid" onclick={start}>{$t.startPart}<ArrowRight /></button>
          {:else}
            <span>{section.state === 'ready' ? $t.locked : $t[section.state]}</span>
          {/if}
        </div>
      {/each}
      {#if part}
        <p class="muted">{$t.examInfo} {$t.shareTime}</p>
      {:else}
        <p class="muted">{$t.noFeedback}</p>
        {#each exam.parts as section}
          <h2>{$t[section.skill]}</h2>
          {#if section.state === 'forfeited'}
            <p>{$t.forfeited}</p>
          {:else}
            {#each section.tasks as task, index (task.id)}
              {@const exercise = task.exercise}
              <article>
                {#if section.skill === 'writing'}<b>Task {index + 1}</b>{/if}
                {#if exercise.passage}<p class="muted">{exercise.passage}</p>{/if}
                <p>{exercise.prompt}</p>
                {#if exercise.table}
                  {#each exercise.table as row}<div>{row.join(' · ')}</div>{/each}
                {/if}
                <b>{$t.yourAnswer}</b>
                <p class="text-body">{task.response ? exercise.choices?.[Number(task.response)] ?? task.response : $t.unanswered}</p>
                {#if exercise.choices && exercise.correct !== undefined}
                  <b>{$t.reference} · {exercise.choices[exercise.correct]}</b>
                  <p>{exercise.explanation}</p>
                {:else if task.feedback}
                  <b>{$t.feedback}</b><p class="text-body">{task.feedback}</p>
                {:else if task.response.trim()}
                  <button class="stroke" disabled={!!pendingId} onclick={() => review(task, section.skill)}>
                    {pendingId === task.id ? $t.pending : $t.assess} · Workflow
                  </button>
                  {#if error === task.id}<p role="alert" class="warning">{$t.workflowError}</p>{/if}
                {/if}
              </article>
            {/each}
          {/if}
        {/each}
        <a class="stroke" href={links.mock}><Plus />{$t.newExam}</a>
      {/if}
    {/if}
  {/if}
</section>

<style>
  h2 { font-size: 19px; font-weight: 650; margin: 26px 0 12px; }
  form { border: 1px solid var(--line); padding: clamp(16px, 4vw, 30px); border-radius: 18px; }
  .heading, .finish, .entry, .time, .time span, .exam-title { display: flex; align-items: center; gap: 10px; }
  .heading { font-size: 19px; font-weight: 650; color: var(--blue); }
  p { margin: 12px 0 18px; line-height: 1.8; }
  small { color: var(--sub); display: block; }
  .durations { display: grid; grid-template-columns: repeat(4, 1fr); padding: 20px; margin-bottom: 24px; background: #f4f7fc; border-radius: 12px; gap: 14px; }
  .durations strong { display: block; }
  .exam-title { color: var(--sub); margin-bottom: 20px; }
  .exam-title a { flex: none; color: var(--blue); }
  .entry, .finish { border-top: 1px solid var(--line); padding: 16px 0; }
  .entry div { flex: 1; }
  .entry span { font-size: 14px; color: var(--sub); }
  .step { padding: 5px 11px; background: #f3f5f8; border-radius: 10px; }
  .time { font-size: 22px; justify-content: space-between; font-variant-numeric: tabular-nums; }
  .time span { color: var(--blue); }
  .finish { margin-top: 24px; justify-content: space-between; }
  article { border: 1px solid var(--line); border-radius: 14px; padding: 17px; margin-bottom: 18px; }
  @media (max-width: 550px) {
    .durations { grid-template-columns: 1fr 1fr; }
    .entry { gap: 6px; flex-wrap: wrap; }
    .entry span { max-width: 45%; }
  }
</style>
