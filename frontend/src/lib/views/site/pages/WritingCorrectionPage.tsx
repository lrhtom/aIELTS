import { recordAssessment } from '../../../site/assessmentHistory';
import * as View from '../../../react/view';
import { onDestroy, tick } from '../../../react/view';
import { ArrowLeft, PenLine, WandSparkles } from 'lucide-react';
import { apiClient } from '../../../api';
import { siteText as s } from '../../../i18n/site';
import { navigate, routeStore } from '../../../router';
import { links } from '../../../site/navigation';
import { writingPath } from '../../../site/bank';
import { countWords } from '../../../site/storage';
import { minimumWords } from '../../../site/writingOptions';
import { assessEssay, setLink } from '../../../site/writingWorkflow';
import { writingText as w } from '../../../i18n/writing';
import { writingFlow as f } from '../../../i18n/writingFlow';
import { shortEssay, submissionPath } from '../../../site/writingFlow';
import WritingImage from './WritingImage';
import WritingReport from './WritingReport';
import WorkflowPipelineBar from '../../../components/site/WorkflowPipelineBar';
import type { ExtendedSiteState, WorkflowRunMeta } from '../../../site/types';
type ViewProps = { ext: ExtendedSiteState };
const WritingCorrectionPage = View.component<ViewProps>(function WritingCorrectionPage(__input) {
  const ext = View.prop(__input, 'ext');

  const analysis = View.computed(() => routeStore.value.path === '/writing/analysis');
  const settlement = View.computed(() => routeStore.value.path === '/writing/result');
  const fromBank = View.computed(() => routeStore.value.query.bankId !== undefined);
  const targetId = View.computed(() => routeStore.value.query.bankId ?? routeStore.value.query.id);
  const essays = View.computed(() =>
    ext.value.writingDrafts.filter((d) => ['task1', 'task2', 'full_t1', 'full_t2'].includes(d.taskKind)),
  );
  const draft = View.computed(() => essays.value.find((d) => d.id === targetId.value));
  const back = View.computed(() =>
    routeStore.value.query.mockId
      ? '/mock/' + encodeURIComponent(routeStore.value.query.mockId)
      : fromBank.value
      ? '/practice/ai/bank?skill=writing'
      : routeStore.value.query.from === 'records'
        ? '/writing/ai-teachers/records'
        : routeStore.value.query.from === 'teachers'
          ? '/writing/ai-teachers'
          : setLink(draft.value) || links.writing,
  );
  const taskKind = View.state<'task1' | 'task2'>('task2');
  const minimum = View.computed(() => minimumWords(taskKind.value));
  const prompt = View.state('');
  const response = View.state('');
  const imageBase64 = View.state('');
  const lastManualId = View.state('');
  const processing = View.state(false);
  const essayLink = (id: string) =>
    '/writing/correction?id=' +
    encodeURIComponent(id) +
    (routeStore.value.query.from === 'teachers' ? '&from=teachers' : '');

  async function saveEssay(assess: boolean) {
    if (!response.value.trim() || processing.value || busy.value) return;
    const image = taskKind.value === 'task1' && imageBase64.value ? imageBase64.value : undefined;
    const previous = essays.value.find((item) => item.id === lastManualId.value);
    if (previous && !previous.feedback && previous.prompt === prompt.value.trim()
      && previous.response === response.value.trim() && previous.taskKind === taskKind.value && previous.imageBase64 === image) {
      if (assess) await requestAssess(previous);
      else navigate(essayLink(previous.id));
      return;
    }
    const id = crypto.randomUUID();
    lastManualId.value = id;
    ext.value.writingDrafts.unshift({
      id,
      taskKind: taskKind.value,
      subType: 'manual',
      topic: (prompt.value.trim() || response.value.trim()).slice(0, 80),
      prompt: prompt.value.trim(),
      imageBase64: image,
      response: response.value.trim(),
      updatedAt: Date.now(),
      submittedAt: assess ? Date.now() : null,
      feedback: '',
      source: 'local',
    });
    await tick();
    if (controller.signal.aborted) return;
    const item = essays.value.find((entry) => entry.id === id);
    if (assess && item) await requestAssess(item);
    else navigate(essayLink(id));
  }
  const pageLink = View.computed(
    () =>
      (analysis.value ? '/writing/correction?' : '/writing/analysis?') +
      (fromBank.value ? 'bankId=' : 'id=') +
      encodeURIComponent(targetId.value ?? '') +
      (routeStore.value.query.from ? '&from=' + encodeURIComponent(routeStore.value.query.from) : '') +
      (routeStore.value.query.mockId ? '&mockId=' + encodeURIComponent(routeStore.value.query.mockId) : ''),
  );
  const words = View.computed(() => (draft.value ? countWords(draft.value.response) : 0));

  const controller = new AbortController();

  onDestroy(() => controller.abort());
  const wfMeta = View.state<WorkflowRunMeta | null>(null);
  const busy = View.state(false);
  const errorMsg = View.state('');

  function backToEditor() {
    if (!draft.value) return navigate(back.value);
    const link = writingPath(draft.value, true, fromBank.value);
    const mockId = routeStore.value.query.mockId;
    return navigate(mockId ? link + '&mockId=' + encodeURIComponent(mockId) : link);
  }

  async function requestAssess(item = draft.value) {
    if (!item || busy.value || !item.response.trim()) return;
    const manual = targetId.value === undefined;
    busy.value = true;
    errorMsg.value = '';
    try {
      const response = item.response;
      const res = await assessEssay(item, {
        signal: controller.signal,
        csrfToken: apiClient.getCsrfToken(),
        onUpdate: (m) => (wfMeta.value = m),
        maxRetries: ext.value.aiRetryLimit,
      });
      if (controller.signal.aborted || (manual ? targetId.value !== undefined : draft.value !== item)) return;
      if (!res.ok || !res.data) throw new Error('Assessment unavailable');
      if (item.response !== response) return;
      recordAssessment(item, response, res.data);
      item.submittedAt ??= Date.now();
      if (!analysis.value) {
        await tick();
        if (!controller.signal.aborted) navigate(manual ? essayLink(item.id).replace('/correction?', '/analysis?') : pageLink.value);
      }
    } catch {
      if (!controller.signal.aborted) errorMsg.value = w.value.error;
    } finally {
      busy.value = false;
    }
  }
  return () => {
    const visibleDraft = draft.value;
    const warning = visibleDraft && shortEssay(visibleDraft.taskKind, words.value);
    if (settlement.value) {
      const first = visibleDraft?.taskKind === 'task1' || visibleDraft?.taskKind === 'full_t1';
      return (
        <section className="site-page">
          <header className="site-head">
            <div>
              <a className="site-btn sm" href={back.value}><ArrowLeft size={14} />{s.value.back}</a>
              <h1>{f.value.title}</h1>
            </div>
          </header>
          {!visibleDraft?.submittedAt ? <div className="site-empty">{s.value.noData}</div> : (
            <article className="site-panel" style={{ maxWidth: 800, margin: '24px auto', display: 'grid', gap: 18 }}>
              <div className="site-row">
                <strong>{first ? 'Task 1' : 'Task 2'}</strong>
                <span className="site-pill blue">{words.value} / {first ? 150 : 250} {s.value.wordCounter}</span>
                <span className="site-note">{new Date(visibleDraft.submittedAt).toLocaleString()}</span>
              </div>
              <p>{visibleDraft.prompt || visibleDraft.topic}</p>
              {warning && <p role="alert" className="site-alert error">{f.value[warning]}</p>}
              <p className="site-note">{f.value.saved}</p>
              <details>
                <summary>{s.value.essayBody}</summary>
                <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{visibleDraft.response}</p>
              </details>
              <WorkflowPipelineBar meta={wfMeta.value} />
              {errorMsg.value && <div role="alert" className="site-alert error">{errorMsg.value}</div>}
              <div className="site-row">
                {visibleDraft.feedback ? <a href={pageLink.value} className="site-btn primary">{w.value.report}</a> : (
                  <button className="site-btn primary" disabled={busy.value} onClick={() => requestAssess()}>
                    <WandSparkles size={15} />{f.value.assess}
                  </button>
                )}
                <button className="site-btn" disabled={busy.value} onClick={backToEditor}>{s.value.editEssay}</button>
                <a className="site-btn" href={back.value}>{visibleDraft.feedback ? s.value.back : f.value.later}</a>
              </div>
            </article>
          )}
        </section>
      );
    }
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
                    onClick={() => requestAssess()}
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
                      disabled={busy.value}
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
                      disabled={busy.value}
                      value={prompt.value ?? ''}
                      onInput={(__event) => {
                        prompt.value = View.inputValue(__event.currentTarget, prompt.value);
                      }}
                    />
                  </label>
                  {taskKind.value === 'task1' ? (
                    <WritingImage
                      disabled={busy.value}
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
                            <a href={item.submittedAt && !item.feedback ? submissionPath(item) : essayLink(item.id)} className="site-list-row">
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
                      disabled={busy.value}
                      value={response.value ?? ''}
                      onInput={(__event) => {
                        response.value = View.inputValue(__event.currentTarget, response.value);
                      }}
                    />
                  </label>
                  <div className="site-row">
                    <span className="site-note">
                      {countWords(response.value)} / {minimum.value}+ {s.value.wordCounter}
                    </span>
                    <progress aria-label={s.value.wordCounter} max={minimum.value}
                      style={{ height: 8, maxWidth: '100%' }} value={Math.min(minimum.value, countWords(response.value))} />
                    <button
                      disabled={busy.value || processing.value || !response.value.trim()}
                      onClick={() => saveEssay(true)}
                      className="site-btn primary"
                    >
                      {f.value.assess}
                    </button>
                    <button className="site-btn" disabled={busy.value || processing.value || !response.value.trim()}
                      onClick={() => saveEssay(false)}>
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
