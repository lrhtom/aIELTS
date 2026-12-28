import * as View from '../../../react/view';
import './SpeakingSummaryPage.css';
import { onDestroy } from '../../../react/view';
import { ArrowLeft, WandSparkles } from 'lucide-react';
import { apiClient } from '../../../api';
import { siteText as s } from '../../../i18n/site';
import { examText as t } from '../../../i18n/SpeakingMock';
import { navigate, routeStore } from '../../../router';
import { links } from '../../../site/navigation';
import { countWords } from '../../../site/storage';
import SpeakingFeedback from './SpeakingFeedback';
import WorkflowPipelineBar from '../../../components/site/WorkflowPipelineBar';
import type { ExtendedSiteState, SpeakingSessionRecord, WorkflowRunMeta } from '../../../site/types';
import { assessOral, assessmentInput, dimensions, oralReport, usedTargets } from './SpeakingSession';
type ViewProps = { ext: ExtendedSiteState };
const SpeakingSummaryPage = View.component<ViewProps>(function SpeakingSummaryPage(__input) {
  const ext = View.prop(__input, 'ext');
  const fromBank = View.computed(() => routeStore.value.query.bankId !== undefined);
  const targetId = View.computed(() => routeStore.value.query.bankId ?? routeStore.value.query.id);
  const analysis = View.computed(() => routeStore.value.path.endsWith('/analysis'));
  const session = View.computed(() =>
    targetId.value === undefined
      ? ext.value.speakingSessions[0]
      : ext.value.speakingSessions.find((x) => x.id === targetId.value),
  );
  const candidateTurns = View.computed(() => session.value?.turns.filter((turn) => turn.role === 'candidate') ?? []);
  const suffix = View.computed(
    () => '?' + (fromBank.value ? 'bankId=' : 'id=') + encodeURIComponent(session.value?.id ?? ''),
  );
  const totalWords = View.computed(() => candidateTurns.value.reduce((sum, turn) => sum + countWords(turn.text), 0));
  const used = View.computed(() => (session.value ? usedTargets(session.value) : []));
  const wfMeta = View.state<WorkflowRunMeta | null>(null);
  const busy = View.state(false);
  const errorMsg = View.state('');
  let request: AbortController | undefined;

  onDestroy(() => request?.abort());

  function exportReport() {
    if (!session.value) return;
    const lines = [s.value.speakingSummary, t.value.textReview];
    function feedback(text: string) {
      const report = oralReport(text);
      if (report.band !== null) {
        lines.push(t.value.language + ' · ' + report.band.toFixed(1));
        dimensions.forEach((key, i) => lines.push(t.value[key] + ' · ' + report.scores[i]));
      }
      if (report.advice) lines.push(report.advice);
    }
    feedback(session.value.feedback);
    if (session.value.targetWords?.length) lines.push(t.value.used + ' · ' + used.value.join(', '));
    for (const turn of session.value.turns) {
      lines.push('', turn.role === 'examiner' ? t.value.examiner : t.value.candidate, turn.text);
      if (turn.feedback) feedback(turn.feedback);
    }
    const link = document.createElement('a');
    const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }));
    link.href = url;
    link.download = 'speaking-report.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function evaluate(turn?: SpeakingSessionRecord['turns'][number]) {
    if (!session.value || busy.value || !candidateTurns.value.length) return;
    const current = session.value;
    const view = routeStore.value.path;
    const input = assessmentInput(session.value, turn);
    busy.value = true;
    errorMsg.value = '';
    request = new AbortController();
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(60000)]);
    try {
      const result = await assessOral(
        input.prompt,
        input.answer,
        apiClient.getCsrfToken(),
        signal,
        (meta) => (wfMeta.value = meta),
        ext.value.aiRetryLimit,
      );
      signal.throwIfAborted();
      if (!result.data) {
        errorMsg.value = t.value.failure;
        return;
      }
      if (turn) turn.feedback = result.data;
      else current.feedback = result.data;
      if (current === session.value && !analysis.value && routeStore.value.path === view)
        navigate('/speaking/analysis' + suffix.value);
    } catch {
      if (!request.signal.aborted) errorMsg.value = t.value.failure;
    } finally {
      busy.value = false;
    }
  }
  return () => {
    const visibleSession = session.value;
    return (
      <section className={View.classes('site-page', 'view-speakingsummarypage')}>
        <div className={View.classes('site-head', 'view-speakingsummarypage')}>
          <div className="view-speakingsummarypage">
            <a
              href={fromBank.value ? '/practice/ai/bank?skill=speaking' : links.speaking}
              className={View.classes('site-btn sm', 'view-speakingsummarypage')}
            >
              <ArrowLeft size={14} />
              {fromBank.value ? s.value.backToBank : s.value.backToConfig}
            </a>
            <h1 className="view-speakingsummarypage">
              {analysis.value ? s.value.speaking + ' · ' + s.value.analysis : s.value.speakingSummary}
            </h1>
          </div>
          {visibleSession ? (
            <div className={View.classes('site-row', 'view-speakingsummarypage')}>
              <a
                href={'/speaking/chat' + suffix.value}
                className={View.classes('site-btn sm', 'view-speakingsummarypage')}
              >
                {s.value.openChat}
              </a>
              <button onClick={exportReport} className={View.classes('site-btn sm', 'view-speakingsummarypage')}>
                {t.value.exportReport}
              </button>
              <a
                href={(analysis.value ? '/speaking/summary' : '/speaking/analysis') + suffix.value}
                className={View.classes('site-btn primary sm', 'view-speakingsummarypage')}
              >
                {analysis.value ? s.value.returnResult : s.value.reviewAnswers}
              </a>
            </div>
          ) : null}
        </div>
        {errorMsg.value ? (
          <div role="alert" className={View.classes('site-alert error', 'view-speakingsummarypage')}>
            {errorMsg.value}
          </div>
        ) : null}
        <WorkflowPipelineBar meta={wfMeta.value} />
        {visibleSession ? (
          <>
            <div className={View.classes('site-stat-bar', 'view-speakingsummarypage')}>
              <div className={View.classes('site-stat', 'view-speakingsummarypage')}>
                <span className="view-speakingsummarypage">{s.value.speaking}</span>
                <strong className={View.classes('label', 'view-speakingsummarypage')}>
                  {visibleSession.mode === 'exam'
                    ? visibleSession.part.toUpperCase()
                    : visibleSession.mode === 'chat'
                      ? s.value.spChat
                      : s.value.spScenario}
                </strong>
              </div>
              <div className={View.classes('site-stat', 'view-speakingsummarypage')}>
                <span className="view-speakingsummarypage">{t.value.rounds}</span>
                <strong className="view-speakingsummarypage">{candidateTurns.value.length}</strong>
              </div>
              <div className={View.classes('site-stat', 'view-speakingsummarypage')}>
                <span className="view-speakingsummarypage">{s.value.wordCounter}</span>
                <strong className="view-speakingsummarypage">{totalWords.value}</strong>
              </div>
              <div className={View.classes('site-stat', 'view-speakingsummarypage')}>
                <span className="view-speakingsummarypage">{'Workflow'}</span>
                <strong className={View.classes('label', 'view-speakingsummarypage')}>
                  {visibleSession.feedback ? s.value.done : s.value.pendingGrade}
                </strong>
              </div>
            </div>
            <div className={View.classes('site-panel report', 'view-speakingsummarypage')}>
              {visibleSession.scenario ? (
                <p className="view-speakingsummarypage">
                  <strong className="view-speakingsummarypage">{s.value.spScenario}</strong>
                  {' · '}
                  {visibleSession.scenario}
                </p>
              ) : null}
              {visibleSession.targetWords?.length ? (
                <div className={View.classes('site-row', 'view-speakingsummarypage')}>
                  <strong className="view-speakingsummarypage">
                    {t.value.target}
                    {' · '}
                    {t.value.used} {used.value.length}
                    {'/'}
                    {visibleSession.targetWords.length}
                  </strong>
                  {View.items(visibleSession.targetWords).map((word, __index) => (
                    <View.Fragment key={View.keyFor(__index)}>
                      {
                        <span
                          className={View.classes(
                            'site-pill',
                            used.value.includes(word) && 'blue',
                            'view-speakingsummarypage',
                          )}
                        >
                          {word}
                        </span>
                      }
                    </View.Fragment>
                  ))}
                </div>
              ) : null}
              <div className={View.classes('site-row', 'view-speakingsummarypage')}>
                <button
                  disabled={busy.value || !candidateTurns.value.length}
                  onClick={() => evaluate()}
                  className={View.classes('site-btn primary sm', 'view-speakingsummarypage')}
                >
                  <WandSparkles size={14} />
                  {s.value.requestAssess}
                </button>
                <p className={View.classes('site-note', 'view-speakingsummarypage')}>{t.value.textReview}</p>
              </div>
              {visibleSession.feedback ? <SpeakingFeedback feedback={visibleSession.feedback} /> : null}
            </div>
            {View.items(candidateTurns.value).length ? (
              View.items(candidateTurns.value).map((turn, i) => (
                <View.Fragment key={View.keyFor(i)}>
                  {(() => {
                    const question =
                      turn.promptIndex === undefined ? undefined : visibleSession.prompts[turn.promptIndex];
                    return (
                      <article className={View.classes('site-panel report', 'view-speakingsummarypage')}>
                        <div className={View.classes('site-row', 'view-speakingsummarypage')}>
                          <span className={View.classes('site-pill blue', 'view-speakingsummarypage')}>
                            {t.value.answer} {i + 1}
                          </span>
                          <span className={View.classes('site-note', 'view-speakingsummarypage')}>
                            {countWords(turn.text)} {s.value.wordCounter}
                          </span>
                          {analysis.value ? (
                            <button
                              disabled={busy.value}
                              onClick={() => evaluate(turn)}
                              className={View.classes('site-btn sm', 'view-speakingsummarypage')}
                            >
                              {t.value.review}
                            </button>
                          ) : null}
                        </div>
                        {analysis.value ? (
                          <>
                            {question ? (
                              <p className="view-speakingsummarypage">
                                <strong className="view-speakingsummarypage">{t.value.examiner}</strong>
                                {' · '}
                                {question}
                              </p>
                            ) : null}
                            <p className="view-speakingsummarypage">
                              <strong className="view-speakingsummarypage">{t.value.candidate}</strong>
                              {' · '}
                              {turn.text}
                            </p>
                            {turn.feedback ? <SpeakingFeedback feedback={turn.feedback} /> : null}
                          </>
                        ) : (
                          <a href={'/speaking/analysis' + suffix.value} className="view-speakingsummarypage">
                            {turn.text.slice(0, 140)}
                            {turn.text.length > 140 ? '…' : ''}
                          </a>
                        )}
                      </article>
                    );
                  })()}
                </View.Fragment>
              ))
            ) : (
              <p className={View.classes('site-note', 'view-speakingsummarypage')}>{t.value.noTurn}</p>
            )}
            {analysis.value ? (
              <details
                open={candidateTurns.value.some((turn) => turn.promptIndex === undefined)}
                className={View.classes('site-panel report', 'view-speakingsummarypage')}
              >
                <summary className="view-speakingsummarypage">
                  {t.value.examiner}
                  {' · '}
                  {visibleSession.prompts.length} {s.value.questionCount}
                </summary>
                {View.items(visibleSession.prompts).map((prompt, i) => (
                  <View.Fragment key={View.keyFor(i)}>
                    {
                      <p className="view-speakingsummarypage">
                        {i + 1}
                        {'. '}
                        {prompt}
                      </p>
                    }
                  </View.Fragment>
                ))}
              </details>
            ) : null}
          </>
        ) : (
          <div className={View.classes('site-empty', 'view-speakingsummarypage')}>{s.value.noActiveSession}</div>
        )}
      </section>
    );
  };
});
export default SpeakingSummaryPage;
