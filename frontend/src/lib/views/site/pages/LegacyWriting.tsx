import {localeStore} from '../../../i18n'
import {historyActions, HistoryActions} from './historyActions'
import * as View from '../../../react/view';
import './LegacyWriting.css';
import { sessionFetch } from '../../../api/session-fetch';
import { ArrowLeft, Star, ChevronLeft, ChevronRight } from 'lucide-react';
import { writingText as w } from '../../../i18n/writing';
import type { WritingTaskDraft } from '../../../site/types';
import WritingOutline from './WritingOutline';
import WritingReport from './WritingReport';
import { authStore } from '../../../auth';
import { routeStore } from '../../../router';
import { siteText as s } from '../../../i18n/site';
import { serviceFor, type WritingService } from '../../../site/writingFlow';
import { writingFlow as f } from '../../../i18n/writingFlow';

type RecordItem = {
  id: number;
  title: string;
  task: 'task1' | 'task2';
  favorite: boolean;
  created_at: string;
  service_type: 'correction' | 'task1_teacher' | 'task2_teacher' | 'opinion_drill' | 'typing_chat';
  content?: Record<string, unknown>;
};
type ViewProps = {
  kind: 'all' | 'task1' | 'task2';
  favorites: boolean;
  hasLocal: boolean;
  service: WritingService;
  term: string;
};
const LegacyWriting = View.component<ViewProps>(function LegacyWriting(__input) {
  const kind = View.prop(__input, 'kind');
  const favorites = View.prop(__input, 'favorites');
  const hasLocal = View.prop(__input, 'hasLocal');
  const service = View.prop(__input, 'service');
  const term = View.prop(__input, 'term');
  const id = View.computed(() => routeStore.value.query.legacy);
  const items = View.state<RecordItem[]>([]);
  const failed = View.state(false);
  const loading = View.state(false);
  const retry = View.state(0);
  const actions=historyActions('writing')
 const showHidden=View.state(false)
 const filtered = View.computed(() =>
    items.value.filter(
      (item) =>
        (kind.value === 'all' || item.task === kind.value) &&
        (showHidden.value||!actions.hidden(item)) && (!favorites.value || actions.starred(item)) &&
        (service.value === 'all' || service.value === serviceFor(item.service_type)) &&
        item.title.toLowerCase().includes(term.value),
    ).sort(actions.sort),
  );

  const content = View.computed(() => items.value[0]?.content);
  const essay = View.computed((): WritingTaskDraft | null => {
    const item = items.value[0];
    if (!item || item.service_type !== 'correction' || !content.value || !content.value.result) return null;
    return {
      id: String(item.id),
      topic: item.title,
      taskKind: item.task,
      subType: 'manual',
      prompt: String(content.value.prompt ?? ''),
      response: String(content.value.text ?? ''),
      feedback: typeof content.value.result === 'string' ? content.value.result : JSON.stringify(content.value.result),
      updatedAt: Date.parse(item.created_at),
      submittedAt: null,
      source: 'workflow',
    };
  });
  function object(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  }
  const parts = View.computed(() => {
    const list: { label: string; value?: unknown; outline?: string[] }[] = [];
    const add = (label: string, value: unknown) => {
      if (value != null && value !== '') list.push({ label, value });
    };
    const first = object(content.value?.part1);
    const second = object(content.value?.part2);
    const last = object(content.value?.part3);
    add(w.value.analysis, first.question_analysis);
    add(w.value.structure, first.structure);
    if (!first.question_analysis && !first.structure) add(w.value.outline, content.value?.part1);

    add(w.value.opening, second.opening);
    add(w.value.overview, second.intro_overview);
    add(w.value.arguments, second.arguments ?? second.body_paragraphs);
    add(w.value.closing, second.closing);
    if (!second.opening && !second.intro_overview && !second.arguments && !second.body_paragraphs && !second.closing) {
      add(w.value.paragraphs, content.value?.part2);
    }

    add(w.value.template, last.template_analysis ?? last.template_analysis_en);
    const paragraphs = object(first.structure).paragraphs;
    if (Array.isArray(paragraphs) && items.value[0]?.task === 'task2') {
      const outline = paragraphs
        .map((entry) => {
          const row = object(entry);
          return [row.name_en, row.name_zh, row.content_guide_en, row.content_guide_zh]
            .filter((part) => typeof part === 'string' && part.trim())
            .join('\n');
        })
        .filter(Boolean);
      if (outline.length) list.push({ label: w.value.logic, outline });
    }
    const summary = Object.fromEntries(
      Object.entries(last).filter(
        ([key, value]) => !['template_analysis', 'template_analysis_en'].includes(key) && value != null && value !== '',
      ),
    );
    if (Object.keys(summary).length) add(w.value.sampleEssay, summary);
    else if (!Object.keys(last).length) add(w.value.sampleEssay, content.value?.part3);
    return list;
  });
  const current = View.editable(() => (parts.value.length ? 0 : -1));
  const topicOpen = View.state(false);

  View.watch(() => {
    const user = authStore.value.user?.id;
    const requested = id.value;
    void retry.value;
    items.value = [];
    loading.value = false;
    failed.value = false;
    if (!user) return;
    const controller = new AbortController();
    const { signal } = controller;
    loading.value = true;
    async function load() {
      try {
        if (requested !== undefined && !/^[1-9]\d*$/.test(requested)) throw new Error('Invalid record');
        const url = '/api/v1/writing/history' + (requested ? '/' + requested : '');
        const response = await sessionFetch(url, {
          signal,
          cache: 'no-store',
          credentials: 'same-origin',
          redirect: 'error',
        });
        if (!response.ok) throw new Error('History unavailable');
        const data = await response.json();
        const list = requested ? [data] : data.records;
        if (
          !Array.isArray(list) ||
          !list.every((v) => Number.isSafeInteger(v?.id)) ||
          (requested && (String(data.id) !== requested || !data.content))
        )
          throw new Error('Invalid history');
        if (!signal.aborted && authStore.value.user?.id === user) items.value = list;
      } catch {
        if (!signal.aborted) failed.value = true;
      } finally {
        if (!signal.aborted) loading.value = false;
      }
    }
    void load();
    return () => controller.abort();
  });

  function heading(key: string) {
    if (key === 'text') return s.value.essayBody;
    if (key === 'prompt') return s.value.essayPrompt;
    if (key === 'topic') return s.value.topic;
    if (key === 'result') return s.value.writingCorrection;
    if (key === 'original_topic') return s.value.essayPrompt;
    if (key === 'synonymsMap') return s.value.corrTabVocab;
    return key.replaceAll('_', ' ');
  }
  return () =>
    (() => {
      const block = (value: unknown) => (
        <>
          {Array.isArray(value) ? (
            <ol className="view-legacywriting">
              {View.items(value).map((child, __index) => (
                <View.Fragment key={View.keyFor(__index)}>
                  {<li className="view-legacywriting">{block(child)}</li>}
                </View.Fragment>
              ))}
            </ol>
          ) : (
            <>
              {value && typeof value === 'object' ? (
                <>
                  {View.items(Object.entries(value)).map(([key, child], __index) => (
                    <View.Fragment key={View.keyFor(__index)}>
                      {
                        <>
                          {child != null && child !== '' && key !== 'task_type' ? (
                            <div className={View.classes('field', 'view-legacywriting')}>
                              {key === 'explanation_steps' && Array.isArray(child) ? (
                                <>
                                  <strong>{w.value.arguments}</strong>
                                  {child.map((entry, index) => {
                                    const { step_name, en, zh, ...detail } = object(entry);
                                    return (
                                      <details className="writing-step" key={index} open={index === 0}>
                                        <summary>{index + 1} · {String(step_name || w.value.arguments)}</summary>
                                        {typeof en === 'string' && <p lang="en">{en}</p>}
                                        {typeof zh === 'string' && <p lang="zh">{zh}</p>}
                                        {Object.keys(detail).length ? block(detail) : null}
                                        {typeof entry === 'string' && <p>{entry}</p>}
                                      </details>
                                    );
                                  })}
                                </>
                              ) : (
                                <>
                                  <strong className="view-legacywriting">{heading(key)}</strong>
                                  {block(child)}
                                </>
                              )}
                            </div>
                          ) : null}
                        </>
                      }
                    </View.Fragment>
                  ))}
                </>
              ) : (
                <p className="view-legacywriting">{String(value ?? '')}</p>
              )}
            </>
          )}
        </>
      );
      return (
        <>
          {id.value !== undefined ? (
            <a href="/writing/ai-teachers/records" className={View.classes('site-btn sm', 'view-legacywriting')}>
              <ArrowLeft size={14} />
              {s.value.writingRecordsTitle}
            </a>
          ) : null}
          {loading.value ? (
            <p role="status" className={View.classes('site-note', 'view-legacywriting')}>
              {s.value.loading}
            </p>
          ) : (
            <>
              {failed.value ? (
                <div role="alert" className={View.classes('site-alert error', 'view-legacywriting')}>
                  {s.value.historyFailed}{' '}
                  <button onClick={() => retry.value++} className={View.classes('site-btn sm', 'view-legacywriting')}>
                    {s.value.retry}
                  </button>
                </div>
              ) : (
                <>
                  {id.value !== undefined ? (
                    <>
                      {items.value[0] && authStore.value.user ? (
                        <>
                          <div className={View.classes('site-head', 'view-legacywriting')}>
                            <div className="view-legacywriting">
                              <h1 className="view-legacywriting">{items.value[0].title}</h1>
 <HistoryActions actions={actions} item={items.value[0]} source={content.value} essay={essay.value}/>
                              <span className={View.classes('site-note', 'view-legacywriting')}>
                                {items.value[0].created_at.slice(0, 10)}
                              </span>
                            </div>
                            {parts.value.length ? (
                              <>
                                <div className={View.classes('site-row', 'view-legacywriting')}>
                                  <button
                                    aria-label={s.value.lessonPrev}
                                    disabled={current.value <= 0}
                                    onClick={() => current.value--}
                                    className={View.classes('site-btn sm', 'view-legacywriting')}
                                  >
                                    <ChevronLeft size={16} />
                                  </button>
                                  <span aria-live="polite" className="view-legacywriting">
                                    {parts.value[current.value]?.label}
                                    {' · '}
                                    {current.value + 1}
                                    {' / '}
                                    {parts.value.length}
                                  </span>
                                  <button
                                    aria-label={s.value.lessonNext}
                                    disabled={current.value >= parts.value.length - 1}
                                    onClick={() => current.value++}
                                    className={View.classes('site-btn sm', 'view-legacywriting')}
                                  >
                                    <ChevronRight size={16} />
                                  </button>
                                </div>
                                <button
                                  aria-expanded={topicOpen.value}
                                  onClick={() => (topicOpen.value = !topicOpen.value)}
                                  className={View.classes('site-btn sm', 'view-legacywriting')}
                                >
                                  {s.value.lessonTopic}
                                </button>
                              </>
                            ) : null}
                          </div>
                          {essay.value ? (
                            <WritingReport
                              draft={essay.value}
                              analysis={true}
                              actions={() => (
                                <>
                                  {content.value?.synonymsMap ? (
                                    <details className="view-legacywriting">
                                      <summary className="view-legacywriting">{s.value.corrTabVocab}</summary>
                                      {block(content.value.synonymsMap)}
                                    </details>
                                  ) : null}
                                </>
                              )}
                            />
                          ) : (
                            <>
                              {parts.value.length ? (
                                (() => {
                                  const section = parts.value[current.value];
                                  return (
                                    <article className={View.classes('site-panel lesson', 'view-legacywriting')}>
                                      {topicOpen.value ? (
                                        <p className={View.classes('site-alert info', 'view-legacywriting')}>
                                          {String(
                                            content.value?.original_topic ||
                                              content.value?.topic ||
                                              items.value[0].title,
                                          )}
                                        </p>
                                      ) : null}
                                      <h2 className="view-legacywriting">{section?.label}</h2>
                                      {section?.outline ? (
                                        <WritingOutline
                                          title={String(
                                            content.value?.original_topic ||
                                              content.value?.topic ||
                                              items.value[0].title,
                                          )}
                                          lines={section.outline}
                                        />
                                      ) : (
                                        <>
                                          {section?.label === w.value.sampleEssay ? (
                                            <div className={View.classes('site-grid-2', 'view-legacywriting')}>
                                              <div className="view-legacywriting">
                                                <strong className="view-legacywriting">{s.value.keyVocab}</strong>
                                                {block(
                                                  object(section.value).section_summary ??
                                                    object(section.value).vocabulary,
                                                )}
                                              </div>
                                              <div className="view-legacywriting">
                                                <strong className="view-legacywriting">{s.value.lessonSample}</strong>
                                                {block(
                                                  Object.fromEntries(
                                                    Object.entries(object(section.value)).filter(
                                                      ([key]) => key !== 'section_summary' && key !== 'vocabulary',
                                                    ),
                                                  ),
                                                )}
                                              </div>
                                            </div>
                                          ) : (
                                            <>{block(section?.value)}</>
                                          )}
                                        </>
                                      )}
                                    </article>
                                  );
                                })()
                              ) : (
                                <article className={View.classes('site-panel', 'view-legacywriting')}>
                                  {block(content.value)}
                                </article>
                              )}
                            </>
                          )}
                        </>
                      ) : (
                        <div className={View.classes('site-empty', 'view-legacywriting')}>{s.value.noData}</div>
                      )}
                    </>
                  ) : (
                    <>
                       {items.value.some(actions.hidden)&&<button className="site-btn sm" aria-pressed={showHidden.value} onClick={()=>showHidden.value=!showHidden.value}>{localeStore.value.startsWith('zh')?'包含已隐藏记录':'Include hidden'}</button>}
 {filtered.value.length && authStore.value.user ? (
                        <>
                          <h2 className="view-legacywriting">{s.value.pastWriting}</h2>
                          <div className={View.classes('site-list', 'view-legacywriting')}>
                            {View.items(filtered.value).map((item, __index) => (
                              <View.Fragment key={View.keyFor(item.id)}>
                                {
                                  <a
                                    href={'/writing/ai-teachers/records?legacy=' + item.id}
                                    className={View.classes('site-list-row', 'view-legacywriting')}
                                  >
                                    <div className="view-legacywriting">
                                      <strong className="view-legacywriting">{item.title}</strong>
                                      {actions.starred(item) ? <Star size={13} fill="#d97706" /> : null}
                                      <div className={View.classes('site-note', 'view-legacywriting')}>
                                        {item.created_at.slice(0, 10)}
                                        {' · '}
                                        {item.task === 'task1' ? 'Task 1' : 'Task 2'}
                                        {' · '}
                                        {item.service_type === 'opinion_drill' ? f.value.drill
                                          : item.service_type === 'typing_chat' ? f.value.chat
                                          : item.service_type === 'correction' ? s.value.writingCorrection : s.value.tabLessons}
                                      </div>
                                    </div>
                                    <span className={View.classes('site-pill blue', 'view-legacywriting')}>
                                      {s.value.recordDetail}
                                    </span>
                                  </a>
                                }
                              </View.Fragment>
                            ))}
                          </div>
                        </>
                      ) : (
                        <>
                          {!hasLocal.value ? (
                            <div className={View.classes('site-empty', 'view-legacywriting')}>{s.value.noData}</div>
                          ) : null}
                        </>
                      )}
                    </>
                  )}
                </>
              )}
            </>
          )}
        </>
      );
    })();
});
export default LegacyWriting;
