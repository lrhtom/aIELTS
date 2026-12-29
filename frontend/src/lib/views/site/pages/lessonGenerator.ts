import * as View from '../../../react/view';
import { onDestroy, tick } from '../../../react/view';
import { routeStore, navigate } from '../../../router';
import { apiClient } from '../../../api';
import { authStore } from '../../../auth';
import { writingText as w } from '../../../i18n/writing';
import { lessonText as labels } from '../../../i18n/lessonHistory';
import { language } from '../../../site/writingOptions';
import { generateLesson as requestLesson } from '../../../site/writingWorkflow';
import type { ExtendedSiteState, WorkflowRunMeta, WritingLessonRecord } from '../../../site/types';

// Keep the outline readable while the longer lesson is generated. A second
// attempt with identical inputs reuses the saved outline and its record ID.
export function createLessonGenerator(ext: () => ExtendedSiteState, kind: () => 'task1' | 'task2') {
  const preview = View.state<WritingLessonRecord>();
  const lessonTopic = View.state('');
  const imageBase64 = View.state('');
  const viewpoint = View.state('');
  const customInstructions = View.state('');
  const processing = View.state(false);
  const wfMeta = View.state<WorkflowRunMeta | null>(null);
  const busy = View.state(false);
  const errorMsg = View.state('');
  const controller = new AbortController();

  onDestroy(() => controller.abort());

  const resume = View.computed(() => routeStore.value.query.resume);
  View.onMount(() => {
    if (routeStore.value.query.copy === '1') {
      try {
        const key = 'aielts:lesson:copy:' + (authStore.value.user?.id ?? 'guest');
        const copy = JSON.parse(sessionStorage.getItem(key) || 'null');
        sessionStorage.removeItem(key);
        if (copy?.kind === kind() && typeof copy.title === 'string') lessonTopic.value = copy.title;
      } catch { errorMsg.value = labels.value.missing; }
    }
    if (!resume.value) return;
    const draft = ext().writingLessons.find((item) => item.id === resume.value && item.kind === kind());
    if (!draft?.incomplete) {
      errorMsg.value = labels.value.missing;
      return;
    }
    preview.value = draft;
    lessonTopic.value = draft.title;
    customInstructions.value = draft.customInstructions ?? '';
    imageBase64.value = draft.imageBase64 ?? '';
    viewpoint.value = draft.viewpoint ?? '';
  });

  async function generateLesson() {
    const title = lessonTopic.value.trim();
    if (!title || busy.value || processing.value) return;
    const path = routeStore.value.path;
    const lesson = {
      title,
      lang: resume.value && preview.value?.lang ? preview.value.lang : language(),
      kind: kind(),
      customInstructions: customInstructions.value.trim(),
      viewpoint: kind() === 'task2' ? viewpoint.value.trim() : undefined,
      imageBase64: kind() === 'task1' && imageBase64.value ? imageBase64.value : undefined,
    } as const;

    busy.value = true;
    errorMsg.value = '';
    const { signal } = controller;
    const stale = () => signal.aborted || path !== routeStore.value.path;
    const settings = {
      csrfToken: apiClient.getCsrfToken(),
      signal,
      onUpdate: (meta: WorkflowRunMeta) => {
        wfMeta.value = meta;
      },
      maxRetries: ext().aiRetryLimit,
    };
    try {
      let draft = ext().writingLessons.find(
        (item) =>
          item.incomplete && (!resume.value || item.id === resume.value) &&
          item.title === title &&
          item.kind === lesson.kind &&
          (!item.lang || item.lang === lesson.lang) &&
          (item.customInstructions ?? '') === lesson.customInstructions &&
          (item.viewpoint ?? '') === (lesson.viewpoint ?? '') &&
          item.imageBase64 === lesson.imageBase64,
      );
      if (resume.value && !draft) {
        errorMsg.value = labels.value.missing;
        return;
      }
      preview.value = draft;
      if (!draft) {
        const first = await requestLesson(lesson, settings, 'outline');
        if (stale()) return;
        if (!first.ok || !first.data) throw Error('Outline unavailable');
        draft = {
          ...lesson,
          ...first.data,
          id: crypto.randomUUID(),
          subType: kind(),
          favorite: false,
          createdAt: Date.now(),
          source: 'workflow',
          incomplete: !first.data.lessonSections,
        };
        ext().writingLessons.unshift(draft);
        draft = ext().writingLessons[0]!;
        preview.value = draft;
        await tick();
      }
      if (stale()) return;
      if (draft.incomplete) {
        draft.lang ??= lesson.lang;
        const result = await requestLesson(
          lesson,
          { ...settings, jobId: draft.id },
          'chapters',
          draft.outline,
        );
        if (stale()) return;
        if (!result.ok || !result.data) throw Error('Lesson unavailable');
        Object.assign(draft, result.data, { incomplete: false });
      }
      if (!stale()) navigate(path + '/lesson?record=' + draft.id);
    } catch {
      if (!stale()) errorMsg.value = w.value.error;
    } finally {
      busy.value = false;
    }
  }
  return {
    lessonTopic,
    imageBase64,
    viewpoint,
    customInstructions,
    processing,
    wfMeta,
    busy,
    errorMsg,
    generateLesson,
    preview,
  };
}
