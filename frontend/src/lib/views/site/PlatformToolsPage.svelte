<script lang="ts">
  import ModelsPanel from '../../components/site/ModelsPanel.svelte';
  import { authStore } from '../../auth';
  import FeedbackPanel from '../../components/site/FeedbackPanel.svelte';
  import { siteText as s } from '../../i18n/site';
  import { countWords } from '../../site/storage';
  import { isDueToday } from '../../site/fsrs';
  import { bankEntries, skills, type Study } from '../teacher/study';
  import { currentPart } from '../teacher/exams';
  import type { ExtendedSiteState } from '../../site/types';

  let {
    initialTab = 'profile',
    study,
    ext = $bindable(),
  }: {
    initialTab?: 'insights' | 'profile' | 'models' | 'feedback';
    study: Study;
    ext: ExtendedSiteState;
  } = $props();

  // svelte-ignore state_referenced_locally
  let tab = $state<'insights' | 'profile' | 'models' | 'feedback'>(initialTab);
  $effect(() => { tab = initialTab; });

  let statusMsg = $state('');
  const entries = $derived(bankEntries(study));
  const doneCount = $derived(entries.filter((e) => Boolean(e.attempt.feedback)).length);
  const examDone = $derived(study.exams.filter((e) => !currentPart(e)).length);
  const totalWords = $derived(
    ext.writingDrafts.reduce((sum, d) => sum + countWords(d.response), 0)
    + entries.filter((e) => e.skill === 'writing').reduce((sum, e) => sum + countWords(e.attempt.response), 0),
  );
  const vocabDue = $derived(
    ext.plans.reduce((s, p) => s + p.words.filter((w) => isDueToday(w.fsrs)).length, 0)
    + ext.customDecks.reduce((s, d) => s + d.cards.filter((c) => isDueToday(c.fsrs)).length, 0),
  );

</script>

<section class="site-page">
  <div class="site-head">
    <div>
      <h1>
        {tab === 'insights' ? $s.insights : tab === 'profile' ? $s.profile : tab === 'models' ? $s.models : $s.feedback}
      </h1>
      <p>
        {tab === 'insights' ? $s.dashSubtitle : tab === 'profile' ? $s.profileSubtitle : tab === 'models' ? $s.modelsSubtitle : $s.feedbackSubtitle}
      </p>
    </div>
  </div>

  <div class="site-tabs">
    <button class="site-tab" aria-pressed={tab === 'insights'} onclick={() => (tab = 'insights')}>{$s.insights}</button>
    <button class="site-tab" aria-pressed={tab === 'profile'} onclick={() => (tab = 'profile')}>{$s.profile}</button>
    <button class="site-tab" aria-pressed={tab === 'models'} onclick={() => (tab = 'models')}>{$s.models}</button>
    <button class="site-tab" aria-pressed={tab === 'feedback'} onclick={() => (tab = 'feedback')}>{$s.feedback}</button>
  </div>

  {#if statusMsg && tab !== 'feedback' && tab !== 'models'}<div class="site-alert info" role="status">{statusMsg}</div>{/if}

  {#if tab === 'insights'}
    <div class="site-stat-bar">
      <div class="site-stat"><span>{$s.completedCount}</span><strong>{doneCount}</strong></div>
      <div class="site-stat"><span>{$s.mock}</span><strong>{examDone}</strong></div>
      <div class="site-stat"><span>{$s.dueWords}</span><strong>{vocabDue}</strong></div>
      <div class="site-stat"><span>{$s.writing} {$s.wordCounter}</span><strong>{totalWords}</strong></div>
    </div>
    <div class="site-section">
      <h2>{$s.groupPractice}</h2>
      <div class="site-list">
        {#each skills as skill}
          {@const total = entries.filter((e) => e.skill === skill).length}
          {@const done = entries.filter((e) => e.skill === skill && Boolean(e.attempt.feedback)).length}
          <div class="site-list-row">
            <span style="width:90px;"><strong>{$s[skill]}</strong></span>
            <progress style="flex:1;height:7px;accent-color:#2563d9;" max={Math.max(1, total)} value={done}></progress>
            <span class="site-note">{done} / {total}</span>
          </div>
        {/each}
      </div>
    </div>
  {:else if tab === 'profile'}
    <div class="site-panel" style="display:grid;gap:14px;">
      <div class="site-grid-2">
        <label class="site-field"><span>{$s.displayName}</span><input bind:value={ext.goals.displayName} maxlength="40" /></label>
        <label class="site-field"><span>{$s.examDate}</span><input type="date" bind:value={ext.goals.examDate} /></label>
        <label class="site-field"><span>{$s.targetOverall}</span><input type="number" step="0.5" min="4" max="9" bind:value={ext.goals.targetOverall} /></label>
        <label class="site-field"><span>{$s.dailyMinutes}</span><input type="number" step="10" min="10" max="480" bind:value={ext.goals.dailyMinutes} /></label>
      </div>
      <div class="site-grid-4">
        <label class="site-field"><span>{$s.listening}</span><input type="number" step="0.5" min="4" max="9" bind:value={ext.goals.targetListening} /></label>
        <label class="site-field"><span>{$s.reading}</span><input type="number" step="0.5" min="4" max="9" bind:value={ext.goals.targetReading} /></label>
        <label class="site-field"><span>{$s.writing}</span><input type="number" step="0.5" min="4" max="9" bind:value={ext.goals.targetWriting} /></label>
        <label class="site-field"><span>{$s.speaking}</span><input type="number" step="0.5" min="4" max="9" bind:value={ext.goals.targetSpeaking} /></label>
      </div>
      <div class="site-row">
        <label class="site-field" style="width:200px;"><span>Background</span>
          <select bind:value={ext.goals.backgroundStyle}>
            <option value="clean">Clean White</option>
            <option value="warm">Warm Paper</option>
            <option value="slate">Soft Slate</option>
          </select>
        </label>
        <button class="site-btn primary sm" style="margin-top:20px;" onclick={() => (statusMsg = $s.saved)}>{$s.saveGoals}</button>
        <button class="site-btn sm" style="margin-top:20px;" onclick={() => {
          const blob = new Blob([JSON.stringify({ study, ext }, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = 'aielts-local-backup.json';
          a.click();
          URL.revokeObjectURL(url);
        }}>{$s.exportJson}</button>
      </div>
    </div>
    <div class="site-section">
      <h2>{$s.manualTitle}</h2>
      <p class="site-note">{$s.manualBody}</p>
    </div>
  {:else if tab === 'models'}
    {#if !$authStore.initialized || $authStore.loading}
      <div class="site-empty" role="status">{$s.loading}</div>
    {:else if $authStore.authenticated && $authStore.user}
      {#key $authStore.user.id}
        <ModelsPanel owner={$authStore.user.id} {ext} />
      {/key}
    {:else if !$authStore.user && !$authStore.authenticated && !$authStore.error}
      <ModelsPanel owner={null} {ext} />
    {:else}
      <div class="site-alert error" role="alert">{$s.failed}</div>
    {/if}
  {:else}
    {#if !$authStore.initialized || $authStore.loading}
      <div class="site-empty" role="status">{$s.loading}</div>
    {:else if $authStore.authenticated && $authStore.user}
      {#key $authStore.user.id}
        <FeedbackPanel owner={$authStore.user.id} />
      {/key}
    {:else if !$authStore.authenticated && !$authStore.user && !$authStore.error}
      <FeedbackPanel owner={null} demo={ext} />
    {:else}
      <div class="site-alert error" role="alert">{$s.failed}</div>
    {/if}
  {/if}
</section>
