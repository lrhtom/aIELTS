<script lang="ts">
  import { ArrowLeft, Star, Trash2 } from '@lucide/svelte';
  import { siteText as s } from '../../../i18n/site';
  import { routeStore } from '../../../router';
  import { writingText as w } from '../../../i18n/writing';
  import LegacyWriting from './LegacyWriting.svelte';
  import type { ExtendedSiteState } from '../../../site/types';

  let { ext = $bindable() }: { ext: ExtendedSiteState } = $props();
  let recordFavOnly = $state(false);
  let recordKind = $state<'all' | 'task1' | 'task2'>('all');
  let service = $state<'all' | 'lesson' | 'correction'>('all');
  let search = $state('');
  const term = $derived(search.trim().toLowerCase());
  const detail = $derived($routeStore.query.legacy !== undefined);
  const corrections = $derived(ext.writingDrafts.filter((draft) => {
    if (!draft.feedback || (recordFavOnly && !draft.favorite)) return false;
    if (service === 'lesson' || !(draft.prompt || draft.topic).toLowerCase().includes(term)) return false;
    const kind = ['task1', 'full_t1'].includes(draft.taskKind) ? 'task1' : 'task2';
    return recordKind === 'all' || kind === recordKind;
  }));
  const filteredLessons = $derived(
    ext.writingLessons.filter((l) => {
      if (service === 'correction' || !l.title.toLowerCase().includes(term)) return false;
      if (recordFavOnly && !l.favorite) return false;
      if (recordKind !== 'all' && l.kind !== recordKind) return false;
      return true;
    }),
  );
</script>

<section class="site-page">
  {#if !detail}
  <div class="site-head">
    <div>
      <a class="site-btn sm" style="margin-bottom:8px;" href="/writing/ai-teachers"><ArrowLeft size={14} />{$s.writingTeachersTitle}</a>
      <h1>{$s.writingRecordsTitle}</h1>
    </div>
    <div class="site-row">
      <button class="site-btn sm" class:primary={!recordFavOnly} onclick={() => (recordFavOnly = false)}>{$s.filterAll}</button>
      <button class="site-btn sm" class:primary={recordFavOnly} onclick={() => (recordFavOnly = true)}>{$s.filterFavorites}</button>
      <input type="search" placeholder={$w.search} aria-label={$w.search} bind:value={search} />
      <select aria-label={$w.service} bind:value={service}>
        <option value="all">{$w.service}</option>
        <option value="lesson">{$s.tabLessons}</option>
        <option value="correction">{$s.writingCorrection}</option>
      </select>
      <select aria-label={$s.essayType} style="padding:5px 8px;border:1px solid #d9dce2;border-radius:8px;font-size:12.5px;" bind:value={recordKind}>
        <option value="all">{$s.filterAll}</option>
        <option value="task1">Task 1</option>
        <option value="task2">Task 2</option>
      </select>
    </div>
  </div>
  <div class="site-list">
    {#each corrections as draft (draft.id)}
      <div class="site-list-row">
        <a href={'/writing/correction?id=' + encodeURIComponent(draft.id) + '&from=records'}>
          <strong>{(draft.prompt || draft.topic).slice(0, 100)}</strong> <span class="site-pill blue">{$s.writingCorrection}</span>
        </a>
        <button class="site-btn sm" aria-label={$s.favorite} aria-pressed={!!draft.favorite} onclick={() => (draft.favorite = !draft.favorite)}>
          <Star size={13} fill={draft.favorite ? '#d97706' : 'none'} />
        </button>
      </div>
    {/each}
    {#each filteredLessons as lesson (lesson.id)}
      <div class="site-list-row">
        <a href={(lesson.kind === 'task1' ? '/writing/task1-ai-teacher/lesson' : '/writing/ai-teacher/lesson') + '?record=' + encodeURIComponent(lesson.id)}>
          <strong>{lesson.title}</strong> <span class="site-pill blue">{lesson.kind}</span>
        </a>
        <div class="site-row">
          <button class="site-btn sm" aria-label={$s.favorite} onclick={() => (lesson.favorite = !lesson.favorite)}>
            <Star size={13} fill={lesson.favorite ? '#d97706' : 'none'} color={lesson.favorite ? '#d97706' : 'currentColor'} />
          </button>
          <button class="site-btn sm" aria-label={$s.delete} onclick={() => {
            if (!confirm($s.confirmDelete)) return;
            ext.writingLessons = ext.writingLessons.filter((item) => item.id !== lesson.id);
          }}>
            <Trash2 size={13} />
          </button>
        </div>
      </div>
    {/each}
  </div>
  {/if}
  <LegacyWriting {service} {term} kind={recordKind} favorites={recordFavOnly} hasLocal={!!(corrections.length || filteredLessons.length)} />
</section>
<style>
  input, select { min-height:32px; border-radius:8px; border:1px solid #d9dce2; padding:5px 9px; font-size:13px; background:white; }
  .site-list-row a { overflow-wrap:anywhere; }
</style>
