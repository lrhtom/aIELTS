import * as View from '../../../react/view';
import { onDestroy, tick } from '../../../react/view';
import { ArrowLeft, PenLine, WandSparkles } from 'lucide-react';
import { apiClient } from '../../../api';
import { siteText as s } from '../../../i18n/site';
import { navigate, routeStore } from '../../../router';
import { links } from '../../../site/navigation';
import { writingPath } from '../../../site/bank';
import { countWords } from '../../../site/storage';
import { assessEssay, setLink } from '../../../site/writingWorkflow';
import { writingText as w } from '../../../i18n/writing';
import WritingImage from './WritingImage';
import WritingReport from './WritingReport';
import WorkflowPipelineBar from '../../../components/site/WorkflowPipelineBar';
import type { ExtendedSiteState, WorkflowRunMeta } from '../../../site/types';
type ViewProps = { ext: ExtendedSiteState };
const WritingCorrectionPage = View.component<ViewProps>(function WritingCorrectionPage(__input) {
  const ext = View.prop(__input, 'ext');

  const analysis = View.computed(() => routeStore.value.path === '/writing/analysis');
  const fromBank = View.computed(() => routeStore.value.query.bankId !== undefined);
  const targetId = View.computed(() => routeStore.value.query.bankId ?? routeStore.value.query.id);
  const essays = View.computed(() =>
    ext.value.writingDrafts.filter((d) => ['task1', 'task2', 'full_t1', 'full_t2'].includes(d.taskKind)),
  );
  const draft = View.computed(() => essays.value.find((d) => d.id === targetId.value));
  const back = View.computed(() =>
    fromBank.value
      ? '/practice/ai/bank?skill=writing'
      : routeStore.value.query.from === 'records'
        ? '/writing/ai-teachers/records'
        : routeStore.value.query.from === 'teachers'
          ? '/writing/ai-teachers'
          : setLink(draft.value) || links.writing,
  );
  const taskKind = View.state<'task1' | 'task2'>('task2');
  const prompt = View.state('');
  const response = View.state('');
  const imageBase64 = View.state('');
  const processing = View.state(false);
  const essayLink = (id: string) =>
    '/writing/correction?id=' +
    encodeURIComponent(id) +
    (routeStore.value.query.from === 'teachers' ? '&from=teachers' : '');

  async function saveEssay() {
    if (!response.value.trim() || processing.value) return;
    const id = crypto.randomUUID();
    ext.value.writingDrafts.unshift({
      id,
      taskKind: taskKind.value,
      subType: 'manual',
      topic: (prompt.value.trim() || response.value.trim()).slice(0, 80),
      prompt: prompt.value.trim(),
      imageBase64: taskKind.value === 'task1' && imageBase64.value ? imageBase64.value : undefined,
      response: response.value.trim(),
      updatedAt: Date.now(),
      submittedAt: null,
      feedback: '',
      source: 'local',
    });
    await tick();
    navigate(essayLink(id));
  }
  const pageLink = View.computed(
    () =>
      (analysis.value ? '/writing/correction?' : '/writing/analysis?') +
      (fromBank.value ? 'bankId=' : 'id=') +
      encodeURIComponent(targetId.value ?? '') +
      (routeStore.value.query.from ? '&from=' + encodeURIComponent(routeStore.value.query.from) : ''),
  );
  const words = View.computed(() => (draft.value ? countWords(draft.value.response) : 0));

  const controller = new AbortController();

  onDestroy(() => controller.abort());
  const wfMeta = View.state<WorkflowRunMeta | null>(null);
  const busy = View.state(false);
  const errorMsg = View.state('');

  function backToEditor() {
    if (!draft.value) return navigate(back.value);
    return navigate(writingPath(draft.value, true, fromBank.value));
  }

  async function requestAssess() {
    const item = draft.value;
    if (!item || busy.value || !item.response.trim()) return;
    busy.value = true;
    errorMsg.value = '';
    try {
      const res = await assessEssay(item, {
        signal: controller.signal,
        csrfToken: apiClient.getCsrfToken(),
        onUpdate: (m) => (wfMeta.value = m),
        maxRetries: ext.value.aiRetryLimit,
      });
      if (controller.signal.aborted || draft.value !== item) return;
      if (!res.ok || !res.data) throw new Error('Assessment unavailable');
      item.feedback = res.data;
      item.submittedAt = Date.now();
      if (!analysis.value) {
        await tick();
        if (!controller.signal.aborted) navigate(pageLink.value);
      }
    } catch {
      if (!controller.signal.aborted) errorMsg.value = w.value.error;
    } finally {
      busy.value = false;
    }
  }
  return () => {
    const visibleDraft = draft.value;
    return (
      <section className="site-page">
        <div className="site-head">
          <div>
            <button
              onClick={() => navigate(back.value)}
              className="site-btn sm"
              style={View.style('margin-bottom:8px;')}
            >
              <ArrowLeft size={14} />
              {s.value.back}
            </button>
            <h1>{analysis.value ? s.value.writing + ' · ' + s.value.analysis : s.value.correctionTitle}</h1>
            <p>{s.value.correctionSubtitle}</p>
          </div>
          {visibleDraft ? (
            <div className="site-row">
              <button onClick={backToEditor} className="site-btn sm">
                <PenLine size={14} />
                {s.value.editEssay}
              </button>
              <a href={pageLink.value} className="site-btn primary sm">
                {analysis.value ? s.value.returnResult : s.value.reviewAnswers}
              </a>
            </div>
          ) : null}
        </div>
        {errorMsg.value ? (
          <div role="alert" className="site-alert error">
            {errorMsg.value}
          </div>
        ) : null}
        <WorkflowPipelineBar meta={wfMeta.value} />
        {visibleDraft ? (
          <>
            <div className="site-stat-bar">
              <div className="site-stat">
                <span>{s.value.statWords}</span>
                <strong>{words.value}</strong>
              </div>
              <div className="site-stat">
                <span>{'Task'}</span>
                <strong style={View.style('font-size:16px;')}>{visibleDraft.taskKind.toUpperCase()}</strong>
              </div>
              <div className="site-stat">
                <span>{s.value.pendingGrade}</span>
                <strong style={View.style('font-size:16px;')}>
                  {visibleDraft.feedback ? s.value.done : s.value.pending}
                </strong>
              </div>
              <div className="site-stat">
                <span>{'Source'}</span>
                <strong style={View.style('font-size:16px;')}>{visibleDraft.source}</strong>
              </div>
            </div>
            <WritingReport
              draft={visibleDraft}
              analysis={analysis.value}
              actions={() => (
                <div className="site-row">
                  <button
                    disabled={busy.value || !visibleDraft.response.trim()}
                    onClick={requestAssess}
                    className="site-btn primary sm"
                  >
                    <WandSparkles size={14} />
                    {s.value.requestAssess}
                  </button>
                  {setLink(visibleDraft) ? (
                    <a href={setLink(visibleDraft)} className="site-btn sm">
                      {w.value.fullSet}
                    </a>
                  ) : null}
                </div>
              )}
            />
          </>
        ) : (
          <>
            {targetId.value === undefined && !analysis.value ? (
              <div className="site-grid-2" style={View.style('align-items:start;')}>
                <div className="site-panel" style={View.style('display:grid;gap:14px;')}>
                  <label className="site-field">
                    <span>{s.value.essayType}</span>
                    <select
                      value={taskKind.value ?? ''}
                      onChange={(__event) => {
                        taskKind.value = View.inputValue(__event.currentTarget, taskKind.value);
                      }}
                    >
                      <option value="task1">{'Task 1'}</option>
                      <option value="task2">{'Task 2'}</option>
                    </select>
                  </label>
                  <label className="site-field">
                    <span>
                      {s.value.essayPrompt}
                      {' · '}
                      {w.value.optional}
                    </span>
                    <textarea
                      rows={3}
                      value={prompt.value ?? ''}
                      onInput={(__event) => {
                        prompt.value = View.inputValue(__event.currentTarget, prompt.value);
                      }}
                    />
                  </label>
                  {taskKind.value === 'task1' ? (
                    <WritingImage
                      value={imageBase64.value}
                      update={(image) => (imageBase64.value = image)}
                      processing={processing.value}
                      bind_processing={(__next) => {
                        processing.value = __next;
                      }}
                    />
                  ) : null}
                  {essays.value.length ? (
                    <>
                      <strong>{s.value.existingEssay}</strong>
                      {View.items(essays.value).map((item, __index) => (
                        <View.Fragment key={View.keyFor(item.id)}>
                          {
                            <a href={essayLink(item.id)} className="site-list-row">
                              {(item.prompt || item.topic).slice(0, 115)}
                            </a>
                          }
                        </View.Fragment>
                      ))}
                    </>
                  ) : null}
                </div>
                <div className="site-panel" style={View.style('display:grid;gap:14px;')}>
                  <label className="site-field">
                    <span>{s.value.essayBody}</span>
                    <textarea
                      rows={12}
                      value={response.value ?? ''}
                      onInput={(__event) => {
                        response.value = View.inputValue(__event.currentTarget, response.value);
                      }}
                    />
                  </label>
                  <div className="site-row">
                    <span className="site-note">
                      {countWords(response.value)} {s.value.wordCounter}
                    </span>
                    <button
                      disabled={processing.value || !response.value.trim()}
                      onClick={saveEssay}
                      className="site-btn primary"
                    >
                      {s.value.openEssay}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="site-empty">{s.value.noData}</div>
            )}
          </>
        )}
      </section>
    );
  };
});
export default WritingCorrectionPage;
