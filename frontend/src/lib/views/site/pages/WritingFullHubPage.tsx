import * as View from '../../../react/view';
import { onDestroy, tick } from '../../../react/view';
import { ArrowLeft, CirclePlay, FileCheck2, Plus } from 'lucide-react';
import { siteText as s } from '../../../i18n/site';
import { navigate, routeStore } from '../../../router';
import { links } from '../../../site/navigation';
import { countWords } from '../../../site/storage';
import { apiClient } from '../../../api';
import { writingText as w } from '../../../i18n/writing';
import { createWritingDraft, visuals, essays, topics } from '../../../site/writingWorkflow';
import WritingOptions from './WritingOptions';
import WorkflowPipelineBar from '../../../components/site/WorkflowPipelineBar';
import type {
  ExtendedSiteState,
  WritingTaskDraft,
  WritingTask1Type,
  WritingTask2Type,
  WorkflowRunMeta,
} from '../../../site/types';
type ViewProps = { ext: ExtendedSiteState };
const WritingFullHubPage = View.component<ViewProps>(function WritingFullHubPage(__input) {
  const ext = View.prop(__input, 'ext');
  const setId = View.computed(() => routeStore.value.params.id ?? '');

  const latest = View.computed(() => ext.value.writingDrafts.find((draft) => /^ft[12]-/.test(draft.id))?.id.slice(4));
  const pair = View.computed(() => setId.value || latest.value);
  const t1 = View.computed(() => ext.value.writingDrafts.find((d) => d.id === 'ft1-' + pair.value));
  const t2 = View.computed(() => ext.value.writingDrafts.find((d) => d.id === 'ft2-' + pair.value));

  const name = View.state('');
  const type1 = View.state<WritingTask1Type>('random');
  const type2 = View.state<WritingTask2Type>('opinion');
  const topic = View.state('all');
  const instructions = View.state('');
  const sample = View.state(false);
  const busy = View.state(false);
  const failed = View.state(false);
  const meta = View.state<WorkflowRunMeta | null>(null);
  const controller = new AbortController();

  onDestroy(() => controller.abort());

  async function createFullSet() {
    if (busy.value) return;
    const sid = crypto.randomUUID();
    const settings = sample.value
      ? null
      : {
          csrfToken: apiClient.getCsrfToken(),
          signal: controller.signal,
          maxRetries: ext.value.aiRetryLimit,
          onUpdate: (value: WorkflowRunMeta) => (meta.value = value),
        };
    busy.value = true;
    failed.value = false;
    meta.value = null;
    try {
      const d1 = await createWritingDraft(
        { kind: 'task1', subType: type1.value },
        'Task 1',
        instructions.value.trim(),
        settings,
      );
      if (!d1) throw new Error('Incomplete Task 1');
      if (controller.signal.aborted || setId.value) return;
      const d2 = await createWritingDraft(
        { kind: 'task2', subType: type2.value },
        topic.value,
        instructions.value.trim(),
        settings,
      );
      if (!d2) throw new Error('Incomplete Task 2');
      if (controller.signal.aborted || setId.value) return;
      const setName = name.value.trim() || s.value.fullSetTitle + ' · ' + sid.slice(0, 8);
      ext.value.writingDrafts.unshift(
        { ...d2, id: 'ft2-' + sid, taskKind: 'full_t2', setName, topic: setName + ' · ' + d2.topic },
        { ...d1, id: 'ft1-' + sid, taskKind: 'full_t1', setName, topic: setName + ' · Task 1' },
      );
      await tick();
      if (!controller.signal.aborted) navigate('/writing/full/' + sid);
    } catch {
      if (!controller.signal.aborted) failed.value = true;
    } finally {
      busy.value = false;
    }
  }

  function editorHref(item: WritingTaskDraft): string {
    const base =
      item.taskKind === 'task1' || item.taskKind === 'full_t1' ? '/writing/chart/doing' : '/writing/task2/doing';
    return `${base}?id=${encodeURIComponent(item.id)}`;
  }
  return () => (
    <section className="site-page">
      <div className="site-head">
        <div>
          <button
            onClick={() => navigate(links.writing)}
            className="site-btn sm"
            style={View.style('margin-bottom:8px;')}
          >
            <ArrowLeft size={14} />
            {s.value.writing}
          </button>
          <h1>{setId.value && t1.value?.setName ? t1.value.setName : s.value.fullSetTitle}</h1>
          <p>{w.value.fullHint}</p>
        </div>
        {setId.value ? (
          <a href="/writing/full" className="site-btn sm">
            <Plus size={14} />
            {s.value.createFullSet}
          </a>
        ) : null}
      </div>
      {!setId.value ? (
        <>
          <div className="site-panel">
            <div className="site-grid-2">
              <label className="site-field">
                <span>{'Task 1'}</span>
                <select
                  disabled={busy.value}
                  value={type1.value ?? ''}
                  onChange={(__event) => {
                    type1.value = View.inputValue(__event.currentTarget, type1.value);
                  }}
                >
                  {View.items(['random', ...visuals]).map((item, __index) => (
                    <View.Fragment key={View.keyFor(__index)}>{<option value={item}>{item}</option>}</View.Fragment>
                  ))}
                </select>
              </label>
              <label className="site-field">
                <span>{'Task 2'}</span>
                <select
                  disabled={busy.value}
                  value={type2.value ?? ''}
                  onChange={(__event) => {
                    type2.value = View.inputValue(__event.currentTarget, type2.value);
                  }}
                >
                  {View.items(['random', 'opinion', ...essays]).map((item, __index) => (
                    <View.Fragment key={View.keyFor(__index)}>
                      {<option value={item}>{item.replaceAll('_', ' ')}</option>}
                    </View.Fragment>
                  ))}
                </select>
              </label>
              <label className="site-field">
                <span>{w.value.name}</span>
                <input
                  maxLength={120}
                  disabled={busy.value}
                  value={name.value ?? ''}
                  onInput={(__event) => {
                    name.value = View.inputValue(__event.currentTarget, name.value);
                  }}
                />
              </label>
              <label className="site-field">
                <span>
                  {'Task 2 · '}
                  {s.value.topic}
                </span>
                <select
                  disabled={busy.value}
                  value={topic.value ?? ''}
                  onChange={(__event) => {
                    topic.value = View.inputValue(__event.currentTarget, topic.value);
                  }}
                >
                  {View.items(topics).map((item, __index) => (
                    <View.Fragment key={View.keyFor(__index)}>{<option value={item}>{item}</option>}</View.Fragment>
                  ))}
                </select>
              </label>
            </div>
            <WritingOptions
              disabled={busy.value}
              sample={sample.value}
              bind_sample={(__next) => {
                sample.value = __next;
              }}
              instructions={instructions.value}
              bind_instructions={(__next) => {
                instructions.value = __next;
              }}
            />
            <button disabled={busy.value} onClick={createFullSet} className="site-btn primary">
              <Plus size={14} />
              {s.value.createFullSet}
            </button>
            <WorkflowPipelineBar meta={meta.value} />
            {failed.value ? (
              <p role="alert" className="site-alert error">
                {w.value.error}
              </p>
            ) : null}
          </div>
          <div className="site-list">
            {View.items(ext.value.writingDrafts.filter((d) => d.taskKind === 'full_t1' && d.id.startsWith('ft1-'))).map(
              (draft, __index) => (
                <View.Fragment key={View.keyFor(__index)}>
                  {
                    <a href={'/writing/full/' + encodeURIComponent(draft.id.slice(4))} className="site-list-row">
                      {draft.setName || draft.topic}
                    </a>
                  }
                </View.Fragment>
              ),
            )}
          </div>
        </>
      ) : (
        <div className="site-grid-2">
          {View.items([
            { label: 'Task 1 (20 min · ≥150 words)', item: t1.value },
            { label: 'Task 2 (40 min · ≥250 words)', item: t2.value },
          ]).map((slot, __index) => (
            <View.Fragment key={View.keyFor(__index)}>
              {
                <article className="site-panel" style={View.style('display:grid;gap:12px;')}>
                  <div className="site-row" style={View.style('justify-content:space-between;')}>
                    <strong>{slot.label}</strong>
                    <span className={View.classes('site-pill', Boolean(slot.item?.feedback) && 'green')}>
                      {slot.item?.feedback
                        ? s.value.done
                        : slot.item?.response.trim()
                          ? s.value.resumeAttempt
                          : s.value.pending}
                    </span>
                  </div>
                  {slot.item ? (
                    <>
                      <p className="site-note">{slot.item.prompt}</p>
                      <span className="site-note">
                        {countWords(slot.item.response)} {s.value.wordCounter}
                      </span>
                      <div className="site-row">
                        <button onClick={() => navigate(editorHref(slot.item!))} className="site-btn primary sm">
                          <CirclePlay size={13} />
                          {s.value.openEditor}
                        </button>
                        <button
                          onClick={() => navigate(`/writing/correction?id=${encodeURIComponent(slot.item!.id)}`)}
                          className="site-btn sm"
                        >
                          <FileCheck2 size={13} />
                          {s.value.openCorrection}
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="site-empty">{s.value.noData}</div>
                  )}
                </article>
              }
            </View.Fragment>
          ))}
        </div>
      )}
    </section>
  );
});
export default WritingFullHubPage;
