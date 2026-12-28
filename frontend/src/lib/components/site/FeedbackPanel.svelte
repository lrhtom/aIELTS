<script lang="ts">
  import { onMount } from 'svelte';
  import { authStore } from '../../auth';
  import { siteText as s } from '../../i18n/site';
  import { siteRequest } from '../../site/backend';
  import FeedbackRecords, {
    basicRatings, categories, feedbackError, feedbackText as text, prepOptions, ratingKeys, size,
    type FeedbackData,
  } from './FeedbackRecords.svelte';

  let { owner, demo = $bindable() }: { owner: string | null; demo?: FeedbackData } = $props();
  let data = $state<FeedbackData>();
  let busy = $state(false);
  let notice = $state('');
  let error = $state('');
  let category = $state<typeof categories[number]>('feature');
  let title = $state('');
  let content = $state('');
  let scores = $state({ overall: 4, ease: 4, accuracy: 4 });
  let prepDuration = $state('');
  let targetBand = $state('');
  let ratings = $state<Record<string, number>>({});
  let mostUseful = $state('');
  let improvements = $state('');
  let comment = $state('');
  let expanded = $state(false);
  const controller = new AbortController();
  const canSubmitFeedback = $derived(Boolean(title.trim() || content.trim()) && size(title) <= 200 && size(content) <= 8000);
  const canSubmitSurvey = $derived(size(comment) <= 8000 && size(mostUseful) <= 2000 && size(improvements) <= 2000);
  const ready = $derived(owner ? $authStore.user?.id === owner && $authStore.authenticated
    : !$authStore.authenticated && !$authStore.user && !$authStore.error && !!demo);

  function reuse() {
    const record = data?.surveys?.[0];
    if (!record) return;
    scores = { overall: record.overall, ease: record.ease, accuracy: record.accuracy };
    prepDuration = record.prepDuration ?? '';
    targetBand = record.targetBand ?? '';
    ratings = { ...record.ratings };
    mostUseful = record.mostUseful ?? '';
    improvements = record.improvements ?? '';
    comment = record.comment ?? '';
    expanded = true;
  }

  async function request(action?: 'feedback' | 'survey') {
    if (!ready || busy) return;
    if (action === 'feedback' && !canSubmitFeedback || action === 'survey' && !canSubmitSurvey) return;
    notice = error = '';
    busy = true;
    const feedback = { category, title: title.trim(), content: content.trim() || title.trim() };
    const survey = {
      ...scores, prepDuration, targetBand, ratings: { ...ratings },
      mostUseful: mostUseful.trim(), improvements: improvements.trim(), comment: comment.trim(),
    };
    try {
      if (owner) {
        const body = action ? { action, ...(action === 'survey' ? survey : feedback) } : undefined;
        const result = await siteRequest<FeedbackData>('feedback', body, 'POST', controller.signal);
        if (!ready || controller.signal.aborted) return;
        data = { feedbacks: result.feedbacks ?? [], surveys: result.surveys ?? [] };
      } else if (demo) {
        if (action === 'feedback') {
          demo.feedbacks.unshift({ ...feedback, id: crypto.randomUUID(), status: 'open', createdAt: Date.now() });
        } else if (action === 'survey') {
          demo.surveys.unshift({ ...survey, id: crypto.randomUUID(), createdAt: Date.now() });
        }
        data = demo;
      }
      if (action) notice = $s.saved;
      if (action === 'feedback') title = content = '';
      if (action === 'survey') {
        scores = { overall: 4, ease: 4, accuracy: 4 };
        ratings = {};
        prepDuration = targetBand = mostUseful = improvements = comment = '';
        expanded = false;
      }
    } catch (failure) {
      const key = feedbackError(failure);
      if (key === 'denied') data = undefined;
      error = $text[key];
    } finally {
      busy = false;
    }
  }

  onMount(() => {
    void request();
    return () => controller.abort();
  });
</script>

{#if !owner}<div class="site-alert info">{$text.demo}</div>{/if}
{#if error}<div class="site-alert error" role="alert">{error}</div>{/if}
{#if notice}<div class="site-alert info" role="status">{notice}</div>{/if}
<div class="site-row refresh">
  <button class="site-btn sm" disabled={busy} onclick={() => request()}>{busy ? $s.loading : $text.refresh}</button>
</div>

{#if ready && data}
  <div class="site-grid-2" style="align-items:start">
    <form class="site-panel" onsubmit={(event) => { event.preventDefault(); void request('feedback'); }}>
      <fieldset disabled={busy}>
        <legend>{$s.fbTab}</legend>
        <label class="site-field"><span>{$s.fbCategory}</span>
          <select bind:value={category}>
            {#each categories as key}<option value={key}>{$text[key]}</option>{/each}
          </select>
        </label>
        <label class="site-field"><span>{$text.title} · {size(title)}/200 {$text.byte}</span>
          <input bind:value={title} maxlength="200" />
        </label>
        <label class="site-field"><span>{$s.fbContent} · {size(content)}/8000 {$text.byte}</span>
          <textarea rows="5" bind:value={content} maxlength="8000"></textarea>
        </label>
        {#if size(title) > 200 || size(content) > 8000}<p class="site-alert error">{$text.invalid}</p>{/if}
        <button class="site-btn primary sm" type="submit" disabled={!canSubmitFeedback}>{$s.submit}</button>
      </fieldset>
    </form>

    <form class="site-panel" onsubmit={(event) => { event.preventDefault(); void request('survey'); }}>
      <fieldset disabled={busy}>
        <legend>{$s.surveyTab}</legend>
        <div class="site-row">
          <span class="site-note">{$text.rating}</span>
          {#if data.surveys?.length}<button class="site-btn sm" type="button" onclick={reuse}>{$text.reuse}</button>{/if}
        </div>
        {#each basicRatings as key}
          <label class="score"><span>{$text[key]}</span>
            <select bind:value={scores[key]}>
              {#each [1, 2, 3, 4, 5] as value}<option {value}>{value} / 5</option>{/each}
            </select>
          </label>
        {/each}
        <details bind:open={expanded}>
          <summary>{$text.extended}</summary>
          <label class="score"><span>{$text.prepDuration}</span>
            <select bind:value={prepDuration}>
              <option value="">—</option>
              {#each prepOptions as key}<option value={key}>{$text[key]}</option>{/each}
            </select>
          </label>
          <label class="score"><span>{$text.targetBand}</span>
            <select bind:value={targetBand}>
              <option value="">—</option>
              {#each ['5.5-6.0','6.5','7.0','7.5+'] as value}<option {value}>{value}</option>{/each}
            </select>
          </label>
          {#each ratingKeys as key}
            <label class="score"><span>{$text[key]}</span>
              <select value={ratings[key] ?? ''} onchange={(event) => {
                if (event.currentTarget.value) ratings[key] = Number(event.currentTarget.value);
                else delete ratings[key];
              }}>
                <option value="">—</option>
                {#each [1, 2, 3, 4, 5] as value}<option {value}>{value} / 5</option>{/each}
              </select>
            </label>
          {/each}
          <label class="site-field"><span>{$text.mostUseful} · {size(mostUseful)}/2000 {$text.byte}</span>
            <textarea rows="2" bind:value={mostUseful} maxlength="2000"></textarea>
          </label>
          <label class="site-field"><span>{$text.improvements} · {size(improvements)}/2000 {$text.byte}</span>
            <textarea rows="2" bind:value={improvements} maxlength="2000"></textarea>
          </label>
        </details>
        <label class="site-field"><span>{$s.surveyComment} · {size(comment)}/8000 {$text.byte}</span>
          <textarea rows="2" bind:value={comment} maxlength="8000"></textarea>
        </label>
        {#if !canSubmitSurvey}<p class="site-alert error">{$text.invalid}</p>{/if}
        <button class="site-btn primary sm" type="submit" disabled={!canSubmitSurvey}>{$s.submit}</button>
      </fieldset>
    </form>
  </div>

  <h2 class="records">{$s.mineRecords} ({data.feedbacks.length + data.surveys.length})</h2>
  <FeedbackRecords {data} {busy} />
{/if}

<style>
  .refresh { justify-content: flex-end; margin-bottom: 12px; }
  fieldset { display: grid; gap: 12px; min-width: 0; }
  legend, .records { font-size: 16px; font-weight: 650; margin-bottom: 14px; }
  .records { margin-top: 24px; }
  summary { cursor: pointer; font-size: 14px; color: #184da7; }
  details label { margin-top: 10px; }
  .score { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 14px; }
  .score select { border: 1px solid #d9dce2; border-radius: 8px; background: #fff; min-width: 78px; padding: 6px; }
</style>
