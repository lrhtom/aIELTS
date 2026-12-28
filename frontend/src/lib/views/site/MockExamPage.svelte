<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { ArrowLeft, ArrowRight, ChevronRight, Plus, Timer } from '@lucide/svelte';
  import { localeStore } from '../../i18n';
  import { teacherText as t } from '../../i18n/teacher';
  import { siteText as s } from '../../i18n/site';
  import { navigate, routeStore } from '../../router';
  import { links } from '../../site/navigation';
  import MockDoingPage from './pages/MockDoingPage.svelte';
  import MockResultPage from './pages/MockResultPage.svelte';
  import { apiClient } from '../../api';
  import { examText as m } from '../../i18n/SpeakingMock';
  import { loadTopics, type Topic } from '../../site/catalog';
  import type { DifficultyBand, ExtendedSiteState, WorkflowRunMeta, WritingTask1Type, WritingTask2Type } from '../../site/types';
  import { essays, visuals, topics as writingTopics } from '../../site/writingWorkflow';
  import WorkflowPipelineBar from '../../components/site/WorkflowPipelineBar.svelte';
  import { makeExam } from './pages/MockPaper';
  import { currentPart, finishPart, minutes, sectionOrder, startPart, type Exam } from '../teacher/exams';

  let { exams = $bindable(), ext, id, save }: {
    exams: Exam[]; ext: ExtendedSiteState; id?: string; save: () => void;
  } = $props();

  type ConfigStep = 'listening' | 'reading' | 'writing' | 'speaking' | 'overview';
  const steps: ConfigStep[] = ['listening', 'reading', 'writing', 'speaking', 'overview'];
  const difficulties = ['6.0', '6.5', '7.0', '7.5', '8.0', '8.5'];
  const listeningScenarios: Record<1 | 2 | 3 | 4, string[]> = {
    1: ['random', 'accommodation', 'job_enquiry', 'gym_signup', 'library_signup'],
    2: ['random', 'museum_tour', 'campus_orientation', 'park_intro'],
    3: ['random', 'tutorial_discussion', 'group_project', 'thesis_meeting'],
    4: ['random', 'history_lecture', 'science_lecture', 'business_lecture'],
  };

  let step = $state<ConfigStep>('overview');
  let difficulty = $state<DifficultyBand>('7.0');
  let absurdMode = $state(false);
  let scenarios = $state<Record<1 | 2 | 3 | 4, string>>({ 1: 'random', 2: 'random', 3: 'random', 4: 'random' });
  let readingTopic = $state('random');
  let task1Type = $state<WritingTask1Type>('random');
  let task2Type = $state<WritingTask2Type>('opinion_agree');
  let task2Topic = $state('environment');
  let name = $state('');

  let topicId = $state(0);
  let topics = $state.raw<Topic[]>([]);
  let showSubtitles = $state(true);
  let wfMeta = $state<WorkflowRunMeta | null>(null);
  let busy = $state(false);
  let error = $state('');
  let request: AbortController | undefined;
  let now = $state(Date.now());
  const exam = $derived(exams.find((item) => item.id === id));
  const part = $derived(exam && currentPart(exam));
  const running = $derived(part?.state === 'running');
  const route = $derived($routeStore.path);
  const url = $derived('/mock/' + encodeURIComponent(id ?? ''));
  const analysis = $derived(!part && route === url + '/analysis');
  const destination = $derived(!part ? url + (analysis ? '/analysis' : '/result') : running ? url + '/doing' : url);

  // Read the saved exam state before opening a deep link or returning via history.
  function openCurrentPage() {
    if (!exam || route === destination) return;
    save();
    navigate(destination, true);
  }
  const defaultName = $derived(`${$t.mock} ${String(exams.length + 1).padStart(2, '0')}`);

  function checkClock() {
    now = Date.now();
    if (exam && running) finishPart(exam, 'tick', now);
    openCurrentPage();
    if (!exam) {
      for (const saved of exams) {
        const section = currentPart(saved);
        if (section?.state !== 'running' || !section.deadline || section.deadline > now) continue;
        finishPart(saved, 'tick', now);
        save();
      }
    }
  }

  onMount(() => {
    if (!id) loadTopics().then((all) => topics = all.filter((topic) => topic.part === 2))
      .catch(() => error = $s.loadFailed);
    checkClock();
    const timer = setInterval(checkClock, 1000);
    document.addEventListener('visibilitychange', checkClock);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', checkClock);
    };
  });

  onDestroy(() => request?.abort());

  async function create(workflow: boolean) {
    if (busy) return;
    busy = true;
    error = '';
    wfMeta = null;
    request = new AbortController();
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(300000)]);
    const settings = workflow ? {
      signal,
      csrfToken: apiClient.getCsrfToken(),
      onUpdate: (meta: WorkflowRunMeta) => { wfMeta = meta; },
      maxRetries: ext.aiRetryLimit,
    } : null;
    try {
      const next = await makeExam(name.trim() || defaultName, ext, {
        difficulty, absurdMode, scenarios: $state.snapshot(scenarios), readingTopic,
        task1Type, task2Type, task2Topic, topicId, showSubtitles,
      }, settings);
      signal.throwIfAborted();
      exams.unshift(next);
      save();
      navigate('/mock/' + next.id);
    } catch {
      if (!request.signal.aborted) error = workflow ? $m.failure : $s.loadFailed;
    } finally {
      busy = false;
    }
  }

  function start() {
    if (!exam) return;
    now = Date.now();
    startPart(exam, now);
    openCurrentPage();
  }

  function end(action: 'forfeit' | 'submit') {
    if (!exam || !part) return;
    if (action === 'submit' && part.oral?.transcriptNotes.trim()) return;
    const blank = part.tasks.some((task) => !task.response.trim());
    const message = action === 'forfeit' ? $t.forfeitConfirm : (blank ? $t.missing : '') + $t.submitConfirm;
    if (!confirm(message)) return;
    finishPart(exam, action);
    openCurrentPage();
  }
</script>

<section class="site-page">
  {#if !id}
    <div class="site-head">
      <div>
        <a class="site-btn sm" href={links.hub}><ArrowLeft size={14} />{$s.hub}</a>
        <h1>{$t.mock}</h1>
        <p>{$s.mockSubtitle}</p>
      </div>
      <span class="site-pill blue">{difficulty}</span>
    </div>

    <div class="config-layout">
    <nav class="site-tabs" aria-label={$t.mock}>
      {#each steps as st, i}
        <button class="site-tab" aria-pressed={step === st} onclick={() => (step = st)}>
          {i + 1}. {st === 'overview' ? $s.stepOverview : $s[st]}
        </button>
      {/each}
    </nav>
    <div class="config-fields">
    {#if error}<p class="site-alert error" role="alert">{error}</p>{/if}
    <WorkflowPipelineBar meta={wfMeta} />
    {#if busy}
      <div class="site-row" role="status">
        {$m.generated}…
        <button class="site-btn sm" onclick={() => request?.abort()}>{$s.cancel}</button>
      </div>
    {/if}
    <fieldset class="site-panel" disabled={busy} style="display:grid;gap:16px;margin-bottom:20px;min-width:0;">
      {#if step === 'listening'}
        <div class="site-grid-2">
          <label class="site-field"><span>Section 1</span><select bind:value={scenarios[1]}>{#each listeningScenarios[1] as opt}<option value={opt}>{opt}</option>{/each}</select></label>
          <label class="site-field"><span>Section 2</span><select bind:value={scenarios[2]}>{#each listeningScenarios[2] as opt}<option value={opt}>{opt}</option>{/each}</select></label>
          <label class="site-field"><span>Section 3</span><select bind:value={scenarios[3]}>{#each listeningScenarios[3] as opt}<option value={opt}>{opt}</option>{/each}</select></label>
          <label class="site-field"><span>Section 4</span><select bind:value={scenarios[4]}>{#each listeningScenarios[4] as opt}<option value={opt}>{opt}</option>{/each}</select></label>
        </div>
      {:else if step === 'reading'}
        <label class="site-field" style="max-width:300px;"><span>{$s.topic}</span>
          <select bind:value={readingTopic}>
            {#each ['random', 'environment', 'education', 'technology', 'science', 'history'] as tp}<option value={tp}>{tp}</option>{/each}
          </select>
        </label>
      {:else if step === 'writing'}
        <div class="site-grid-3">
          <label class="site-field"><span>Task 1</span><select bind:value={task1Type}>{#each ['random', ...visuals] as k}<option value={k}>{k}</option>{/each}</select></label>
          <label class="site-field"><span>Task 2</span><select bind:value={task2Type}>{#each [...essays, 'random'] as k}<option value={k}>{k}</option>{/each}</select></label>
          <label class="site-field"><span>{$s.topic}</span><select bind:value={task2Topic}>{#each writingTopics as tp}<option value={tp}>{tp}</option>{/each}</select></label>
        </div>
      {:else if step === 'speaking'}
        <p class="site-note">{$m.oral} {$t.recordingHint}</p>
        <label class="site-field">
          <span>{$s.topicBank} · Part 2</span>
          <select bind:value={topicId}>
            <option value={0}>{$s.randomTopic}</option>
            {#each topics as topic (topic.id)}<option value={topic.id}>{topic.category} · {topic.title}</option>{/each}
          </select>
        </label>
        <label class="site-row"><input type="checkbox" bind:checked={showSubtitles} />{$s.showSubtitles}</label>
      {:else}
        <div class="site-grid-4">
          {#each sectionOrder as skill}
            <div style="background:#f5f8fd;border-radius:10px;padding:12px;">
              <div class="site-note">{$t[skill]}</div>
              <strong>{minutes[skill] ? `${minutes[skill]} ${$t.minutes}` : $t.unlimited}</strong>
            </div>
          {/each}
        </div>
        <div class="site-grid-2">
          <label class="site-field"><span>{$s.difficulty}</span><select bind:value={difficulty}>{#each difficulties as d}<option value={d}>{d}</option>{/each}</select></label>
          <label class="site-field"><span>{$s.examName}</span><input maxlength="64" bind:value={name} placeholder={defaultName} /></label>
        </div>
        <label class="site-row" style="font-size:13.5px;"><input type="checkbox" bind:checked={absurdMode} />{$s.absurdMode}</label>
        <div class="site-row">
          <button class="site-btn primary" onclick={() => create(true)}><Plus size={15} />{$m.workflowPaper} · Workflow</button>
          <span class="site-note">{$m.workflowHint}</span>
        </div>
        <div class="site-row">
          <button class="site-btn" onclick={() => create(false)}><Plus size={15} />{$t.startExam} · {$m.localPaper}</button>
          <span class="site-note">{$m.sampleHint}</span>
        </div>
        <div class="site-note"><Timer size={13} style="display:inline;margin-right:4px;" />{$t.localTimer} · {$m.reportLocked}</div>
      {/if}
      <div class="site-row">
        {#if step !== 'listening'}
          <button class="site-btn sm" onclick={() => step = steps[steps.indexOf(step) - 1] ?? 'listening'}><ArrowLeft size={14} />{$m.previousStep}</button>
        {/if}
        {#if step !== 'overview'}
          <button class="site-btn primary sm" onclick={() => step = steps[steps.indexOf(step) + 1] ?? 'overview'}>{$s.startTask2Next}<ArrowRight size={14} /></button>
          <button class="site-btn sm" onclick={() => step = 'overview'}>{$s.stepOverview}</button>
        {/if}
      </div>
    </fieldset>
    </div>
    </div>

    {#if exams.length}
      <div class="site-section">
        <h2>{$t.examHistory} ({exams.length})</h2>
        <div class="site-list">
          {#each exams as saved (saved.id)}
            {@const next = currentPart(saved)}
            <a class="site-list-row" href={`/mock/${saved.id}`}>
              <div>
                <strong>{saved.name}</strong>
                <div class="site-note">{new Date(saved.created).toLocaleString($localeStore)}</div>
              </div>
              <span class="site-row">
                <span class="site-pill blue">{next ? `${$t[next.skill]} · ${$t[next.state]}` : $t.report}</span>
                <ChevronRight size={15} />
              </span>
            </a>
          {/each}
        </div>
      </div>
    {/if}
  {:else if !exam}
    <h1>{$t.noExam}</h1>
    <a class="site-btn sm" href={links.mock}>{$t.mock}</a>
  {:else}
    <div class="site-row" style="margin-bottom:14px;color:#667085;">
      <a href={links.mock} style="color:#2563d9;">{$t.mock}</a>
      <ChevronRight size={14} />
      <span>{exam.name}</span>
    </div>
    {#if route === destination && running && part}
      {#key part}<MockDoingPage {part} {now} {end} />{/key}
    {:else if route === destination && !part}
      {#key exam.id}<MockResultPage {exam} {analysis} maxRetries={ext.aiRetryLimit} />{/key}
    {:else if route === destination}
      <h1 style="font-size:22px;font-weight:650;margin-bottom:14px;">{$t.mock} · {exam.parts.filter((item) => item.state !== 'ready').length}/4</h1>
      <div class="site-list" style="margin-bottom:18px;">
        {#each exam.parts as section, index (section.skill)}
          <div class="site-list-row">
            <span class="site-row">
              <span class="site-pill">{index + 1}</span>
              <strong>{$t[section.skill]}</strong>
              <span class="site-note">{minutes[section.skill] ? `${minutes[section.skill]} ${$t.minutes}` : $t.unlimited}</span>
            </span>
            {#if section === part}
              <button class="site-btn primary sm" onclick={start}>{$t.startPart}<ArrowRight size={14} /></button>
            {:else}
              <span class="site-pill">{section.state === 'ready' ? $t.locked : $t[section.state]}</span>
            {/if}
          </div>
        {/each}
        <div class="site-list-row">
          <strong>{$t.report}</strong>
          <span class="site-note">{$m.reportLocked}</span>
        </div>
      </div>
    {/if}
  {/if}
</section>

<style>
  .config-layout { display: grid; gap: 16px; grid-template-columns: 154px minmax(0, 1fr); align-items: start; }
  .config-fields { min-width: 0; }
  .config-layout nav { display: grid; gap: 4px; border: none; margin: 0; }
  .config-layout .site-tab { text-align: left; border: none; border-radius: 8px; padding: 10px 12px; }
  .config-layout .site-tab[aria-pressed=true] { color: #174eb6; background: #edf4ff; }
  @media(max-width: 1000px) {
    .config-layout { grid-template-columns: minmax(0, 1fr); }
    .config-layout nav { display: flex; flex-wrap: wrap; }
  }
  .site-list-row, .site-row { overflow-wrap: anywhere; flex-wrap: wrap; }
  select { max-width: 100%; }
  @media(max-width: 650px) {
    .site-grid-2, .site-grid-3 { grid-template-columns: minmax(0, 1fr); }
    .site-grid-4 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
</style>
