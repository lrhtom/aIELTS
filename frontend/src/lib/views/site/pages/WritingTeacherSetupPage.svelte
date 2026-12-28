<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import { ArrowLeft, WandSparkles } from '@lucide/svelte';
  import { apiClient } from '../../../api';
  import { navigate, routeStore } from '../../../router';
  import { generateLesson as requestLesson } from '../../../site/writingWorkflow';
  import { writingText as w } from '../../../i18n/writing';
  import WritingImage from './WritingImage.svelte';
  import type { WorkflowRunMeta } from '../../../site/types';
  import WorkflowPipelineBar from '../../../components/site/WorkflowPipelineBar.svelte';
  import { siteText as s } from '../../../i18n/site';
  import type { ExtendedSiteState } from '../../../site/types';

  let { ext = $bindable() }: { ext: ExtendedSiteState } = $props();
  const kind = $derived($routeStore.path === '/writing/task1-ai-teacher' ? 'task1' : 'task2');
  let lessonTopic = $state('');
  let imageBase64 = $state('');
  let viewpoint = $state('');
  let customInstructions = $state('');
  let processing = $state(false);
  let wfMeta = $state<WorkflowRunMeta | null>(null);
  let busy = $state(false);
  let errorMsg = $state('');
  const controller = new AbortController();
  onDestroy(() => controller.abort());

  async function generateLesson() {
    const title = lessonTopic.trim();
    if (!title || busy || processing) return;
    const path = $routeStore.path;
    const lesson = { title, kind, customInstructions: customInstructions.trim(),
      viewpoint: kind === 'task2' ? viewpoint.trim() : undefined,
      imageBase64: kind === 'task1' && imageBase64 ? imageBase64 : undefined,
    } as const;
    busy = true;
    errorMsg = '';
    try {
      const res = await requestLesson(lesson, {
        csrfToken: apiClient.getCsrfToken(), signal: controller.signal,
        onUpdate: (meta) => wfMeta = meta, maxRetries: ext.aiRetryLimit,
      });
      if (controller.signal.aborted || path !== $routeStore.path) return;
      if (!res.ok || !res.data) {
        errorMsg = $w.error;
        return;
      }
      const id = crypto.randomUUID();
      ext.writingLessons.unshift({
        id, ...lesson, ...res.data, subType: kind, favorite: false, createdAt: Date.now(), source: 'workflow',
      });
      await tick();
      if (!controller.signal.aborted) navigate($routeStore.path + '/lesson?record=' + id);
    } catch {
      if (!controller.signal.aborted) errorMsg = $w.error;
    } finally {
      busy = false;
    }
  }
</script>

<section class="site-page">
  <div class="site-head">
    <div>
      <a class="site-btn sm" style="margin-bottom:8px;" href="/writing/ai-teachers"><ArrowLeft size={14} />{$s.writingTeachersTitle}</a>
      <h1>{kind === 'task1' ? $s.task1Teacher : $s.task2Teacher}</h1>
      <p>{kind === 'task1' ? $s.task1LessonHint : $s.task2LessonHint}</p>
    </div>
  </div>
  {#if errorMsg}<div class="site-alert error" role="alert">{errorMsg}</div>{/if}
  <WorkflowPipelineBar meta={wfMeta} />
  <div class="site-panel" style="display:grid;gap:12px;max-width:720px;">
    <label class="site-field"><span>{$s.topic}</span><input disabled={busy} bind:value={lessonTopic} maxlength="2000"
      onkeydown={(event) => { if (event.ctrlKey && event.key === 'Enter') void generateLesson(); }} /></label>
    {#if kind === 'task1'}
      <WritingImage value={imageBase64} update={(v) => imageBase64 = v} disabled={busy} bind:processing />
    {:else}
      <label class="site-field"><span>{$w.viewpoint}</span><textarea rows="3" disabled={busy} bind:value={viewpoint} maxlength="1200"></textarea></label>
    {/if}
    <label class="site-field"><span>{$w.instructions}</span><textarea rows="3" disabled={busy} bind:value={customInstructions} maxlength="1500"></textarea></label>
    <button class="site-btn primary" disabled={busy || processing || !lessonTopic.trim()} onclick={generateLesson}><WandSparkles size={15} />{$s.generateLesson}</button>
  </div>
</section>
