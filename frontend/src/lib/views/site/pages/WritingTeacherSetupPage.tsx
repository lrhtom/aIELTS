import * as View from '../../../react/view';
import { onDestroy, tick } from '../../../react/view';
import { ArrowLeft, WandSparkles } from 'lucide-react';
import { apiClient } from '../../../api';
import { navigate, routeStore } from '../../../router';
import { generateLesson as requestLesson } from '../../../site/writingWorkflow';
import { writingText as w } from '../../../i18n/writing';
import WritingImage from './WritingImage';
import type { WorkflowRunMeta } from '../../../site/types';
import WorkflowPipelineBar from '../../../components/site/WorkflowPipelineBar';
import { siteText as s } from '../../../i18n/site';
import type { ExtendedSiteState } from '../../../site/types';
type ViewProps = { ext: ExtendedSiteState };
const WritingTeacherSetupPage = View.component<ViewProps>(function WritingTeacherSetupPage(__input) {
  const ext = View.prop(__input, 'ext');
  const kind = View.computed(() => (routeStore.value.path === '/writing/task1-ai-teacher' ? 'task1' : 'task2'));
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

  async function generateLesson() {
    const title = lessonTopic.value.trim();
    if (!title || busy.value || processing.value) return;
    const path = routeStore.value.path;
    const lesson = {
      title,
      kind: kind.value,
      customInstructions: customInstructions.value.trim(),
      viewpoint: kind.value === 'task2' ? viewpoint.value.trim() : undefined,
      imageBase64: kind.value === 'task1' && imageBase64.value ? imageBase64.value : undefined,
    } as const;
    busy.value = true;
    errorMsg.value = '';
    try {
      const res = await requestLesson(lesson, {
        csrfToken: apiClient.getCsrfToken(),
        signal: controller.signal,
        onUpdate: (meta) => (wfMeta.value = meta),
        maxRetries: ext.value.aiRetryLimit,
      });
      if (controller.signal.aborted || path !== routeStore.value.path) return;
      if (!res.ok || !res.data) {
        errorMsg.value = w.value.error;
        return;
      }
      const id = crypto.randomUUID();
      ext.value.writingLessons.unshift({
        id,
        ...lesson,
        ...res.data,
        subType: kind.value,
        favorite: false,
        createdAt: Date.now(),
        source: 'workflow',
      });
      await tick();
      if (!controller.signal.aborted) navigate(routeStore.value.path + '/lesson?record=' + id);
    } catch {
      if (!controller.signal.aborted) errorMsg.value = w.value.error;
    } finally {
      busy.value = false;
    }
  }
  return () => (
    <section className="site-page">
      <div className="site-head">
        <div>
          <a href="/writing/ai-teachers" className="site-btn sm" style={View.style('margin-bottom:8px;')}>
            <ArrowLeft size={14} />
            {s.value.writingTeachersTitle}
          </a>
          <h1>{kind.value === 'task1' ? s.value.task1Teacher : s.value.task2Teacher}</h1>
          <p>{kind.value === 'task1' ? s.value.task1LessonHint : s.value.task2LessonHint}</p>
        </div>
      </div>
      {errorMsg.value ? (
        <div role="alert" className="site-alert error">
          {errorMsg.value}
        </div>
      ) : null}
      <WorkflowPipelineBar meta={wfMeta.value} />
      <div className="site-panel" style={View.style('display:grid;gap:12px;max-width:720px;')}>
        <label className="site-field">
          <span>{s.value.topic}</span>
          <input
            disabled={busy.value}
            maxLength={2000}
            onKeyDown={(event) => {
              if (event.ctrlKey && event.key === 'Enter') void generateLesson();
            }}
            value={lessonTopic.value ?? ''}
            onInput={(__event) => {
              lessonTopic.value = View.inputValue(__event.currentTarget, lessonTopic.value);
            }}
          />
        </label>
        {kind.value === 'task1' ? (
          <WritingImage
            value={imageBase64.value}
            update={(v) => (imageBase64.value = v)}
            disabled={busy.value}
            processing={processing.value}
            bind_processing={(__next) => {
              processing.value = __next;
            }}
          />
        ) : (
          <label className="site-field">
            <span>{w.value.viewpoint}</span>
            <textarea
              rows={3}
              disabled={busy.value}
              maxLength={1200}
              value={viewpoint.value ?? ''}
              onInput={(__event) => {
                viewpoint.value = View.inputValue(__event.currentTarget, viewpoint.value);
              }}
            />
          </label>
        )}
        <label className="site-field">
          <span>{w.value.instructions}</span>
          <textarea
            rows={3}
            disabled={busy.value}
            maxLength={1500}
            value={customInstructions.value ?? ''}
            onInput={(__event) => {
              customInstructions.value = View.inputValue(__event.currentTarget, customInstructions.value);
            }}
          />
        </label>
        <button
          disabled={busy.value || processing.value || !lessonTopic.value.trim()}
          onClick={generateLesson}
          className="site-btn primary"
        >
          <WandSparkles size={15} />
          {s.value.generateLesson}
        </button>
      </div>
    </section>
  );
});
export default WritingTeacherSetupPage;
