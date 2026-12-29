import {studentData} from '../../site/student';
import * as View from '../../react/view';
import './MockExamPage.css';
import { onMount } from '../../react/view';
import { ArrowLeft, ArrowRight, ChevronRight, Plus, Timer } from 'lucide-react';
import { localeStore } from '../../i18n';
import { teacherText as t } from '../../i18n/teacher';
import { siteText as s } from '../../i18n/site';
import { navigate, routeStore } from '../../router';
import { links } from '../../site/navigation';
import MockDoingPage from './pages/MockDoingPage';
import MockResultPage from './pages/MockResultPage';
import { activeRun, canGenerate, failureMessage, taskStatus } from '../../site/paperJobs';
import { paperLabel, readingTopics, sectionScenarios as listeningScenarios } from '../../i18n/paperLabels';
import { writingLabel } from '../../i18n/writingFlow';
import { jobText as jobs } from '../../i18n/paperJobs';
import { examText as m } from '../../i18n/SpeakingMock';
import { loadTopics, type Topic } from '../../site/catalog';
import type {
  DifficultyBand,
  ExtendedSiteState,
  WritingTask1Type,
  WritingTask2Type,
} from '../../site/types';
import { essays, visuals, topics as writingTopics } from '../../site/writingWorkflow';
import WorkflowPipelineBar from '../../components/site/WorkflowPipelineBar';
import { createMockRecord, prepareMock, mockSlots, readySkills, type MockSlot, type PreparedExam } from './pages/MockPaper';
import { currentPart, finishPart, minutes, sectionOrder, startPart } from '../teacher/exams';

type ConfigStep = 'listening' | 'reading' | 'writing' | 'speaking' | 'overview';
type ViewProps = {
  exams: PreparedExam[];
  ext: ExtendedSiteState;
  id?: string;
  save: () => void;
};
const MockExamPage = View.component<ViewProps>(function MockExamPage(__input) {
  const exams = View.prop(__input, 'exams');
  const ext = View.prop(__input, 'ext');
  const id = View.prop(__input, 'id');
  const save = View.prop(__input, 'save');
  const steps: ConfigStep[] = ['listening', 'reading', 'writing', 'speaking', 'overview'];
  const difficulties = ['6.0', '6.5', '7.0', '7.5', '8.0', '8.5'];

  const step = View.state<ConfigStep>('listening');
  const difficulty = View.state<DifficultyBand>('7.0');
  const absurdMode = View.state(false);
  const scenarios = View.state<Record<1 | 2 | 3 | 4, string>>({ 1: 'random', 2: 'random', 3: 'random', 4: 'random' });
  const readingTopic = View.state('random');
  const task1Type = View.state<WritingTask1Type>('random');
  const task2Type = View.state<WritingTask2Type>('opinion_agree');
  const task2Topic = View.state('environment');
  const name = View.state('');

  const topicId = View.state(0);
  const topics = View.rawState<Topic[]>([]);
  const showSubtitles = View.state(true);
  const error = View.state('');
  const workspace=studentData();const now=View.state(workspace.serverNow());
  const exam = View.computed(() => exams.value.find((item) => item.id === id.value));
  const generation = View.computed(() => exam.value?.generation);
  const currentRun = View.computed(() => exam.value && activeRun(exam.value.id));
  const part = View.computed(() => exam.value && currentPart(exam.value));
  const running = View.computed(() => part.value?.state === 'running');
  const starting = View.computed(() => {
    const current = part.value;
    return current?.state === 'running' && !!exam.value &&
      !workspace.startConfirmed(exam.value.id, current.skill, current.deadline);
  });
  const route = View.computed(() => routeStore.value.path);
  const url = View.computed(() => '/mock/' + encodeURIComponent(id.value ?? ''));
  const analysis = View.computed(() => !part.value && route.value === url.value + '/analysis');
  const destination = View.computed(() =>
    !part.value
      ? url.value + (analysis.value ? '/analysis' : '/result')
      : running.value && !starting.value
        ? url.value + '/doing'
        : url.value,
  );

  // Read the saved exam state before opening a deep link or returning via history.
  function openCurrentPage() {
    if (!exam.value || route.value === destination.value) return;
    save.value();
    navigate(destination.value, true);
  }
  const defaultName = View.computed(() => `${t.value.mock} ${String(exams.value.length + 1).padStart(2, '0')}`);

  function checkClock() {
    now.value = workspace.serverNow();
    if (exam.value && running.value) finishPart(exam.value, 'tick', now.value);
    openCurrentPage();
    if (!exam.value) {
      for (const saved of exams.value) {
        const section = currentPart(saved);
        if (section?.state !== 'running' || !section.deadline || section.deadline > now.value) continue;
        finishPart(saved, 'tick', now.value);
        save.value();
      }
    }
  }

  onMount(() => {
    if (!id.value)
      loadTopics()
        .then((all) => (topics.value = all.filter((topic) => topic.part === 2)))
        .catch(() => (error.value = s.value.loadFailed));
    checkClock();
    const timer = setInterval(checkClock, 1000);
    document.addEventListener('visibilitychange', checkClock);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', checkClock);
    };
  });

  function create(workflow: boolean) {
    if (workflow && !canGenerate()) return;
    const record = createMockRecord(name.value.trim() || defaultName.value, {
 listeningOptions:View.snapshot(ext.value.listeningConfig),readingOptions:View.snapshot(ext.value.readingConfig),
      difficulty: difficulty.value,
      absurdMode: absurdMode.value,
      scenarios: View.snapshot(scenarios.value),
      readingTopic: readingTopic.value,
      task1Type: task1Type.value,
      task2Type: task2Type.value,
      task2Topic: task2Topic.value,
      topicId: topicId.value,
      showSubtitles: showSubtitles.value,
    }, workflow);
    exams.value.unshift(record);
    save.value();
    workspace.save();
    void workspace.flush();
    void prepareMock(exams.value[0]!, ext.value);
    navigate('/mock/' + record.id);
  }

  function retry(slot: MockSlot) {
    const saved = exam.value;
    if (!saved?.generation || currentRun.value || taskStatus(saved.id, saved.generation.tasks[slot]) !== 'failed') return;
    if (saved.generation.workflow && slot !== 'speaking' && !canGenerate()) return;
    void prepareMock(saved, ext.value, slot);
  }

  function progress(saved: PreparedExam) {
    return readySkills(saved) + '/4 ' + jobs.value.completed;
  }

  function start() {
    if (!exam.value || readySkills(exam.value) < 4 || running.value) return;
    now.value = workspace.serverNow();
    startPart(exam.value, now.value);
    workspace.save();
    void workspace.flush();
    openCurrentPage();
  }

  function end(action: 'forfeit' | 'submit') {
    if (!exam.value || !part.value) return;
    if (action === 'submit' && part.value.oral?.transcriptNotes.trim()) return;
    const blank = part.value.tasks.some((task) => !task.response.trim());
    const message =
      action === 'forfeit' ? t.value.forfeitConfirm : (blank ? t.value.missing : '') + t.value.submitConfirm;
    if (!confirm(message)) return;
    finishPart(exam.value, action,workspace.serverNow());
    workspace.save();
    void workspace.flush();
    openCurrentPage();
  }
  return () => (
    <section className={View.classes('site-page', 'view-mockexampage')}>
      {!id.value ? (
        <>
          <div className={View.classes('site-head', 'view-mockexampage')}>
            <div className="view-mockexampage">
              <a href={links.hub} className={View.classes('site-btn sm', 'view-mockexampage')}>
                <ArrowLeft size={14} />
                {s.value.hub}
              </a>
              <h1 className="view-mockexampage">{t.value.mock}</h1>
              <p className="view-mockexampage">{s.value.mockSubtitle}</p>
            </div>
            <span className={View.classes('site-pill blue', 'view-mockexampage')}>{difficulty.value}</span>
          </div>
          <div className={View.classes('config-layout', 'view-mockexampage')}>
            <nav aria-label={t.value.mock} className={View.classes('site-tabs', 'view-mockexampage')}>
              {View.items(steps).map((st, i) => (
                <View.Fragment key={View.keyFor(i)}>
                  {
                    <button
                      aria-pressed={step.value === st}
                      onClick={() => (step.value = st)}
                      className={View.classes('site-tab', 'view-mockexampage')}
                    >
                      {i + 1}
                      {'. '}
                      {st === 'overview' ? s.value.stepOverview : s.value[st]}
                    </button>
                  }
                </View.Fragment>
              ))}
            </nav>
            <div className={View.classes('config-fields', 'view-mockexampage')}>
              {error.value ? (
                <p role="alert" className={View.classes('site-alert error', 'view-mockexampage')}>
                  {error.value}
                </p>
              ) : null}
              <fieldset
                className={View.classes('site-panel', 'view-mockexampage')}
                style={View.style('display:grid;gap:16px;margin-bottom:20px;min-width:0;')}
              >
                {step.value === 'listening' ? (
                  <div className={View.classes('site-grid-2', 'view-mockexampage')}>
                    <label className={View.classes('site-field', 'view-mockexampage')}>
                      <span className="view-mockexampage">{'Section 1'}</span>
                      <select
                        className="view-mockexampage"
                        value={scenarios.value[1] ?? ''}
                        onChange={(__event) => {
                          scenarios.value[1] = View.inputValue(__event.currentTarget, scenarios.value[1]);
                        }}
                      >
                        {View.items(listeningScenarios[1]).map((opt, __index) => (
                          <View.Fragment key={View.keyFor(__index)}>
                            {
                              <option value={opt} className="view-mockexampage">
                                {paperLabel(opt)}
                              </option>
                            }
                          </View.Fragment>
                        ))}
                      </select>
                    </label>
                    <label className={View.classes('site-field', 'view-mockexampage')}>
                      <span className="view-mockexampage">{'Section 2'}</span>
                      <select
                        className="view-mockexampage"
                        value={scenarios.value[2] ?? ''}
                        onChange={(__event) => {
                          scenarios.value[2] = View.inputValue(__event.currentTarget, scenarios.value[2]);
                        }}
                      >
                        {View.items(listeningScenarios[2]).map((opt, __index) => (
                          <View.Fragment key={View.keyFor(__index)}>
                            {
                              <option value={opt} className="view-mockexampage">
                                {paperLabel(opt)}
                              </option>
                            }
                          </View.Fragment>
                        ))}
                      </select>
                    </label>
                    <label className={View.classes('site-field', 'view-mockexampage')}>
                      <span className="view-mockexampage">{'Section 3'}</span>
                      <select
                        className="view-mockexampage"
                        value={scenarios.value[3] ?? ''}
                        onChange={(__event) => {
                          scenarios.value[3] = View.inputValue(__event.currentTarget, scenarios.value[3]);
                        }}
                      >
                        {View.items(listeningScenarios[3]).map((opt, __index) => (
                          <View.Fragment key={View.keyFor(__index)}>
                            {
                              <option value={opt} className="view-mockexampage">
                                {paperLabel(opt)}
                              </option>
                            }
                          </View.Fragment>
                        ))}
                      </select>
                    </label>
                    <label className={View.classes('site-field', 'view-mockexampage')}>
                      <span className="view-mockexampage">{'Section 4'}</span>
                      <select
                        className="view-mockexampage"
                        value={scenarios.value[4] ?? ''}
                        onChange={(__event) => {
                          scenarios.value[4] = View.inputValue(__event.currentTarget, scenarios.value[4]);
                        }}
                      >
                        {View.items(listeningScenarios[4]).map((opt, __index) => (
                          <View.Fragment key={View.keyFor(__index)}>
                            {
                              <option value={opt} className="view-mockexampage">
                                {paperLabel(opt)}
                              </option>
                            }
                          </View.Fragment>
                        ))}
                      </select>
                    </label>
                  </div>
                ) : (
                  <>
                    {step.value === 'reading' ? (
                      <label
                        className={View.classes('site-field', 'view-mockexampage')}
                        style={View.style('max-width:300px;')}
                      >
                        <span className="view-mockexampage">{s.value.topic}</span>
                        <select
                          className="view-mockexampage"
                          value={readingTopic.value ?? ''}
                          onChange={(__event) => {
                            readingTopic.value = View.inputValue(__event.currentTarget, readingTopic.value);
                          }}
                        >
                          {View.items(readingTopics).map(
                            (tp, __index) => (
                              <View.Fragment key={View.keyFor(__index)}>
                                {
                                  <option value={tp} className="view-mockexampage">
                                    {paperLabel(tp)}
                                  </option>
                                }
                              </View.Fragment>
                            ),
                          )}
                        </select>
                      </label>
                    ) : (
                      <>
                        {step.value === 'writing' ? (
                          <div className={View.classes('site-grid-3', 'view-mockexampage')}>
                            <label className={View.classes('site-field', 'view-mockexampage')}>
                              <span className="view-mockexampage">{'Task 1'}</span>
                              <select
                                className="view-mockexampage"
                                value={task1Type.value ?? ''}
                                onChange={(__event) => {
                                  task1Type.value = View.inputValue(__event.currentTarget, task1Type.value);
                                }}
                              >
                                {View.items(['random', ...visuals]).map((k, __index) => (
                                  <View.Fragment key={View.keyFor(__index)}>
                                    {
                                      <option value={k} className="view-mockexampage">
                                        {writingLabel(k)}
                                      </option>
                                    }
                                  </View.Fragment>
                                ))}
                              </select>
                            </label>
                            <label className={View.classes('site-field', 'view-mockexampage')}>
                              <span className="view-mockexampage">{'Task 2'}</span>
                              <select
                                className="view-mockexampage"
                                value={task2Type.value ?? ''}
                                onChange={(__event) => {
                                  task2Type.value = View.inputValue(__event.currentTarget, task2Type.value);
                                }}
                              >
                                {View.items([...essays, 'random']).map((k, __index) => (
                                  <View.Fragment key={View.keyFor(__index)}>
                                    {
                                      <option value={k} className="view-mockexampage">
                                        {writingLabel(k)}
                                      </option>
                                    }
                                  </View.Fragment>
                                ))}
                              </select>
                            </label>
                            <label className={View.classes('site-field', 'view-mockexampage')}>
                              <span className="view-mockexampage">{s.value.topic}</span>
                              <select
                                className="view-mockexampage"
                                value={task2Topic.value ?? ''}
                                onChange={(__event) => {
                                  task2Topic.value = View.inputValue(__event.currentTarget, task2Topic.value);
                                }}
                              >
                                {View.items(writingTopics).map((tp, __index) => (
                                  <View.Fragment key={View.keyFor(__index)}>
                                    {
                                      <option value={tp} className="view-mockexampage">
                                        {writingLabel(tp)}
                                      </option>
                                    }
                                  </View.Fragment>
                                ))}
                              </select>
                            </label>
                          </div>
                        ) : (
                          <>
                            {step.value === 'speaking' ? (
                              <>
                                <p className={View.classes('site-note', 'view-mockexampage')}>
                                  {m.value.oral} {t.value.recordingHint}
                                </p>
                                <label className={View.classes('site-field', 'view-mockexampage')}>
                                  <span className="view-mockexampage">
                                    {s.value.topicBank}
                                    {' · Part 2'}
                                  </span>
                                  <select
                                    className="view-mockexampage"
                                    value={topicId.value ?? ''}
                                    onChange={(__event) => {
                                      topicId.value = View.inputValue(__event.currentTarget, topicId.value);
                                    }}
                                  >
                                    <option value={0} className="view-mockexampage">
                                      {s.value.randomTopic}
                                    </option>
                                    {View.items(topics.value).map((topic, __index) => (
                                      <View.Fragment key={View.keyFor(topic.id)}>
                                        {
                                          <option value={topic.id} className="view-mockexampage">
                                            {topic.category}
                                            {' · '}
                                            {topic.title}
                                          </option>
                                        }
                                      </View.Fragment>
                                    ))}
                                  </select>
                                </label>
                                <label className={View.classes('site-row', 'view-mockexampage')}>
                                  <input
                                    type="checkbox"
                                    className="view-mockexampage"
                                    checked={showSubtitles.value}
                                    onChange={(__event) => {
                                      showSubtitles.value = __event.currentTarget.checked;
                                    }}
                                  />
                                  {s.value.showSubtitles}
                                </label>
                              </>
                            ) : (
                              <>
                                <div className={View.classes('site-grid-4', 'view-mockexampage')}>
                                  {View.items(sectionOrder).map((skill, __index) => (
                                    <View.Fragment key={View.keyFor(__index)}>
                                      {
                                        <div
                                          className="view-mockexampage"
                                          style={View.style('background:#f5f8fd;border-radius:10px;padding:12px;')}
                                        >
                                          <div className={View.classes('site-note', 'view-mockexampage')}>
                                            {t.value[skill]}
                                          </div>
                                          <strong className="view-mockexampage">
                                            {minutes[skill]
                                              ? `${minutes[skill]} ${t.value.minutes}`
                                              : t.value.unlimited}
                                          </strong>
                                        </div>
                                      }
                                    </View.Fragment>
                                  ))}
                                </div>
                                <div className={View.classes('site-grid-2', 'view-mockexampage')}>
                                  <label className={View.classes('site-field', 'view-mockexampage')}>
                                    <span className="view-mockexampage">{s.value.difficulty}</span>
                                    <select
                                      className="view-mockexampage"
                                      value={difficulty.value ?? ''}
                                      onChange={(__event) => {
                                        difficulty.value = View.inputValue(__event.currentTarget, difficulty.value);
                                      }}
                                    >
                                      {View.items(difficulties).map((d, __index) => (
                                        <View.Fragment key={View.keyFor(__index)}>
                                          {
                                            <option value={d} className="view-mockexampage">
                                              {d}
                                            </option>
                                          }
                                        </View.Fragment>
                                      ))}
                                    </select>
                                  </label>
                                  <label className={View.classes('site-field', 'view-mockexampage')}>
                                    <span className="view-mockexampage">{s.value.examName}</span>
                                    <input
                                      maxLength={64}
                                      placeholder={defaultName.value}
                                      className="view-mockexampage"
                                      value={name.value ?? ''}
                                      onInput={(__event) => {
                                        name.value = View.inputValue(__event.currentTarget, name.value);
                                      }}
                                    />
                                  </label>
                                </div>
                                <label
                                  className={View.classes('site-row', 'view-mockexampage')}
                                  style={View.style('font-size:13.5px;')}
                                >
                                  <input
                                    type="checkbox"
                                    className="view-mockexampage"
                                    checked={absurdMode.value}
                                    onChange={(__event) => {
                                      absurdMode.value = __event.currentTarget.checked;
                                    }}
                                  />
                                  {s.value.absurdMode}
                                </label>
                                <div className={View.classes('site-row', 'view-mockexampage')}>
                                  <button
                                    onClick={() => create(true)}
                                    className={View.classes('site-btn primary', 'view-mockexampage')}
                                  >
                                    <Plus size={15} />
                                    {m.value.workflowPaper}
                                    {' · Workflow'}
                                  </button>
                                  <span className={View.classes('site-note', 'view-mockexampage')}>
                                    {m.value.workflowHint}
                                  </span>
                                </div>
                                <div className={View.classes('site-row', 'view-mockexampage')}>
                                  <button
                                    onClick={() => create(false)}
                                    className={View.classes('site-btn', 'view-mockexampage')}
                                  >
                                    <Plus size={15} />
                                    {t.value.startExam}
                                    {' · '}
                                    {m.value.localPaper}
                                  </button>
                                  <span className={View.classes('site-note', 'view-mockexampage')}>
                                    {m.value.sampleHint}
                                  </span>
                                </div>
                                <div className={View.classes('site-note', 'view-mockexampage')}>
                                  <Timer size={13} style={View.style('display:inline;margin-right:4px;')} />
                                  {t.value.localTimer}
                                  {' · '}
                                  {m.value.reportLocked}
                                </div>
                              </>
                            )}
                          </>
                        )}
                      </>
                    )}
                  </>
                )}
                <div className={View.classes('site-row', 'view-mockexampage')}>
                  {step.value !== 'listening' ? (
                    <button
                      onClick={() => (step.value = steps[steps.indexOf(step.value) - 1] ?? 'listening')}
                      className={View.classes('site-btn sm', 'view-mockexampage')}
                    >
                      <ArrowLeft size={14} />
                      {m.value.previousStep}
                    </button>
                  ) : null}
                  {step.value !== 'overview' ? (
                    <>
                      <button
                        onClick={() => (step.value = steps[steps.indexOf(step.value) + 1] ?? 'overview')}
                        className={View.classes('site-btn primary sm', 'view-mockexampage')}
                      >
                        {s.value.startTask2Next}
                        <ArrowRight size={14} />
                      </button>
                      <button
                        onClick={() => (step.value = 'overview')}
                        className={View.classes('site-btn sm', 'view-mockexampage')}
                      >
                        {s.value.stepOverview}
                      </button>
                    </>
                  ) : null}
                </div>
              </fieldset>
            </div>
          </div>
          {exams.value.length ? (
            <div className={View.classes('site-section', 'view-mockexampage')}>
              <h2 className="view-mockexampage">
                {t.value.examHistory}
                {' ('}
                {exams.value.length}
                {')'}
              </h2>
              <div className={View.classes('site-list', 'view-mockexampage')}>
                {View.items(exams.value).map((saved, __index) => (
                  <View.Fragment key={View.keyFor(saved.id)}>
                    {(() => {
                      const next = currentPart(saved);
                      return (
                        <a href={`/mock/${saved.id}`} className={View.classes('site-list-row', 'view-mockexampage')}>
                          <div className="view-mockexampage">
                            <strong className="view-mockexampage">{saved.name}</strong>
                            <div className={View.classes('site-note', 'view-mockexampage')}>
                              {new Date(saved.created).toLocaleString(localeStore.value)}
                            </div>
                          </div>
                          <span className={View.classes('site-row', 'view-mockexampage')}>
                            <span className={View.classes('site-pill blue', 'view-mockexampage')}>
                              {readySkills(saved) < 4 ? progress(saved) : next ? `${t.value[next.skill]} · ${t.value[next.state]}` : t.value.report}
                            </span>
                            <ChevronRight size={15} />
                          </span>
                        </a>
                      );
                    })()}
                  </View.Fragment>
                ))}
              </div>
            </div>
          ) : null}
        </>
      ) : (
        <>
          {!exam.value ? (
            <>
              <h1 className="view-mockexampage">{t.value.noExam}</h1>
              <a href={links.mock} className={View.classes('site-btn sm', 'view-mockexampage')}>
                {t.value.mock}
              </a>
            </>
          ) : (
            <>
              <div
                className={View.classes('site-row', 'view-mockexampage')}
                style={View.style('margin-bottom:14px;color:#667085;')}
              >
                <a href={links.mock} className="view-mockexampage" style={View.style('color:#2563d9;')}>
                  {t.value.mock}
                </a>
                <ChevronRight size={14} />
                <span className="view-mockexampage">{exam.value.name}</span>
              </div>
              {generation.value && readySkills(exam.value) < 4 ? (
                <section className="site-panel mock-preparation">
                  <div className="site-row">
                    <h1>{jobs.value.progress} · {progress(exam.value)}</h1>
                    <a href="/practice/ai/bank?skill=mock" className="site-btn sm">{s.value.backToBank}</a>
                    {currentRun.value && (
                      <button className="site-btn sm" onClick={() => currentRun.value?.controller.abort()}>
                        {jobs.value.cancel}
                      </button>
                    )}
                  </div>
                  {currentRun.value && <p role="status" className="site-note">{jobs.value.working}</p>}
                  {generation.value.workflow && <span className="site-note">{jobs.value.cost}</span>}
                  <WorkflowPipelineBar meta={currentRun.value?.meta ?? null} />
                  <div className="site-list">
                    {mockSlots.map((slot) => {
                      const task = generation.value!.tasks[slot];
                      const status = taskStatus(exam.value!.id, task);
                      const label = slot === 'task1' || slot === 'task2'
                        ? t.value.writing + ' · Task ' + (slot === 'task1' ? '1' : '2') : t.value[slot];
                      return (
                        <div key={slot} className="site-list-row">
                          <strong>{label}</strong>
                          <span className="site-row">
                            <span className={View.classes('site-pill', status === 'ready' && 'green', status === 'failed' && 'red')}>
                              {jobs.value[status]}
                            </span>
                            {status === 'failed' && (
                              <>
                                <span className="site-note">{failureMessage(task)}</span>
                                <button className="site-btn sm" disabled={Boolean(currentRun.value)} onClick={() => retry(slot)}>
                                  {jobs.value.retry} · {label}
                                </button>
                              </>
                            )}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ) : starting.value ? (
                <p role="status" className="site-panel">{m.value.confirmStart}</p>
              ) : route.value === destination.value && running.value && part.value ? (
                <View.Fragment key={View.keyFor(part.value)}>
                  {<MockDoingPage ext={ext.value} examId={exam.value.id} part={part.value} now={now.value} end={end} />}
                </View.Fragment>
              ) : (
                <>
                  {route.value === destination.value && !part.value ? (
                    <View.Fragment key={View.keyFor(exam.value.id)}>
                      {
                        <MockResultPage
                          exam={exam.value}
                          analysis={analysis.value}
                          maxRetries={ext.value.aiRetryLimit}
                        />
                      }
                    </View.Fragment>
                  ) : (
                    <>
                      {route.value === destination.value ? (
                        <>
                          <h1
                            className="view-mockexampage"
                            style={View.style('font-size:22px;font-weight:650;margin-bottom:14px;')}
                          >
                            {t.value.mock}
                            {' · '}
                            {exam.value.parts.filter((item) => item.state !== 'ready').length}
                            {'/4'}
                          </h1>
                          <div
                            className={View.classes('site-list', 'view-mockexampage')}
                            style={View.style('margin-bottom:18px;')}
                          >
                            {View.items(exam.value.parts).map((section, index) => (
                              <View.Fragment key={View.keyFor(section.skill)}>
                                {
                                  <div className={View.classes('site-list-row', 'view-mockexampage')}>
                                    <span className={View.classes('site-row', 'view-mockexampage')}>
                                      <span className={View.classes('site-pill', 'view-mockexampage')}>
                                        {index + 1}
                                      </span>
                                      <strong className="view-mockexampage">{t.value[section.skill]}</strong>
                                      <span className={View.classes('site-note', 'view-mockexampage')}>
                                        {minutes[section.skill]
                                          ? `${minutes[section.skill]} ${t.value.minutes}`
                                          : t.value.unlimited}
                                      </span>
                                    </span>
                                    {section === part.value ? (
                                      <button
                                        onClick={start}
                                        className={View.classes('site-btn primary sm', 'view-mockexampage')}
                                      >
                                        {t.value.startPart}
                                        <ArrowRight size={14} />
                                      </button>
                                    ) : (
                                      <span className={View.classes('site-pill', 'view-mockexampage')}>
                                        {section.state === 'ready' ? t.value.locked : t.value[section.state]}
                                      </span>
                                    )}
                                  </div>
                                }
                              </View.Fragment>
                            ))}
                            <div className={View.classes('site-list-row', 'view-mockexampage')}>
                              <strong className="view-mockexampage">{t.value.report}</strong>
                              <span className={View.classes('site-note', 'view-mockexampage')}>
                                {m.value.reportLocked}
                              </span>
                            </div>
                          </div>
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
    </section>
  );
});
export default MockExamPage;
