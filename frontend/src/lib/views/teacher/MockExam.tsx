import * as View from '../../react/view';
import './MockExam.css';
import { onMount } from '../../react/view';
import { ArrowRight, Check, ChevronRight, Clock3, Flag, Plus, Timer } from 'lucide-react';
import { apiClient } from '../../api';
import { localeStore } from '../../i18n';
import { teacherText as t } from '../../i18n/teacher';
import { navigate } from '../../router';
import { links } from './navigation';
import { assess } from './transport';
import { clockText, createExam, currentPart, finishPart, minutes, sectionOrder, startPart, type Exam } from './exams';
import type { Attempt, Skill } from './study';
import Practice from './Practice';
type ViewProps = {
  exams: Exam[];
  id?: string;
  save: () => void;
};
const MockExam = View.component<ViewProps>(function MockExam(__input) {
  const exams = View.prop(__input, 'exams');
  const id = View.prop(__input, 'id');
  const save = View.prop(__input, 'save');
  const name = View.state('');
  const now = View.state(Date.now());
  const tab = View.state(0);
  const error = View.state('');
  const pendingId = View.state('');
  let request: AbortController | undefined;
  const exam = View.computed(() => exams.value.find((item) => item.id === id.value));
  const part = View.computed(() => exam.value && currentPart(exam.value));
  const running = View.computed(() => part.value?.state === 'running');
  const defaultName = View.computed(() => t.value.examSample + ' ' + String(exams.value.length + 1).padStart(2, '0'));

  function checkClock() {
    now.value = Date.now();
    if (exam.value && running.value) finishPart(exam.value, 'tick', now.value);
    if (!exam.value) {
      for (const saved of exams.value) finishPart(saved, 'tick', now.value);
    }
  }

  onMount(() => {
    checkClock();
    const timer = setInterval(checkClock, 1000);
    document.addEventListener('visibilitychange', checkClock);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', checkClock);
      request?.abort();
    };
  });

  function create() {
    const next = createExam(name.value.trim() || defaultName.value);
    exams.value.unshift(next);
    save.value();
    navigate('/mock/' + next.id);
  }

  function start() {
    if (!exam.value) return;
    now.value = Date.now();
    tab.value = 0;
    startPart(exam.value, now.value);
  }

  function end(action: 'forfeit' | 'submit') {
    if (!exam.value || !part.value) return;
    const blank = part.value.tasks.some((task) => !task.response.trim());
    const message =
      action === 'forfeit' ? t.value.forfeitConfirm : (blank ? t.value.missing : '') + t.value.submitConfirm;
    if (!confirm(message)) return;
    finishPart(exam.value, action);
    tab.value = 0;
  }

  async function review(task: Attempt, skill: Skill) {
    if (pendingId.value || task.feedback || !task.response.trim()) return;
    pendingId.value = task.id;
    error.value = '';
    request = new AbortController();
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(60000)]);
    try {
      const feedback = await assess(skill, task.exercise, task.response, apiClient.getCsrfToken(), signal);
      signal.throwIfAborted();
      task.feedback = feedback;
    } catch {
      if (!request.signal.aborted) error.value = task.id;
    } finally {
      pendingId.value = '';
    }
  }
  return () => {
    const visiblePart = part.value;
    return (
      <section className={View.classes('study-page mock-page', 'view-mockexam')}>
        {!id.value ? (
          <>
            <h1 className="view-mockexam">{t.value.mock}</h1>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                create();
              }}
              className="view-mockexam"
            >
              <div className={View.classes('heading', 'view-mockexam')}>
                <Timer />
                {t.value.examSample}
              </div>
              <p className="view-mockexam">{t.value.examInfo}</p>
              <div className={View.classes('durations', 'view-mockexam')}>
                {View.items(sectionOrder).map((skill, __index) => (
                  <View.Fragment key={View.keyFor(__index)}>
                    {
                      <div className="view-mockexam">
                        {t.value[skill]}
                        <strong className="view-mockexam">
                          {minutes[skill] ? minutes[skill] + ' ' + t.value.minutes : t.value.unlimited}
                        </strong>
                      </div>
                    }
                  </View.Fragment>
                ))}
              </div>
              <label htmlFor="exam-name" className="view-mockexam">
                {t.value.examName}
              </label>
              <div className={View.classes('study-row', 'view-mockexam')}>
                <input
                  id="exam-name"
                  maxLength={64}
                  placeholder={defaultName.value}
                  className="view-mockexam"
                  value={name.value ?? ''}
                  onInput={(__event) => {
                    name.value = View.inputValue(__event.currentTarget, name.value);
                  }}
                />
                <button className={View.classes('solid', 'view-mockexam')}>
                  <Plus />
                  {t.value.startExam}
                </button>
              </div>
              <small className="view-mockexam">
                {t.value.local}
                {' · '}
                {t.value.localTimer}
              </small>
            </form>
            {exams.value.length ? (
              <>
                <h2 className="view-mockexam">{t.value.examHistory}</h2>
                {View.items(exams.value).map((saved, __index) => (
                  <View.Fragment key={View.keyFor(saved.id)}>
                    {(() => {
                      const next = currentPart(saved);
                      return (
                        <a href={'/mock/' + saved.id} className={View.classes('entry', 'view-mockexam')}>
                          <div className="view-mockexam">
                            <b className="view-mockexam">{saved.name}</b>
                            <small className="view-mockexam">
                              {new Date(saved.created).toLocaleString(localeStore.value)}
                            </small>
                          </div>
                          <span className="view-mockexam">
                            {next ? t.value[next.skill] + ' · ' + t.value[next.state] : t.value.report}
                          </span>
                          <ChevronRight />
                        </a>
                      );
                    })()}
                  </View.Fragment>
                ))}
              </>
            ) : null}
          </>
        ) : (
          <>
            {!exam.value ? (
              <>
                <h1 className="view-mockexam">{t.value.noExam}</h1>
                <a href={links.mock} className={View.classes('stroke', 'view-mockexam')}>
                  {t.value.mock}
                </a>
              </>
            ) : (
              <>
                <div className={View.classes('exam-title', 'view-mockexam')}>
                  <a href={links.mock} className="view-mockexam">
                    {t.value.mock}
                  </a>
                  <ChevronRight />
                  <span className="view-mockexam">{exam.value.name}</span>
                </div>
                {running.value && visiblePart ? (
                  <>
                    <div className={View.classes('time', 'view-mockexam')}>
                      <strong className="view-mockexam">{t.value[visiblePart.skill]}</strong>
                      <span className="view-mockexam">
                        <Clock3 />
                        {visiblePart.deadline ? clockText(visiblePart.deadline - now.value) : t.value.unlimited}
                      </span>
                    </div>
                    <small className="view-mockexam">
                      {visiblePart.skill === 'writing' ? t.value.shareTime : t.value.localTimer}
                      {' · '}
                      {t.value.warningTime}
                    </small>
                    {visiblePart.tasks.length > 1 ? (
                      <div className={View.classes('study-row', 'view-mockexam')}>
                        {View.items(visiblePart.tasks).map((task, index) => (
                          <View.Fragment key={View.keyFor(index)}>
                            {
                              <button
                                aria-pressed={tab.value === index}
                                onClick={() => (tab.value = index)}
                                className={View.classes(tab.value === index ? 'solid' : 'stroke', 'view-mockexam')}
                              >
                                {' Task '}
                                {index + 1}
                                {task.response.trim() ? <Check /> : null}
                              </button>
                            }
                          </View.Fragment>
                        ))}
                      </div>
                    ) : null}
                    {View.items(visiblePart.tasks).map((task, i) => (
                      <View.Fragment key={View.keyFor(task.id)}>
                        {
                          <>
                            {tab.value === i ? (
                              <Practice
                                skill={visiblePart.skill}
                                exam={true}
                                attempt={visiblePart.tasks[i]!}
                                bind_attempt={(__next) => {
                                  visiblePart.tasks[i]! = __next;
                                }}
                              />
                            ) : null}
                          </>
                        }
                      </View.Fragment>
                    ))}
                    <div className={View.classes('finish', 'view-mockexam')}>
                      <button onClick={() => end('forfeit')} className={View.classes('stroke', 'view-mockexam')}>
                        <Flag />
                        {t.value.exitPart}
                      </button>
                      <button onClick={() => end('submit')} className={View.classes('solid', 'view-mockexam')}>
                        {t.value.turnIn}
                        <ArrowRight />
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <h1 className="view-mockexam">
                      {visiblePart ? t.value.progress : t.value.report}
                      <small className="view-mockexam">
                        {visiblePart ? exam.value.parts.indexOf(visiblePart) : 4}
                        {' / 4'}
                      </small>
                    </h1>
                    {View.items(exam.value.parts).map((section, index) => (
                      <View.Fragment key={View.keyFor(section.skill)}>
                        {
                          <div className={View.classes('entry', 'view-mockexam')}>
                            <span className={View.classes('step', 'view-mockexam')}>{index + 1}</span>
                            <div className="view-mockexam">
                              <b className="view-mockexam">{t.value[section.skill]}</b>
                              <small className="view-mockexam">
                                {minutes[section.skill]
                                  ? minutes[section.skill] + ' ' + t.value.minutes
                                  : t.value.unlimited}
                              </small>
                            </div>
                            {section === visiblePart ? (
                              <button onClick={start} className={View.classes('solid', 'view-mockexam')}>
                                {t.value.startPart}
                                <ArrowRight />
                              </button>
                            ) : (
                              <span className="view-mockexam">
                                {section.state === 'ready' ? t.value.locked : t.value[section.state]}
                              </span>
                            )}
                          </div>
                        }
                      </View.Fragment>
                    ))}
                    {visiblePart ? (
                      <p className={View.classes('muted', 'view-mockexam')}>
                        {t.value.examInfo} {t.value.shareTime}
                      </p>
                    ) : (
                      <>
                        <p className={View.classes('muted', 'view-mockexam')}>{t.value.noFeedback}</p>
                        {View.items(exam.value.parts).map((section, __index) => (
                          <View.Fragment key={View.keyFor(__index)}>
                            {
                              <>
                                <h2 className="view-mockexam">{t.value[section.skill]}</h2>
                                {section.state === 'forfeited' ? (
                                  <p className="view-mockexam">{t.value.forfeited}</p>
                                ) : (
                                  <>
                                    {View.items(section.tasks).map((task, index) => (
                                      <View.Fragment key={View.keyFor(task.id)}>
                                        {(() => {
                                          const exercise = task.exercise;
                                          return (
                                            <article className="view-mockexam">
                                              {section.skill === 'writing' ? (
                                                <b className="view-mockexam">
                                                  {'Task '}
                                                  {index + 1}
                                                </b>
                                              ) : null}
                                              {exercise.passage ? (
                                                <p className={View.classes('muted', 'view-mockexam')}>
                                                  {exercise.passage}
                                                </p>
                                              ) : null}
                                              <p className="view-mockexam">{exercise.prompt}</p>
                                              {exercise.table ? (
                                                <>
                                                  {View.items(exercise.table).map((row, __index) => (
                                                    <View.Fragment key={View.keyFor(__index)}>
                                                      {<div className="view-mockexam">{row.join(' · ')}</div>}
                                                    </View.Fragment>
                                                  ))}
                                                </>
                                              ) : null}
                                              <b className="view-mockexam">{t.value.yourAnswer}</b>
                                              <p className={View.classes('text-body', 'view-mockexam')}>
                                                {task.response
                                                  ? (exercise.choices?.[Number(task.response)] ?? task.response)
                                                  : t.value.unanswered}
                                              </p>
                                              {exercise.choices && exercise.correct !== undefined ? (
                                                <>
                                                  <b className="view-mockexam">
                                                    {t.value.reference}
                                                    {' · '}
                                                    {exercise.choices[exercise.correct]}
                                                  </b>
                                                  <p className="view-mockexam">{exercise.explanation}</p>
                                                </>
                                              ) : (
                                                <>
                                                  {task.feedback ? (
                                                    <>
                                                      <b className="view-mockexam">{t.value.feedback}</b>
                                                      <p className={View.classes('text-body', 'view-mockexam')}>
                                                        {task.feedback}
                                                      </p>
                                                    </>
                                                  ) : (
                                                    <>
                                                      {task.response.trim() ? (
                                                        <>
                                                          <button
                                                            disabled={!!pendingId.value}
                                                            onClick={() => review(task, section.skill)}
                                                            className={View.classes('stroke', 'view-mockexam')}
                                                          >
                                                            {pendingId.value === task.id
                                                              ? t.value.pending
                                                              : t.value.assess}
                                                            {' · Workflow '}
                                                          </button>
                                                          {error.value === task.id ? (
                                                            <p
                                                              role="alert"
                                                              className={View.classes('warning', 'view-mockexam')}
                                                            >
                                                              {t.value.workflowError}
                                                            </p>
                                                          ) : null}
                                                        </>
                                                      ) : null}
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
                            }
                          </View.Fragment>
                        ))}
                        <a href={links.mock} className={View.classes('stroke', 'view-mockexam')}>
                          <Plus />
                          {t.value.newExam}
                        </a>
                      </>
                    )}
                  </>
                )}
              </>
            )}
          </>
        )}
      </section>
    );
  };
});
export default MockExam;
