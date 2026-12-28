<script lang="ts">
  import { ArrowLeft, ChevronLeft, ChevronRight, Star } from '@lucide/svelte';
  import WritingOutline from './WritingOutline.svelte';
  import { lessonChapters } from '../../../site/writingWorkflow';
  import { routeStore } from '../../../router';
  import { siteText as s } from '../../../i18n/site';
  import { writingText as w } from '../../../i18n/writing';
  import type { ExtendedSiteState } from '../../../site/types';

  let { ext = $bindable() }: { ext: ExtendedSiteState } = $props();
  const kind = $derived($routeStore.path.startsWith('/writing/task1-') ? 'task1' : 'task2');
  const record = $derived($routeStore.query.record ?? $routeStore.query.id);
  const activeLesson = $derived(ext.writingLessons.find((lesson) =>
    lesson.kind === kind && (record === undefined || lesson.id === record),
  ));
  type Part = { label: string; key: 'text' | 'outline' | 'terms' | 'sample' | 'summary'; body?: string };
  const sections = $derived.by((): Part[] => {
    const lesson = activeLesson;
    if (!lesson) return [];
    const result: Part[] = [];
    const chapters = lessonChapters[lesson.kind];
    const body = lesson.lessonSections;
    if (body?.length === chapters.length) {
      chapters.forEach((key, index) => result.push({ key: 'text', label: $w[key], body: body[index] }));
      if (lesson.kind === 'task2') result.push({ key: 'outline', label: $w.logic });
      result.push({ key: 'summary', label: $w.sampleEssay });
    } else {
      if (lesson.outline.length) result.push({ key: 'outline', label: $s.outline });
      if (lesson.keyVocabulary.length) result.push({ key: 'terms', label: $s.keyVocab });
      if (lesson.sampleParagraph) result.push({ key: 'sample', label: $s.lessonSample });
    }
    return result;
  });
  let current = $derived(activeLesson ? 0 : -1);
  let showTopic = $state(false);
</script>

<section class="site-page">
  <div class="site-head">
    <div>
      <a class="site-btn sm" style="margin-bottom:8px;" href="/writing/ai-teachers/records"><ArrowLeft size={14} />{$s.writingRecordsTitle}</a>
      <h1>{activeLesson?.title ?? $s.writingTeachersTitle}</h1>
    </div>
    {#if activeLesson}
      <div class="site-row">
        <button class="site-btn sm" aria-label={$s.lessonPrev} disabled={!current} onclick={() => current--}><ChevronLeft size={16} /></button>
        <span aria-live="polite">{sections[current]?.label} · {current + 1} / {sections.length}</span>
        <button class="site-btn sm" aria-label={$s.lessonNext} disabled={current >= sections.length - 1} onclick={() => current++}><ChevronRight size={16} /></button>
      </div>
      <button class="site-btn sm" onclick={() => window.print()}>{$w.print}</button>
      <button class="site-btn sm" aria-expanded={showTopic} onclick={() => showTopic = !showTopic}>{$s.lessonTopic}</button>
    {/if}
  </div>
  {#if activeLesson}
    <div class="lesson-body" class:wide={['outline', 'summary'].includes(sections[current]?.key ?? '')}>
      {#if showTopic}
        <div class="site-alert info">
          <p>{activeLesson.title}</p>
          {#if activeLesson.viewpoint}<p>{activeLesson.viewpoint}</p>{/if}
          {#if activeLesson.customInstructions}<p>{activeLesson.customInstructions}</p>{/if}
          {#if activeLesson.imageBase64?.startsWith('data:image/jpeg;base64,')}
            <img src={activeLesson.imageBase64} alt={$s.uploadRefImage} />
          {/if}
        </div>
      {/if}
      <div class="site-row">
        <span class="site-pill blue">{kind === 'task1' ? 'Task 1' : 'Task 2'} · {activeLesson.subType}</span>
        <button class="site-btn sm" aria-pressed={activeLesson.favorite} onclick={() => activeLesson.favorite = !activeLesson.favorite}>
          <Star size={14} fill={activeLesson.favorite ? '#d97706' : 'none'} />
          {activeLesson.favorite ? $s.unfavorite : $s.favorite}
        </button>
      </div>
      {#each sections as part, index}
        <section class:inactive={current !== index}>
          <h2>{part.label}</h2>
          {#if part.key === 'text'}
            {#if !index && activeLesson.introduction && activeLesson.introduction !== part.body}
              <p class="introduction">{activeLesson.introduction}</p>
            {/if}
            <p>{part.body}</p>
          {:else if part.key === 'outline'}
            <WritingOutline title={activeLesson.title} lines={activeLesson.outline} />
          {:else}
            <div class:columns={part.key === 'summary'}>
              {#if part.key !== 'sample'}
                <div>
                  {#if part.key === 'summary'}<h3>{$s.keyVocab}</h3>{/if}
                  {#each activeLesson.keyVocabulary as item}
                    <p class="term"><strong>{item.term}</strong>{item.note ? ' · ' + item.note : ''}</p>
                  {/each}
                </div>
              {/if}
              {#if part.key !== 'terms'}
                <div>
                  {#if part.key === 'summary'}<h3>{$s.lessonSample}</h3>{/if}
                  <p>{activeLesson.sampleParagraph}</p>
                </div>
              {/if}
            </div>
          {/if}
        </section>
      {/each}
    </div>
  {:else}
    <div class="site-empty">{$s.noData}</div>
  {/if}
</section>

<style>
  .lesson-body { max-width: 840px; margin: 36px auto; display: grid; gap: 18px; line-height: 1.9; }
  .lesson-body.wide { max-width:1120px; }
  .lesson-body, .lesson-body > section { width:100%; min-width:0; }
  .columns { display:grid; grid-template-columns:minmax(0, 2fr) minmax(0, 3fr); gap:28px; }
  .term { padding:10px 0; border-bottom:1px solid #e8edf5; }
  .introduction { padding:14px 16px; border-left:3px solid #2563d9; background:#f4f8ff; margin-bottom:20px; }
  h2, h3 { margin-bottom:14px; }
  h3 { font-size:17px; font-weight:600; }
  @media (max-width:720px) { .columns { grid-template-columns:minmax(0, 1fr); gap:20px; } }
  section.inactive { display:none; }
  @media print {
    section.inactive { display:block; }
    .site-row, .site-btn { display:none; }
  }
  img { max-width:100%; max-height:520px; }
  h2 { font-size: 22px; font-weight: 650; }
  p { white-space:pre-wrap; overflow-wrap:anywhere; }
</style>
