<script lang="ts">
  import { Plus, ChevronRight } from '@lucide/svelte';
  import { teacherText as t } from '../../../i18n/teacher';
  import { examText as m } from '../../../i18n/SpeakingMock';
  import { siteText as s } from '../../../i18n/site';
  import { links } from '../../../site/navigation';
  import type { Exam, ExamPart } from '../../teacher/exams';
  import MockAnalysisPage from './MockAnalysisPage.svelte';
  import { correctCount, overallBand, sectionBand } from './MockPaper';

  let { exam = $bindable(), analysis, maxRetries }: { exam: Exam; analysis: boolean; maxRetries: number } = $props();
  const url = $derived('/mock/' + encodeURIComponent(exam.id));
  const overall = $derived(overallBand(exam.parts));

  function result(section: ExamPart) {
    if (section.state === 'forfeited') return $t.forfeited;
    if (section.skill === 'reading' || section.skill === 'listening') {
      return $m.correct + ' ' + correctCount(section) + ' / ' + section.tasks.length;
    }
    const answered = section.tasks.filter((item) => item.response.trim());
    if (!answered.length) return $t.unanswered;
    if (section.oral?.feedback) return $m.language;
    return $s.done + ' ' + answered.filter((item) => item.feedback).length + ' / ' + answered.length + ' · Workflow';
  }
</script>

<div class="site-head">
  <div>
    <h1>{analysis ? $m.analysis : $t.report}</h1>
    <p>{$t.finished} · {$t.noFeedback}</p>
  </div>
  <div class="site-row">
    <a class="site-btn sm" href={links.mock}><Plus size={14} />{$t.newExam}</a>
    <a class="site-btn primary sm" href={url + (analysis ? '/result' : '/analysis')}>
      {analysis ? $s.returnResult : $s.reviewAnswers}
    </a>
  </div>
</div>

{#if analysis}
  <MockAnalysisPage {exam} {maxRetries} />
{:else}
  <div class="site-list results">
    <div class="site-list-row">
      <strong>{$m.overall}</strong>
      <span class="site-pill blue">{overall === null ? $s.pendingGrade : overall.toFixed(1)}</span>
    </div>
    {#each exam.parts as section}
      {@const band = sectionBand(section)}
      <a class="site-list-row" href={url + '/analysis?skill=' + section.skill}>
        <div>
          <strong>{$t[section.skill]}</strong>
          <div class="site-note">{$t[section.state]} · {$m.answered} {section.tasks.filter((item) => item.response.trim()).length}/{section.tasks.length}</div>
        </div>
        <div class="site-row">
          <span class="site-note">{result(section)}</span>
          {#if band !== null}<strong class="site-pill blue">{band.toFixed(1)}</strong>{/if}
          <ChevronRight size={16} />
        </div>
      </a>
    {/each}
  </div>
{/if}

<style>
  .results { margin: 20px auto; max-width: 980px; }
  .results a { padding: 20px; flex-wrap: wrap; }
  .results .site-note { margin-top: 8px; }
  .site-head { flex-wrap: wrap; }
</style>
