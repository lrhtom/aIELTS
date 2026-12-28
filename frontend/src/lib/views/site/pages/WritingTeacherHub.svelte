<script lang="ts">
  import { ArrowLeft, BarChart3, FileCheck2, History, PenLine } from '@lucide/svelte';
  import { siteText as s } from '../../../i18n/site';
</script>

<section class="site-page">
  <div class="site-head">
    <div>
      <a class="site-btn sm" style="margin-bottom:8px;" href="/writing"><ArrowLeft size={14} />{$s.writing}</a>
      <h1>{$s.writingTeachersTitle}</h1>
      <p>{$s.lessonScopeNote}</p>
    </div>
  </div>
  <div class="site-grid-2">
    <a class="entry-card" href="/writing/correction?from=teachers"><FileCheck2 size={20} class="blue-ic" /><strong>{$s.writingCorrection}</strong><small>{$s.correctionSubtitle}</small></a>
    <a class="entry-card" href="/writing/task1-ai-teacher"><BarChart3 size={20} class="blue-ic" /><strong>{$s.task1Teacher}</strong><small>{$s.task1LessonHint}</small></a>
    <a class="entry-card" href="/writing/ai-teacher"><PenLine size={20} class="blue-ic" /><strong>{$s.task2Teacher}</strong><small>{$s.task2LessonHint}</small></a>
    <a class="entry-card" href="/writing/ai-teachers/records"><History size={20} class="blue-ic" /><strong>{$s.writingRecordsTitle}</strong><small>{$s.viewRecords}</small></a>
  </div>
</section>

<style>
  .entry-card {
    display: grid;
    gap: 6px;
    text-align: left;
    padding: 16px 18px;
    border: 1px solid #e7e8eb;
    border-radius: 12px;
    background: #fff;
    color: #18181b;
  }
  .entry-card:hover { background: #f7f9fc; border-color: #c9d6ef; }
  .entry-card small { color: #667085; font-size: 12.5px; }
  .entry-card :global(.blue-ic) { color: #2563d9; }
</style>
