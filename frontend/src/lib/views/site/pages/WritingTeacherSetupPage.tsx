import { createLessonGenerator } from './lessonGenerator';
import { localeStore } from '../../../i18n';
import * as View from '../../../react/view';
import { ArrowLeft, WandSparkles } from 'lucide-react';
import { routeStore } from '../../../router';
import { writingText as w } from '../../../i18n/writing';
import WritingImage from './WritingImage';
import WritingModel from './WritingModel';
import { prompts } from '../../../site/writingFlow';
import { writingFlow as f } from '../../../i18n/writingFlow';
import WorkflowPipelineBar from '../../../components/site/WorkflowPipelineBar';
import { siteText as s } from '../../../i18n/site';
import type { ExtendedSiteState } from '../../../site/types';
type ViewProps = { ext: ExtendedSiteState };
const WritingTeacherSetupPage = View.component<ViewProps>(function WritingTeacherSetupPage(__input) {
  const ext = View.prop(__input, 'ext');
  const kind = View.computed(() =>
    routeStore.value.path === '/writing/task1-ai-teacher' ? 'task1' : 'task2',
  );
  const zh = View.computed(() => localeStore.value.startsWith('zh'));
  const {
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
  } = createLessonGenerator(
    () => ext.value,
    () => kind.value,
  );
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
      {preview.value && (
        <article className="site-panel">
          <h2>
            {preview.value.title} · {s.value.outline}
          </h2>
          <p>{preview.value.introduction}</p>
          <ol>
            {preview.value.outline.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ol>
          {busy.value && (
            <p role="status">{zh.value ? '正在根据提纲生成详细讲解…' : 'Preparing the detailed lesson…'}</p>
          )}
        </article>
      )}
      <div className="site-panel" style={View.style('display:grid;gap:12px;max-width:720px;')}>
        <label className="site-field">
          <span>{s.value.topic}</span>
          <textarea
            rows={4}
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
        <details open>
          <summary>{f.value.examples}</summary>
          <div className="site-list">
            {prompts[kind.value].map((prompt) => (
              <button
                type="button"
                key={prompt}
                disabled={busy.value}
                className="site-list-row"
                style={{ textAlign: 'left', lineHeight: 1.6, whiteSpace: 'normal' }}
                onClick={() => (lessonTopic.value = prompt)}
              >
                {prompt}
              </button>
            ))}
          </div>
        </details>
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
        <WritingModel ext={ext.value} />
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
