<script module lang="ts">
  import { derived } from 'svelte/store';
  import { localeStore } from '../../i18n';
  import { SiteError } from '../../site/backend';
  import { ApiClientError } from '../../api';
  import type { FeedbackItem, SurveyItem } from '../../site/types';

  export const prepOptions = ['lt1m', '1to3m', '3to6m', '6mplus'] as const;
  export const ratingKeys = [
    'allSkills', 'readingRelevant', 'listeningClear', 'speakingAnxiety',
    'writingFeedback', 'vocabMemory', 'easyNavigate', 'recommend',
  ] as const;
  export const basicRatings = ['overall', 'ease', 'accuracy'] as const;
  export const categories = ['bug', 'feature', 'content', 'other'] as const;
  export type Survey = SurveyItem & {
    prepDuration?: string; targetBand?: string; ratings?: Record<string, number>;
    mostUseful?: string; improvements?: string;
  };
  export type FeedbackData = { feedbacks: (FeedbackItem & { title?: string })[]; surveys: Survey[] };

  const zh = {
    "demo": "访客演示 · 操作仅保存到当前浏览器。",
    "denied": "当前账号没有访问权限，请确认登录状态。",
    "fail": "请求未完成，请刷新核对记录后再试。",
    "invalid": "请检查填写的内容、长度和取值范围。",
    "refresh": "刷新",
    "next": "下一页",
    "previous": "上一页",
    "all": "全部",
    "bug": "程序问题",
    "feature": "功能建议",
    "content": "内容纠错",
    "other": "其他",
    "open": "待处理",
    "reviewing": "处理中",
    "resolved": "已处理",
    "reply": "回复",
    "title": "反馈标题",
    "detail": "详细说明",
    "review": "查看详情",
    "overall": "整体体验",
    "ease": "易用性",
    "accuracy": "准确性",
    "prepDuration": "备考时长",
    "targetBand": "目标分数",
    "allSkills": "覆盖听说读写四项备考需求",
    "readingRelevant": "阅读材料贴近考试",
    "listeningClear": "听力语音清晰",
    "speakingAnxiety": "口语练习有助于缓解紧张",
    "writingFeedback": "写作批改有帮助",
    "vocabMemory": "词汇复习帮助记忆",
    "easyNavigate": "页面操作方便",
    "recommend": "愿意推荐给其他考生",
    "mostUseful": "最有帮助的功能",
    "improvements": "希望改进的方面",
    "extended": "补充问卷（选填）",
    "rating": "1 分最低，5 分最高",
    "lt1m": "不足 1 个月",
    "1to3m": "1–3 个月",
    "3to6m": "3–6 个月",
    "6mplus": "超过 6 个月",
    "reuse": "基于上次填写",
    "mean": "平均分",
    "byte": "字节",
    "export": "导出问卷",
    "status": "反馈状态",
    "category": "类别",
    "failedSave": "本地保存失败，请检查浏览器存储空间。",
  };
  const en: typeof zh = {
    "demo": "Guest demo · Changes stay in this browser.",
    "denied": "Access denied. Check the signed-in account.",
    "fail": "Request failed. Refresh the records before retrying.",
    "invalid": "Check field values, lengths and ranges.",
    "refresh": "Refresh",
    "next": "Next",
    "previous": "Previous",
    "all": "All",
    "bug": "Bug",
    "feature": "Feature",
    "content": "Content",
    "other": "Other",
    "open": "Open",
    "reviewing": "Under review",
    "resolved": "Resolved",
    "reply": "Reply",
    "title": "Feedback title",
    "detail": "Description",
    "review": "Details",
    "overall": "Overall",
    "ease": "Ease of use",
    "accuracy": "Accuracy",
    "prepDuration": "Preparation time",
    "targetBand": "Target band",
    "allSkills": "Covers all four IELTS skills",
    "readingRelevant": "Reading relevance",
    "listeningClear": "Listening clarity",
    "speakingAnxiety": "Speaking practice reduces anxiety",
    "writingFeedback": "Useful writing feedback",
    "vocabMemory": "Vocabulary retention",
    "easyNavigate": "Easy navigation",
    "recommend": "Would recommend",
    "mostUseful": "Most useful feature",
    "improvements": "Suggested improvements",
    "extended": "Additional questions (optional)",
    "rating": "1 is lowest and 5 is highest",
    "lt1m": "Under 1 month",
    "1to3m": "1–3 months",
    "3to6m": "3–6 months",
    "6mplus": "Over 6 months",
    "reuse": "Reuse latest response",
    "mean": "Mean rating",
    "byte": "bytes",
    "export": "Export surveys",
    "status": "Feedback status",
    "category": "Category",
    "failedSave": "Unable to save. Check browser storage.",
  };
  export const feedbackText = derived(localeStore, (locale) => locale.startsWith('zh') ? zh : en);

  export function feedbackError(error: unknown) {
    if (error instanceof SiteError || error instanceof ApiClientError) {
      if ([401, 403].includes(error.status)) return 'denied';
      if ([400, 409, 422].includes(error.status)) return 'invalid';
    }
    return 'fail';
  }

  export function size(text: string) {
    return new TextEncoder().encode(text.trim()).length;
  }
</script>

<script lang="ts">
  import { timeZoneStore } from '../../auth';
  import { formatDateTime } from '../../format';
  import { siteText as s } from '../../i18n/site';
  let { data, busy, resolve, remove }: {
    data: FeedbackData;
    busy: boolean;
    resolve?: (id: string) => void;
    remove?: (action: 'delete_feedback' | 'delete_survey', id: string, title: string) => void;
  } = $props();

  const labels = feedbackText;
  let status = $state('');
  let category = $state('');
  let feedPage = $state(0);
  let surveyPage = $state(0);
  const limit = 10;
  const records = $derived((data.feedbacks ?? []).filter((record) =>
    (!status || record.status === status) && (!category || record.category === category)));
  const surveys = $derived(data.surveys ?? []);
  const surveyOffset = $derived(Math.min(surveyPage, Math.max(0, Math.ceil(surveys.length / limit) - 1)));
  const offset = $derived(Math.min(feedPage, Math.max(0, Math.ceil(records.length / limit) - 1)));

  function date(time: number) {
    return formatDateTime(new Date(time), $localeStore, $timeZoneStore);
  }

  function exportSurveys() {
    const blob = new Blob([JSON.stringify(surveys, null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.download = 'surveys.json';
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
</script>

{#snippet pagination(page: number, total: number, go: (value: number) => void)}
  {#if total > limit}
    <div class="site-row">
      <button class="site-btn sm" disabled={!page} onclick={() => go(page - 1)}>{$labels.previous}</button>
      <span>{page + 1} / {Math.ceil(total / limit)}</span>
      <button class="site-btn sm" disabled={(page + 1) * limit >= total} onclick={() => go(page + 1)}>{$labels.next}</button>
    </div>
  {/if}
{/snippet}

<section class="site-section">
  <div class="site-row heading">
    <h2>{$s.fbTab} ({records.length})</h2>
    <div class="site-row">
      <select aria-label={$labels.status} bind:value={status} onchange={() => feedPage = 0}>
        <option value="">{$labels.status} · {$labels.all}</option>
        <option value="open">{$labels.open}</option>
        <option value="reviewing">{$labels.reviewing}</option>
        <option value="resolved">{$labels.resolved}</option>
      </select>
      <select aria-label={$labels.category} bind:value={category} onchange={() => feedPage = 0}>
        <option value="">{$labels.category} · {$labels.all}</option>
        {#each categories as key}<option value={key}>{$labels[key]}</option>{/each}
      </select>
    </div>
  </div>
  <div class="site-list">
    {#each records.slice(offset * limit, (offset + 1) * limit) as row (row.id)}
      <article class="site-list-row">
        <div class="body">
          <div class="site-row"><span class="site-pill">{$labels[row.category]}</span>
            <strong>{row.title ?? ''}</strong><span class="site-note">{date(row.createdAt)}</span>
          </div>
          <p>{row.content}</p>
          {#if row.reply}<p class="site-note">{$labels.reply} · {row.reply}</p>{/if}
        </div>
        <div class="site-row">
          <span class="site-pill" class:green={row.status === 'resolved'}>{$labels[row.status]}</span>
          {#if resolve && row.status !== 'resolved'}
            <button class="site-btn sm" disabled={busy} onclick={() => resolve?.(row.id)}>{$s.resolveFeedback}</button>
          {/if}
          {#if remove}
            <button class="site-btn sm" disabled={busy} onclick={() => remove?.('delete_feedback', row.id, row.title || date(row.createdAt))}>{$s.delete}</button>
          {/if}
        </div>
      </article>
    {:else}
      <div class="site-empty">{$s.noData}</div>
    {/each}
  </div>
  {@render pagination(offset, records.length, (value) => feedPage = value)}
</section>

<section class="site-section">
  <div class="site-row heading">
    <h2>{$s.surveyTab} ({surveys.length})</h2>
    {#if surveys.length}
      <button class="site-btn sm" onclick={exportSurveys}>{$labels.export}</button>
    {/if}
  </div>
  {#if resolve && surveys.length}
    <div class="site-stat-bar">
      {#each basicRatings as key}
        {@const scored = surveys.filter(row => row[key] > 0)}
        <div class="site-stat">
          <span>{$labels[key]} · {$labels.mean}</span>
          <strong>{scored.length ? (scored.reduce((n, row) => n + row[key], 0) / scored.length).toFixed(1) : '—'}</strong>
        </div>
      {/each}
    </div>
  {/if}
  <div class="site-list">
    {#each surveys.slice(surveyOffset * limit, (surveyOffset + 1) * limit) as row (row.id)}
      <details class="site-panel">
        <summary>
          {#each basicRatings as key}
            {#if row[key] > 0}<span>{$labels[key]} {row[key]}/5</span>{/if}
          {/each}
          {#if row.ratings?.recommend && !row.overall}<span>{$labels.recommend} {row.ratings.recommend}/5</span>{/if}
          <span class="site-note">{date(row.createdAt)}</span>
        </summary>
        {#each prepOptions as key}
          {#if key === row.prepDuration}<p>{$labels.prepDuration} · {$labels[key]}</p>{/if}
        {/each}
        {#if row.prepDuration && !prepOptions.some(key => key === row.prepDuration)}
          <p>{$labels.prepDuration} · {row.prepDuration}</p>
        {/if}
        {#if row.targetBand}<p>{$labels.targetBand} · {row.targetBand}</p>{/if}
        {#each ratingKeys as key}
          {#if row.ratings?.[key]}<p>{$labels[key]} · {row.ratings[key]}/5</p>{/if}
        {/each}
        {#if row.mostUseful}<p>{$labels.mostUseful} · {row.mostUseful}</p>{/if}
        {#if row.improvements}<p>{$labels.improvements} · {row.improvements}</p>{/if}
        <p>{$s.surveyComment} · {row.comment || '—'}</p>
        {#if remove && !row.id.startsWith('legacy-')}
          <button class="site-btn sm" disabled={busy} onclick={() => remove?.('delete_survey', row.id, date(row.createdAt))}>{$s.delete}</button>
        {/if}
      </details>
    {:else}
      <div class="site-empty">{$s.noData}</div>
    {/each}
  </div>
  {@render pagination(surveyOffset, surveys.length, (value) => surveyPage = value)}
</section>

<style>
  .heading { justify-content: space-between; margin: 20px 0 12px; }
  .heading h2 { margin: 0; font-size: 16px; font-weight: 650; }
  .body { min-width: 0; flex: 1; }
  p { white-space: pre-line; overflow-wrap: anywhere; margin-top: 8px; font-size: 14px; }
  select { padding: 6px 9px; background: white; border: 1px solid #d9dce2; border-radius: 8px; font-size: 13px; }
  summary { cursor: pointer; font-size: 14px; }
  summary span { display: inline-block; margin-right: 14px; }
  @media (max-width: 700px) { .site-list-row { display: grid; gap: 10px; } }
</style>
