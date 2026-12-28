<script lang="ts">
  import { tick, onDestroy } from 'svelte';
  import listeningMap from '../../site/catalog/listening-map.jpg';
  import { practiceParts, practicePath, resetPractice } from '../../site/bank';
  import { ArrowLeft, Check, RotateCcw, WandSparkles } from '@lucide/svelte';
  import { apiClient } from '../../api';
  import { siteText as s } from '../../i18n/site';
  import { navigate, routeStore } from '../../router';
  import { examText as e } from '../../i18n/exam';
  import { generatePaper, validWordRange, listeningTypes } from '../../site/paperWorkflow';
  import { confirmSubmission, itemPath, matchesAnswer, samplePractice } from '../../site/examReview';
  import ExamVocabularyConfig from '../../components/site/ExamVocabularyConfig.svelte';
  import WorkflowPipelineBar from '../../components/site/WorkflowPipelineBar.svelte';
  import PracticeBottomBar from '../../components/site/PracticeBottomBar.svelte';
  import ExamSpeech from '../../components/site/ExamSpeech.svelte';
  import MatchingLetterGrid from '../../components/site/MatchingLetterGrid.svelte';
  import type { DifficultyBand, ExtendedSiteState, WorkflowRunMeta } from '../../site/types';

  let { ext = $bindable(), initialTab = 'config' }: { ext: ExtendedSiteState; initialTab?: 'practice' | 'config' } = $props();

  const difficulties: DifficultyBand[] = ['6.0', '6.5', '7.0', '7.5', '8.0', '8.5'];
  const sectionNumbers = [1, 2, 3, 4] as const;
  const sectionScenarios: Record<1 | 2 | 3 | 4, string[]> = {
    1: ['random', 'accommodation', 'job_enquiry', 'gym_signup', 'travel_booking', 'library_signup', 'event_booking', 'restaurant_booking'],
    2: ['random', 'museum_tour', 'campus_orientation', 'park_intro', 'facility_opening', 'radio_show'],
    3: ['random', 'tutorial_discussion', 'group_project', 'thesis_meeting', 'assignment_review'],
    4: ['random', 'history_lecture', 'science_lecture', 'social_science_lecture', 'business_lecture', 'health_lecture'],
  };

  const scenarios = [...new Set(Object.values(sectionScenarios).flat())];
  const singleSection = $derived(ext.listeningConfig.fullScope === 'single');
  const isPractice = $derived(initialTab === 'practice');
  const query = $derived($routeStore.query);
  const parts = $derived(practiceParts(ext.listeningSections, query));
  const report = $derived(practicePath('/listening/result', query));

  let timer = $state<ReturnType<typeof PracticeBottomBar>>();
  const controller = new AbortController();
  onDestroy(() => controller.abort());

  async function checkPart() {
    if (!section || !confirmSubmission([section], ext.listeningAnswers, $e.confirm)) return;
    timer?.flushTimer();
    section.submitted = true;
    const target = itemPath(practicePath('/listening/analysis', query), section.questions[0]?.id);
    await tick();
    navigate(target);
  }

  async function submitPaper() {
    if (!confirmSubmission(parts, ext.listeningAnswers, $e.confirm)) return;
    for (const part of parts) part.submitted = true;
    await tick();
    navigate(report);
  }

  let activeSecIdx = $state(0);
  let lastAutoType = $state('');
  let showTranscript = $state(false);
  let wfMeta = $state<WorkflowRunMeta | null>(null);
  let busy = $state(false);
  let errorMsg = $state('');

  $effect(() => {
    const reqType = query.type ?? '';
    if (!isPractice || !reqType || reqType === lastAutoType) return;
    const hitIdx = parts.findIndex((sec) => sec.questions.some((q) => q.type === reqType));
    if (hitIdx >= 0) activeSecIdx = hitIdx;
    lastAutoType = reqType;
  });

  const section = $derived(parts[activeSecIdx] ?? parts[0]);
  const backTarget = $derived.by(() => {
    if (query.mockId) return { href: `/mock/${encodeURIComponent(query.mockId)}`, label: $s.backToMock };
    if (query.bankId) return { href: '/practice/ai/bank?skill=listening', label: $s.backToBank };
    return { href: '/practice/ai/listening', label: $s.backToConfig };
  });

  const bottomParts = $derived(
    parts.map((sec, idx) => ({
      label: `Section ${sec.number}`,
      ids: sec.questions.map((q) => q.id),
      numbers: sec.questions.map((q, i) => q.number ?? i + 1),
      timing: sec,
      active: idx === activeSecIdx,
    })),
  );

  function jumpToQuestion(qid: string) {
    document.getElementById(`ls-card-${qid}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  const score = $derived.by(() => {
    if (!section) return { right: 0, total: 0 };
    const items = section.questions.filter((q) => q.answer);
    const right = items.filter((q) => matchesAnswer(q, ext.listeningAnswers[q.id])).length;
    return { right, total: items.length };
  });

  function findSlotQuestionId(token: string): string | null {
    const num = token.match(/\d+/)?.[0];
    if (!num) return null;
    const matching = section?.questions.find((q) => q.number === Number(num));
    if (matching) return matching.id;
    const candidate = `ls-q${num}`;
    if (section?.questions.some((q) => q.id === candidate)) return candidate;
    return section?.questions[Number(num) - 1]?.id ?? null;
  }

  function splitFormSlot(value: string): { before: string; slotId: string | null; label: string; after: string } {
    const m = value.match(/\[Q(\d+)\]/i);
    if (!m || m.index === undefined) return { before: value, slotId: null, label: '', after: '' };
    return {
      before: value.slice(0, m.index),
      slotId: findSlotQuestionId(m[0]),
      label: m[1]!,
      after: value.slice(m.index + m[0].length),
    };
  }

  const formSlots = $derived(section?.formRows?.map((row) => ({
    field: row.label, ...splitFormSlot(row.value),
  })) ?? []);
  const formIds = $derived(new Set(formSlots.map((row) => row.slotId)));

  function matrixLetters(options: string[]): string[] {
    if (options.every((o) => o.length <= 3)) return options;
    return options.map((_, i) => String.fromCharCode(65 + i));
  }

  function resolveMatrixChoice(options: string[], letter: string): string {
    if (options.every((o) => o.length <= 3)) return letter;
    const idx = letter.toUpperCase().charCodeAt(0) - 65;
    return options[idx] ?? letter;
  }

  function currentMatrixLetter(options: string[], stored: string): string {
    if (!stored) return '';
    if (options.every((o) => o.length <= 3)) return stored;
    const idx = options.indexOf(stored);
    return idx >= 0 ? String.fromCharCode(65 + idx) : '';
  }

  function switchSection(idx: number) {
    timer?.flushTimer();
    activeSecIdx = idx;
    showTranscript = false;
    document.querySelector('.listening-paper')?.scrollTo(0, 0);
  }

  async function startSample() {
    const path = samplePractice(ext, 'listening');
    if (!path) {
      errorMsg = $s.noData;
      return;
    }
    await tick();
    navigate(path);
  }

  async function generateViaWorkflow() {
    if (busy || !validWordRange(ext.listeningConfig)) return;
    busy = true;
    errorMsg = '';
    try {
      const config = $state.snapshot(ext.listeningConfig);
      config.fullScope ??= 'all';
      config.sectionNum ??= 1;
      const result = await generatePaper(
        config, apiClient.getCsrfToken(), controller.signal, (meta) => wfMeta = meta, ext.aiRetryLimit,
      );
      if (controller.signal.aborted) return;
      const paperId = result.data?.[0]?.paperId;
      if (!result.ok || !result.data || !paperId) {
        errorMsg = $s.wfUnavailable;
        return;
      }
      ext.listeningSections.unshift(...result.data);
      await tick();
      navigate('/listening?bankId=' + paperId);
    } catch {
      if (!controller.signal.aborted) errorMsg = $s.wfUnavailable;
    } finally {
      busy = false;
    }
  }
</script>

<section class="site-page">
  <div class="site-head">
    <div>
      {#if isPractice}
        <button class="site-btn sm" style="margin-bottom:8px;" onclick={async () => { timer?.flushTimer(); await tick(); navigate(backTarget.href); }}>
          <ArrowLeft size={14} />{backTarget.label}
        </button>
      {:else}
        <a class="site-btn sm" href="/practice/ai"><ArrowLeft size={14} />{$s.hub}</a>
      {/if}
      <h1>{$s.listening}</h1>
      {#if !isPractice}<p>{$s.listeningSubtitle}</p>{/if}
    </div>
    {#if isPractice}
      <span class="site-pill blue">{parts.reduce((sum, item) => sum + item.questions.length, 0)} {$s.questionCount}</span>
    {:else}
      <span class="site-pill blue">{$s.workflowTag} · {ext.listeningConfig.difficulty}</span>
    {/if}
  </div>

  {#if errorMsg}<div class="site-alert error" role="alert">{errorMsg}</div>{/if}
  <WorkflowPipelineBar meta={wfMeta} />

  {#if !isPractice}
    <div class="site-panel" style="display:grid;gap:16px;">
      <div class="site-row">
        <button class="site-btn sm" class:primary={ext.listeningConfig.mode === 'single'} onclick={() => (ext.listeningConfig.mode = 'single')}>{$s.singleMode}</button>
        <button class="site-btn sm" class:primary={ext.listeningConfig.mode === 'full'} onclick={() => (ext.listeningConfig.mode = 'full')}>{$s.fullFourSections}</button>
        <label class="site-row" style="margin-left:auto;font-size:13px;"><input type="checkbox" bind:checked={ext.listeningConfig.absurdMode} />{$s.absurdMode}</label>
      </div>

      <div class="site-grid-2">
        <label class="site-field"><span>{$s.difficulty}</span>
          <select bind:value={ext.listeningConfig.difficulty}>
            {#each difficulties as d}<option value={d}>{d}</option>{/each}
          </select>
        </label>
        {#if ext.listeningConfig.mode === 'single'}
          <label class="site-field"><span>{$s.questionType}</span>
            <select bind:value={ext.listeningConfig.practiceType}>
              {#each listeningTypes as qt}<option value={qt}>{qt.replaceAll('_', ' ')}</option>{/each}
            </select>
          </label>
          <label class="site-field"><span>{$e.scenario}</span>
            <select bind:value={ext.listeningConfig.scenario}>
              {#each scenarios as scenario}<option value={scenario}>{scenario.replaceAll('_', ' ')}</option>{/each}
            </select>
          </label>
        {:else}
          <label class="site-field"><span>{$e.scope}</span>
            <select bind:value={() => ext.listeningConfig.fullScope ?? 'all', (v) => ext.listeningConfig.fullScope = v}>
              <option value="all">{$e.paper}</option>
              <option value="single">{$e.section}</option>
            </select>
          </label>
          {#if singleSection}
            <label class="site-field"><span>{$e.section}</span>
              <select bind:value={() => ext.listeningConfig.sectionNum ?? 1, (v) => ext.listeningConfig.sectionNum = v}>
                {#each sectionNumbers as n}<option value={n}>Section {n}</option>{/each}
              </select>
            </label>
          {/if}
          {#each sectionNumbers as n}
            {#if !singleSection || (ext.listeningConfig.sectionNum ?? 1) === n}
              {@const key = `scenarioS${n}` as const}
              <label class="site-field"><span>Section {n} · {$e.scenario}</span>
                <select bind:value={ext.listeningConfig[key]}>
                  {#each sectionScenarios[n] as sc}<option value={sc}>{sc.replaceAll('_', ' ')}</option>{/each}
                </select>
              </label>
            {/if}
          {/each}
        {/if}
      </div>
      <ExamVocabularyConfig bind:config={ext.listeningConfig} plans={ext.plans} />
      <label class="site-field"><span>{$s.customPrompt}</span><textarea rows="2" bind:value={ext.listeningConfig.customPrompt}></textarea></label>
      <div class="site-row">
        <button class="site-btn primary" onclick={startSample}>
          {$s.startListeningPractice}
        </button>
        <button class="site-btn" disabled={busy || !validWordRange(ext.listeningConfig)} onclick={generateViaWorkflow}><WandSparkles size={15} />{$s.generateWorkflow}</button>
        <span class="site-note">{$e.sample}</span>
      </div>
    </div>
  {:else if section}
    <div class="site-row" style="margin-bottom: 12px;">
      {#each parts as sec, idx}
        <button class="site-btn sm" class:primary={activeSecIdx === idx} onclick={() => switchSection(idx)}>
          Section {sec.number}
        </button>
      {/each}
    </div>

    <div class="site-panel listening-paper" style="display:grid;gap:14px;">
      <div class="site-row audio-tools" style="justify-content:space-between;">
        <div class="site-row">
          <strong>{section.title}</strong>
          <button class="site-btn sm" onclick={() => (showTranscript = !showTranscript)}>
            {showTranscript ? $s.hideTranscript : $s.showTranscript}
          </button>
        </div>
        {#key section}
          <ExamSpeech transcript={section.transcript} />
        {/key}
      </div>

      {#if showTranscript}
        <p class="transcript">{section.transcript}</p>
      {/if}

      {#if formSlots.length}
        <div class="site-table-wrap">
          <table class="site-table">
            <thead><tr><th>Field</th><th>Details</th></tr></thead>
            <tbody>
              {#each formSlots as row}
                <tr id={row.slotId ? 'ls-card-' + row.slotId : undefined}>
                  <td><strong>{row.field}</strong></td>
                  <td>
                    {#if row.slotId}
                      {row.before}
                      <input
                        class="blank-inp"
                        disabled={section.submitted}
                        aria-label={$s.inlineBlankAria.replace('{n}', row.label)}
                        placeholder={`Q${row.label}`}
                        bind:value={ext.listeningAnswers[row.slotId]}
                      />
                      {row.after}
                    {:else}
                      {row.before}{row.label ? "[Q" + row.label + "]" : ""}{row.after}
                    {/if}
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}

      {#if section.mapLabels}
        <div class="map-box">
          <p class="site-note">{$s.mapHint}</p>
          <svg viewBox="0 0 360 240" role="img" aria-label={$s.mapHint}>
            <rect x="8" y="8" width="344" height="224" rx="10" fill="#f8fafc" stroke="#cbd5e1" />
            {#if section.source !== 'workflow'}
            <rect x="24" y="24" width="90" height="58" rx="6" fill="#bbf7d0" opacity="0.55" stroke="#4ade80" />
            <text x="69" y="57" font-size="10" text-anchor="middle" fill="#166534">Garden</text>
            <ellipse cx="195" cy="145" rx="58" ry="30" fill="#93c5fd" opacity="0.55" stroke="#60a5fa" />
            <text x="195" y="149" font-size="11" text-anchor="middle" fill="#1e40af">Lake</text>
            <circle cx="148" cy="70" r="14" fill="#bfdbfe" stroke="#60a5fa" />
            <circle cx="148" cy="70" r="5" fill="#93c5fd" />
            <rect x="22" y="168" width="44" height="44" rx="4" fill="#e5e7eb" stroke="#9ca3af" />
            <text x="44" y="194" font-size="11" font-weight="600" text-anchor="middle" fill="#4b5563">P</text>
            <rect x="132" y="196" width="90" height="24" rx="5" fill="#f1f5f9" stroke="#94a3b8" />
            <text x="177" y="212" font-size="10" text-anchor="middle" fill="#334155">South Gate</text>
            {/if}
            {#each section.mapLabels as pt}
              {@const x = section.source === 'workflow' ? 24 + pt.x * 3.12 : pt.x}
              {@const y = section.source === 'workflow' ? 24 + pt.y * 1.92 : pt.y}
              <g>
                <rect x={x - 16} y={y - 16} width="32" height="32" rx="4" fill="#ffffff" stroke="#1f2937" stroke-width="1.5" />
                <text x={x} y={y + 6} font-size="16" font-weight="800" text-anchor="middle" fill="#1f2937">{pt.key}</text>
              </g>
            {/each}
          </svg>
        </div>
      {/if}

      {#if section.hasMap}
        <img src={listeningMap} alt={$s.mapHint} style="max-width:100%;height:auto;" />
      {/if}
      {#if section.number === 4 && !section.paperId && section.questions.some((q) => q.type === 'flowchart')}
        <div class="flow-strip" aria-label={$s.flowchartTitle}>
          <span class="flow-step">1. Intake Screen</span>
          <span class="flow-arrow">→</span>
          <span class="flow-step">2. Sand Filtration</span>
          <span class="flow-arrow">→</span>
          <span class="flow-step">3. RO Membranes</span>
          <span class="flow-arrow">→</span>
          <span class="flow-step">4. Remineralisation</span>
        </div>
      {/if}

      {#each section.questions as q, idx (q.id)}
        {#if !formIds.has(q.id)}
        {@const ok = matchesAnswer(q, ext.listeningAnswers[q.id])}
        <div id={`ls-card-${q.id}`} style="border-top:1px solid #eef0f3;padding-top:12px;display:grid;gap:8px;">
          <div class="site-row" style="justify-content:space-between;">
            <span class="site-pill">Q{q.number ?? idx + 1} · {q.type}</span>
            {#if section.submitted && q.answer}
              <span class="site-pill" class:green={ok} class:red={!ok}>{ok ? $s.correctLabel : q.answer}</span>
            {/if}
          </div>
          {#if q.instructions}<p class="site-note" style="white-space:pre-line">{q.instructions}</p>{/if}
          {#if !q.options && /_{3,}/.test(q.prompt)}
            {@const blank = q.prompt.match(/_{3,}/)!}
            <p>
              {q.prompt.slice(0, blank.index)}
              <input class="blank-inp" disabled={section.submitted}
                aria-label={$s.inlineBlankAria.replace('{n}', String(q.number ?? idx + 1))}
                placeholder={$s.answerPlaceholder} bind:value={ext.listeningAnswers[q.id]} />
              {q.prompt.slice((blank.index ?? 0) + blank[0].length)}
            </p>
          {:else}
            <p>{q.prompt}</p>
          {/if}
          {#if (q.type === 'map' || q.type === 'matching') && q.options}
            {@const letters = matrixLetters(q.options)}
            {#if q.options.some((o) => o.length > 3)}
              <div class="legend-box">
                {#each q.options as opt, oi}
                  <span><strong>{letters[oi]}.</strong> {opt}</span>
                {/each}
              </div>
            {/if}
            <MatchingLetterGrid
              rows={[{ id: q.id, label: `Q${q.number ?? idx + 1}` }]}
              {letters}
              getAnswer={() => currentMatrixLetter(q.options!, ext.listeningAnswers[q.id] ?? '')}
              onAnswer={(id, letter) => { ext.listeningAnswers[id] = resolveMatrixChoice(q.options!, letter); }}
              reviewMode={section.submitted}
              correctById={q.answer ? { [q.id]: currentMatrixLetter(q.options, q.answer) } : undefined}
            />
          {:else if q.options}
            <div class="site-row">
              {#each q.options as opt}
                <label class="site-row" style="font-size:14px;cursor:pointer;">
                  <input type="radio" name={q.id} value={opt} disabled={section.submitted} bind:group={ext.listeningAnswers[q.id]} />{opt}
                </label>
              {/each}
            </div>
          {:else if !/_{3,}/.test(q.prompt)}
            <input style="border:1px solid #d9dce2;border-radius:8px;padding:8px 10px;max-width:280px;" disabled={section.submitted} placeholder={$s.answerPlaceholder} bind:value={ext.listeningAnswers[q.id]} />
          {/if}

        </div>
        {/if}
      {/each}

      <div class="site-row" style="padding-top:8px;">
        {#if !section.submitted}
          <button class="site-btn primary" onclick={checkPart}><Check size={15} />{$s.checkAnswers}</button>
        {:else}
          <span class="site-pill">{score.total ? `${$s.scoreLabel} · ${score.right} / ${score.total}` : $s.pendingGrade}</span>
          <a class="site-btn primary sm" href={report}>{$s.viewAttempt}</a>
          <button class="site-btn" onclick={() => resetPractice(section, ext)}><RotateCcw size={14} />{$s.resetAttempt}</button>
        {/if}
      </div>
    </div>

    <PracticeBottomBar
      bind:this={timer}
      parts={bottomParts}
      answeredMap={ext.listeningAnswers}
      onSelectPart={switchSection}
      onJump={jumpToQuestion}
      onExit={() => navigate(backTarget.href)}
      onSubmit={submitPaper}
      submitLabel={$s.submitAndReport}
      exitLabel={backTarget.label}
    />
  {:else}
    <div class="site-empty">{$s.noData}</div>
  {/if}
</section>

<style>
  .transcript { background: #f4f7fc; border-left: 3px solid #2563d9; padding: 12px 14px; font-size: 13.5px; line-height: 1.75; border-radius: 0 8px 8px 0; }
  .map-box svg { width: 100%; max-width: 420px; display: block; margin-top: 8px; }
  .blank-inp {
    display: inline-block;
    width: 130px;
    max-width: 100%;
    border: none;
    border-bottom: 1.5px solid #2563d9;
    background: #f8faff;
    padding: 2px 6px;
    margin: 0 4px;
    font-size: 13.5px;
    border-radius: 4px 4px 0 0;
  }
  .flow-strip {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 10px 12px;
    border: 1px solid #e4e7ec;
    border-radius: 10px;
    background: #f8faff;
  }
  .flow-step {
    font-size: 12.5px;
    font-weight: 600;
    color: #1d4ed8;
    background: #fff;
    border: 1px solid #c9d6ef;
    padding: 5px 10px;
    border-radius: 8px;
  }
  .flow-arrow { color: #667085; font-size: 13px; }
  .legend-box {
    display: grid;
    gap: 4px;
    font-size: 12.5px;
    color: #475467;
    background: #f8f9fa;
    border: 1px solid #eef0f3;
    border-radius: 8px;
    padding: 8px 10px;
  }
</style>
