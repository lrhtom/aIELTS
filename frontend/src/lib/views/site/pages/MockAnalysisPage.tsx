import { readReport } from '../../../site/writingReport';
import { recordAssessment } from '../../../site/assessmentHistory';
import * as View from '../../../react/view';
import './MockAnalysisPage.css';
import { onDestroy } from '../../../react/view';
import { apiClient } from '../../../api';
import { teacherText as t } from '../../../i18n/teacher';
import { examText as m } from '../../../i18n/SpeakingMock';
import { routeStore } from '../../../router';
import { runAssessWorkflow } from '../../../site/workflows';
import { assessEssay } from '../../../site/writingWorkflow';
import type { WorkflowRunMeta } from '../../../site/types';
import type { Exam, ExamPart } from '../../teacher/exams';
import type { Attempt } from '../../teacher/study';
import WorkflowPipelineBar from '../../../components/site/WorkflowPipelineBar';
import MockPaperView from './MockPaperView';
import SpeakingFeedback from './SpeakingFeedback';
import { SpeakingScoresView, TurnPronunciation } from './SpeakingScoresView';
import { assessOral, assessmentInput, oralConfig, oralReport, answersFor } from './SpeakingSession';
import WritingReport from './WritingReport';
import WritingVisual from './WritingVisual';
// Both views grade the selected response only after a click. Keep the target section
// fixed while a request is pending, even when the user changes the analysis tab.
export function createMockReview(retryLimit: () => number) {
  const error = View.state('');
  const pendingId = View.state('');
  let request: AbortController | undefined;
  const wfMeta = View.state<WorkflowRunMeta | null>(null);

  onDestroy(() => request?.abort());

  async function review(section: ExamPart, task?: Attempt, index = 0) {
    if (pendingId.value || section.state === 'forfeited' || section.state === 'running' || section.state === 'ready') return;
    const oral = section.oral;
    if (!task && (!oral || oralReport(oral.feedback).band !== null || !section.tasks.some((entry) => entry.response.trim()))) return;
    if (task && (!task.response.trim() || (task.feedback && (section.skill === 'speaking'
      ? oralReport(task.feedback).band !== null : !!readReport(task.feedback, index === 0).overall)))) return;
    const id = task?.id ?? oral!.id;
    pendingId.value = id;
    error.value = '';
    const draft = section.drafts?.[index];
    request = new AbortController();
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(90000)]);
    const csrfToken = apiClient.getCsrfToken();
    const onUpdate = (meta: WorkflowRunMeta) => (wfMeta.value = meta);
    try {
      let result;
      if (!task && oral) {
        const { prompt, answer } = assessmentInput(oral);
        result = await assessOral(prompt, answer, csrfToken, signal, onUpdate, retryLimit(), oralConfig(oral));
      } else if (!task) {
        return;
      } else if (draft) {
        result = await assessEssay(
          { ...draft, response: task.response },
          { signal, csrfToken, onUpdate, maxRetries: retryLimit() },
        );
      } else if (section.skill === 'speaking') {
        const turn = oral && answersFor(oral, index).at(-1);
        const config = oral && turn ? oralConfig(oral, turn) : undefined;
        result = await assessOral(task.exercise.prompt, task.response, csrfToken, signal, onUpdate, retryLimit(), config);
      } else {
        result = await runAssessWorkflow(
          section.skill,
          task.exercise,
          task.response,
          csrfToken,
          signal,
          onUpdate,
          retryLimit(),
        );
      }
      signal.throwIfAborted();
      if (!result.ok || !result.data) error.value = id;
      else if (task) task.feedback = result.data;
      else if (oral) recordAssessment(oral, assessmentInput(oral).answer, result.data);
    } catch {
      if (!request.signal.aborted) error.value = id;
    } finally {
      pendingId.value = '';
    }
  }
  return { pendingId, error, wfMeta, review };
}

type ViewProps = { exam: Exam; maxRetries: number };
const MockAnalysisPage = View.component<ViewProps>(function MockAnalysisPage(__input) {
  const exam = View.prop(__input, 'exam');
  const maxRetries = View.prop(__input, 'maxRetries');
  const section = View.computed(
    () => exam.value.parts.find((part) => part.skill === routeStore.value.query.skill) ?? exam.value.parts[0],
  );
  const { pendingId, error, wfMeta, review } = createMockReview(() => maxRetries.value);
  return () => {
    const visibleSection = section.value;
    return (
      <>
        <nav className={View.classes('site-row', 'view-mockanalysispage')}>
          {View.items(exam.value.parts).map((part, __index) => (
            <View.Fragment key={View.keyFor(__index)}>
              {
                <a
                  href={'/mock/' + encodeURIComponent(exam.value.id) + '/analysis?skill=' + part.skill}
                  className={View.classes('site-btn sm', part === visibleSection && 'primary', 'view-mockanalysispage')}
                >
                  {t.value[part.skill]}
                </a>
              }
            </View.Fragment>
          ))}
        </nav>
        {visibleSection ? (
          <View.Fragment key={View.keyFor(visibleSection.skill)}>
            {
              <>
                {visibleSection.state === 'forfeited' ? (
                  <p className={View.classes('site-empty', 'view-mockanalysispage')}>{t.value.forfeited}</p>
                ) : (
                  <>
                    {visibleSection.paper ? (
                      <MockPaperView part={visibleSection} analysis={true} />
                    ) : (
                      <>
                        <WorkflowPipelineBar meta={wfMeta.value} />
                        {visibleSection.skill === 'speaking' ? (
                            visibleSection.oral
                              ? <SpeakingScoresView turns={visibleSection.oral.turns.filter((turn) => turn.role === 'candidate')} audioOnly />
                              : <p className={View.classes('site-note', 'view-mockanalysispage')}>{m.value.textReview}</p>
                        ) : null}
                        {visibleSection.oral ? (
                          <article className={View.classes('site-panel', 'view-mockanalysispage')}>
                            {visibleSection.oral.feedback ? (
                              <SpeakingFeedback feedback={visibleSection.oral.feedback} />
                            ) : (
                              <>
                                {visibleSection.tasks.some((task) => task.response.trim()) ? (
                                  <>
                                    <button
                                      disabled={Boolean(pendingId.value)}
                                      onClick={() => review(visibleSection)}
                                      className={View.classes('site-btn primary sm', 'view-mockanalysispage')}
                                    >
                                      {m.value.full}
                                      {' · '}
                                      {pendingId.value === visibleSection.oral.id ? t.value.pending : t.value.assess}
                                    </button>
                                    {error.value === visibleSection.oral.id ? (
                                      <p
                                        role="alert"
                                        className={View.classes('site-alert error', 'view-mockanalysispage')}
                                      >
                                        {m.value.failure}
                                      </p>
                                    ) : null}
                                  </>
                                ) : (
                                  <p className="view-mockanalysispage">{m.value.noAnswer}</p>
                                )}
                              </>
                            )}
                          </article>
                        ) : null}
                        {View.items(visibleSection.tasks).map((task, index) => (
                          <View.Fragment key={View.keyFor(task.id)}>
                            {(() => {
                              const exercise = task.exercise;
                              const draft = visibleSection.drafts?.[index];
                              return (
                                <article className={View.classes('site-panel', 'view-mockanalysispage')}>
                                  <strong className="view-mockanalysispage">
                                    {visibleSection.skill === 'writing' ? m.value.task : m.value.question} {index + 1}
                                  </strong>
                                  {visibleSection.oral?.turns.filter((turn) => turn.role === 'candidate' && turn.promptIndex === index)
                                    .map((turn, i) => <TurnPronunciation key={i} turn={turn} />)}
                                  {draft && task.feedback ? (
                                    <WritingReport
                                      draft={{ ...draft, response: task.response, feedback: task.feedback }}
                                      analysis={true}
                                    />
                                  ) : (
                                    <>
                                      {draft ? <WritingVisual draft={draft} /> : null}
                                      {exercise.passage ? (
                                        <p className="view-mockanalysispage">{exercise.passage}</p>
                                      ) : null}
                                      <p className="view-mockanalysispage">{exercise.prompt}</p>
                                      <p className="view-mockanalysispage">
                                        <strong className="view-mockanalysispage">{t.value.yourAnswer}</strong>
                                        {' · '}
                                        {task.response
                                          ? (exercise.choices?.[Number(task.response)] ?? task.response)
                                          : t.value.unanswered}
                                      </p>
                                      {exercise.choices && exercise.correct !== undefined ? (
                                        <p className="view-mockanalysispage">
                                          <strong className="view-mockanalysispage">{t.value.reference}</strong>
                                          {' · '}
                                          {exercise.choices[exercise.correct]}
                                          {' · '}
                                          {exercise.explanation}
                                        </p>
                                      ) : (
                                        <>
                                          {task.feedback && visibleSection.skill === 'speaking' ? (
                                            <SpeakingFeedback feedback={task.feedback} />
                                          ) : (
                                            <>
                                              {task.feedback ? (
                                                <p className={View.classes('site-alert info', 'view-mockanalysispage')}>
                                                  {task.feedback}
                                                </p>
                                              ) : (
                                                <>
                                                  {task.response.trim() ? (
                                                    <>
                                                      <button
                                                        disabled={Boolean(pendingId.value)}
                                                        onClick={() => review(visibleSection, task, index)}
                                                        className={View.classes('site-btn sm', 'view-mockanalysispage')}
                                                      >
                                                        {pendingId.value === task.id
                                                          ? t.value.pending
                                                          : t.value.assess + ' · Workflow'}
                                                      </button>
                                                      {error.value === task.id ? (
                                                        <p
                                                          role="alert"
                                                          className={View.classes(
                                                            'site-alert error',
                                                            'view-mockanalysispage',
                                                          )}
                                                        >
                                                          {m.value.failure}
                                                        </p>
                                                      ) : null}
                                                    </>
                                                  ) : null}
                                                </>
                                              )}
                                            </>
                                          )}
                                        </>
                                      )}
                                    </>
                                  )}
                                </article>
                              );
                            })()}
                          </View.Fragment>
                        ))}
                      </>
                    )}
                  </>
                )}
              </>
            }
          </View.Fragment>
        ) : null}
      </>
    );
  };
});
export default MockAnalysisPage;
