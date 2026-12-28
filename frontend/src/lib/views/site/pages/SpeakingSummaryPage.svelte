<script lang="ts">
  import { onDestroy } from 'svelte';
  import { ArrowLeft, WandSparkles } from '@lucide/svelte';
  import { apiClient } from '../../../api';
  import { siteText as s } from '../../../i18n/site';
  import { examText as t } from '../../../i18n/SpeakingMock';
  import { navigate, routeStore } from '../../../router';
  import { links } from '../../../site/navigation';
  import { countWords } from '../../../site/storage';
  import SpeakingFeedback from './SpeakingFeedback.svelte';
  import WorkflowPipelineBar from '../../../components/site/WorkflowPipelineBar.svelte';
  import type { ExtendedSiteState, SpeakingSessionRecord, WorkflowRunMeta } from '../../../site/types';
  import { assessOral, assessmentInput, dimensions, oralReport, usedTargets } from './SpeakingSession';

  let { ext = $bindable() }: { ext: ExtendedSiteState } = $props();
  const fromBank = $derived($routeStore.query.bankId !== undefined);
  const targetId = $derived($routeStore.query.bankId ?? $routeStore.query.id);
  const analysis = $derived($routeStore.path.endsWith('/analysis'));
  const session = $derived(
    targetId === undefined ? ext.speakingSessions[0] : ext.speakingSessions.find((x) => x.id === targetId),
  );
  const candidateTurns = $derived(session?.turns.filter((turn) => turn.role === 'candidate') ?? []);
  const suffix = $derived('?' + (fromBank ? 'bankId=' : 'id=') + encodeURIComponent(session?.id ?? ''));
  const totalWords = $derived(candidateTurns.reduce((sum, turn) => sum + countWords(turn.text), 0));
  const used = $derived(session ? usedTargets(session) : []);
  let wfMeta = $state<WorkflowRunMeta | null>(null);
  let busy = $state(false);
  let errorMsg = $state('');
  let request: AbortController | undefined;
  onDestroy(() => request?.abort());

  function exportReport() {
    if (!session) return;
    const lines = [$s.speakingSummary, $t.textReview];
    function feedback(text: string) {
      const report = oralReport(text);
      if (report.band !== null) {
        lines.push($t.language + ' · ' + report.band.toFixed(1));
        dimensions.forEach((key, i) => lines.push($t[key] + ' · ' + report.scores[i]));
      }
      if (report.advice) lines.push(report.advice);
    }
    feedback(session.feedback);
    if (session.targetWords?.length) lines.push($t.used + ' · ' + used.join(', '));
    for (const turn of session.turns) {
      lines.push('', turn.role === 'examiner' ? $t.examiner : $t.candidate, turn.text);
      if (turn.feedback) feedback(turn.feedback);
    }
    const link = document.createElement('a');
    const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }));
    link.href = url;
    link.download = 'speaking-report.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function evaluate(turn?: SpeakingSessionRecord['turns'][number]) {
    if (!session || busy || !candidateTurns.length) return;
    const current = session;
    const view = $routeStore.path;
    const input = assessmentInput(session, turn);
    busy = true;
    errorMsg = '';
    request = new AbortController();
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(60000)]);
    try {
      const result = await assessOral(input.prompt, input.answer,
        apiClient.getCsrfToken(), signal, (meta) => wfMeta = meta, ext.aiRetryLimit);
      signal.throwIfAborted();
      if (!result.data) { errorMsg = $t.failure; return; }
      if (turn) turn.feedback = result.data;
      else current.feedback = result.data;
      if (current === session && !analysis && $routeStore.path === view) navigate('/speaking/analysis' + suffix);
    } catch {
      if (!request.signal.aborted) errorMsg = $t.failure;
    } finally {
      busy = false;
    }
  }
</script>

<section class="site-page">
  <div class="site-head">
    <div>
      <a class="site-btn sm" href={fromBank ? '/practice/ai/bank?skill=speaking' : links.speaking}>
        <ArrowLeft size={14} />{fromBank ? $s.backToBank : $s.backToConfig}
      </a>
      <h1>{analysis ? $s.speaking + ' · ' + $s.analysis : $s.speakingSummary}</h1>
    </div>
    {#if session}
      <div class="site-row">
        <a class="site-btn sm" href={'/speaking/chat' + suffix}>{$s.openChat}</a>
        <button class="site-btn sm" onclick={exportReport}>{$t.exportReport}</button>
        <a class="site-btn primary sm" href={(analysis ? '/speaking/summary' : '/speaking/analysis') + suffix}>
          {analysis ? $s.returnResult : $s.reviewAnswers}
        </a>
      </div>
    {/if}
  </div>

  {#if errorMsg}<div class="site-alert error" role="alert">{errorMsg}</div>{/if}
  <WorkflowPipelineBar meta={wfMeta} />

  {#if session}
    <div class="site-stat-bar">
      <div class="site-stat"><span>{$s.speaking}</span><strong class="label">{session.mode === 'exam' ? session.part.toUpperCase() : session.mode === 'chat' ? $s.spChat : $s.spScenario}</strong></div>
      <div class="site-stat"><span>{$t.rounds}</span><strong>{candidateTurns.length}</strong></div>
      <div class="site-stat"><span>{$s.wordCounter}</span><strong>{totalWords}</strong></div>
      <div class="site-stat"><span>Workflow</span><strong class="label">{session.feedback ? $s.done : $s.pendingGrade}</strong></div>
    </div>
    <div class="site-panel report">
      {#if session.scenario}<p><strong>{$s.spScenario}</strong> · {session.scenario}</p>{/if}
      {#if session.targetWords?.length}
        <div class="site-row">
          <strong>{$t.target} · {$t.used} {used.length}/{session.targetWords.length}</strong>
          {#each session.targetWords as word}<span class="site-pill" class:blue={used.includes(word)}>{word}</span>{/each}
        </div>
      {/if}
      <div class="site-row">
        <button class="site-btn primary sm" disabled={busy || !candidateTurns.length} onclick={() => evaluate()}>
          <WandSparkles size={14} />{$s.requestAssess}
        </button>
        <p class="site-note">{$t.textReview}</p>
      </div>
      {#if session.feedback}<SpeakingFeedback feedback={session.feedback} />{/if}
    </div>
    {#each candidateTurns as turn, i}
      {@const question = turn.promptIndex === undefined ? undefined : session.prompts[turn.promptIndex]}
      <article class="site-panel report">
        <div class="site-row">
          <span class="site-pill blue">{$t.answer} {i + 1}</span>
          <span class="site-note">{countWords(turn.text)} {$s.wordCounter}</span>
          {#if analysis}
            <button class="site-btn sm" disabled={busy} onclick={() => evaluate(turn)}>{$t.review}</button>
          {/if}
        </div>
        {#if analysis}
          {#if question}<p><strong>{$t.examiner}</strong> · {question}</p>{/if}
          <p><strong>{$t.candidate}</strong> · {turn.text}</p>
          {#if turn.feedback}<SpeakingFeedback feedback={turn.feedback} />{/if}
        {:else}
          <a href={'/speaking/analysis' + suffix}>{turn.text.slice(0, 140)}{turn.text.length > 140 ? '…' : ''}</a>
        {/if}
      </article>
    {:else}
      <p class="site-note">{$t.noTurn}</p>
    {/each}
    {#if analysis}
      <details class="site-panel report" open={candidateTurns.some((turn) => turn.promptIndex === undefined)}>
        <summary>{$t.examiner} · {session.prompts.length} {$s.questionCount}</summary>
        {#each session.prompts as prompt, i}<p>{i + 1}. {prompt}</p>{/each}
      </details>
    {/if}
  {:else}
    <div class="site-empty">{$s.noActiveSession}</div>
  {/if}
</section>

<style>
  .label { font-size: 16px; }
  .report { display: grid; gap: 10px; margin: 12px 0; overflow-wrap: anywhere; font-size: 14px; }
  .report p { white-space: pre-wrap; line-height: 1.75; }
  summary { cursor: pointer; }
  @media (max-width: 600px) {
    .site-stat-bar { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .site-head { flex-wrap: wrap; }
  }
</style>
