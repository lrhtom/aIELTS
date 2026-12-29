import * as View from '../../react/view';
import './ListeningModule.css';
import { tick, onMount } from '../../react/view';
import listeningMap from '../../site/catalog/listening-map.jpg';
import { practiceParts, practicePath } from '../../site/bank';
import { ArrowLeft, WandSparkles } from 'lucide-react';
import { jobText } from '../../i18n/paperJobs';
import { activeRun, addPaperJob, canGenerate, failureMessage, runPaperJob, type PaperJob } from '../../site/paperJobs';
import { siteText as s } from '../../i18n/site';
import { navigate, routeStore } from '../../router';
import { paperLabel, questionHint, sectionForType, sectionScenarios } from '../../i18n/paperLabels';
import { examText as e } from '../../i18n/exam';
import { validWordRange, listeningTypes } from '../../site/paperWorkflow';
import { confirmSubmission, matchesAnswer, samplePractice } from '../../site/examReview';
import ExamVocabularyConfig from '../../components/site/ExamVocabularyConfig';
import WorkflowPipelineBar from '../../components/site/WorkflowPipelineBar';
import { ExamUnderline } from '../../components/site/ExamTools';
import PracticeBottomBar from '../../components/site/PracticeBottomBar';
import ListeningPlayer from '../../components/site/ListeningPlayer';
import MatchingLetterGrid from '../../components/site/MatchingLetterGrid';
import type { DifficultyBand, ExtendedSiteState } from '../../site/types';
type ViewProps = { paperJobs?: PaperJob[]; ext: ExtendedSiteState; initialTab?: 'practice' | 'config' };
const ListeningModule = View.component<ViewProps>(function ListeningModule(__input) {
  const ext = View.prop(__input, 'ext');
  const paperJobs = View.prop(__input, 'paperJobs', () => []);
  const pending = View.computed(() => paperJobs.value.find((job) =>
    !('questionType' in job.config) && activeRun(job.id),
  ));
  const currentRun = View.computed(() => pending.value && activeRun(pending.value.id));
  const busy = View.computed(() => Boolean(currentRun.value));
  const initialTab = View.prop(__input, 'initialTab', () => 'config' as const);

  const difficulties: DifficultyBand[] = ['6.0', '6.5', '7.0', '7.5', '8.0', '8.5'];
  const sectionNumbers = [1, 2, 3, 4] as const;
  const singlePart = View.computed(() => sectionForType[ext.value.listeningConfig.practiceType] ?? 1);
  const scenarios = View.computed(() => sectionScenarios[singlePart.value]);
  const selectedScenario = View.computed(() => scenarios.value.includes(ext.value.listeningConfig.scenario)
    ? ext.value.listeningConfig.scenario : 'random');
  const singleSection = View.computed(() => ext.value.listeningConfig.fullScope === 'single');
  const isPractice = View.computed(() => initialTab.value === 'practice');
  const query = View.computed(() => routeStore.value.query);
  const parts = View.computed(() => practiceParts(ext.value.listeningSections, query.value));
  const report = View.computed(() => practicePath('/listening/result', query.value));

  const clockTarget = View.state<HTMLSpanElement>();
  const timer = View.state<{ flushTimer(): void }>();
  let mounted = false;
  onMount(() => {
    mounted = true;
    return () => { mounted = false; };
  });

  async function submitPaper() {
    if (!confirmSubmission(parts.value, ext.value.listeningAnswers, e.value.confirm)) return;
    for (const part of parts.value) part.submitted = true;
    await tick();
    navigate(report.value);
  }

  const activeSecIdx = View.state(0);
  const lastAutoType = View.state('');
  const errorMsg = View.state('');

  View.watch(() => {
    const reqType = query.value.type ?? '';
    if (!isPractice.value || !reqType || reqType === lastAutoType.value) return;
    const hitIdx = parts.value.findIndex((sec) => sec.questions.some((q) => q.type === reqType));
    if (hitIdx >= 0) activeSecIdx.value = hitIdx;
    lastAutoType.value = reqType;
  });

  const section = View.computed(() => parts.value[activeSecIdx.value] ?? parts.value[0]);
  const backTarget = View.computed(() => {
    if (query.value.mockId)
      return { href: `/mock/${encodeURIComponent(query.value.mockId)}`, label: s.value.backToMock };
    if (query.value.bankId) return { href: '/practice/ai/bank?skill=listening', label: s.value.backToBank };
    return { href: '/practice/ai/listening', label: s.value.backToConfig };
  });

  const bottomParts = View.computed(() =>
    parts.value.map((sec, idx) => ({
      label: `Section ${sec.number}`,
      ids: sec.questions.map((q) => q.id),
      numbers: sec.questions.map((q, i) => q.number ?? i + 1),
      timing: sec,
      active: idx === activeSecIdx.value,
    })),
  );

  function jumpToQuestion(qid: string) {
    document.getElementById(`ls-card-${qid}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  // Question references can use paper-wide numbering or section-local indexes.
  // Leave unknown references visible and keep their original question cards.
  const formSlots = View.computed(() => {
    const current = section.value;
    if (!current) return [];
    const seen = new Set<string>();
    return (current.formRows ?? []).map((row) => ({
      field: row.label,
      cells: row.value.split(/(\[Q\d+\])/i).map((token) => {
        const match = token.match(/^\[Q(\d+)\]$/i);
        if (!match) return { text: token };
        const number = Number(match[1]);
        const question = current.questions.find((item) => item.number === number) ?? current.questions[number - 1];
        if (!question || question.options?.length || seen.has(question.id)) return { text: token };
        seen.add(question.id);
        return { text: '', id: question.id, label: String(question.number ?? number), instructions: question.instructions };
      }),
    }));
  });
  const formIds = View.computed(() => new Set(formSlots.value.flatMap((row) =>
    row.cells.flatMap((cell) => cell.id ? [cell.id] : []),
  )));

  function matrixLetters(options: string[]): string[] {
    if (options.every((o) => o.length <= 3)) return options;
    return options.map((_, i) => String.fromCharCode(65 + i));
  }

  function resolveMatrixChoice(options: string[], letter: string): string {
    if (options.every((o) => o.length <= 3)) return letter;
    const idx = letter.toUpperCase().charCodeAt(0) - 65;
    return options[idx] ?? letter;
  }

  function currentMatrixLetter(options: string[], stored: string): string {
    if (!stored) return '';
    if (options.every((o) => o.length <= 3)) return stored;
    const idx = options.indexOf(stored);
    return idx >= 0 ? String.fromCharCode(65 + idx) : '';
  }

  function switchSection(idx: number) {
    timer.value?.flushTimer();
    activeSecIdx.value = idx;
    document.querySelector('.listening-paper')?.scrollTo(0, 0);
  }

  async function startSample() {
    const path = samplePractice(ext.value, 'listening');
    if (!path) {
      errorMsg.value = s.value.noData;
      return;
    }
    await tick();
    navigate(path);
  }

  async function generateViaWorkflow() {
    if (busy.value || !validWordRange(ext.value.listeningConfig)) return;
    if (!canGenerate()) return;
    errorMsg.value = '';
    const config = View.snapshot(ext.value.listeningConfig);
    if (config.mode === 'single') {
      config.scenario = selectedScenario.value;
      config.sectionNum = singlePart.value;
    }
    config.fullScope ??= 'all';
    config.sectionNum ??= 1;
    const jobs = paperJobs.value;
    const job = addPaperJob(jobs, config);
    const id = await runPaperJob(jobs, job, ext.value);
    if (!mounted) return;
    if (id) navigate('/listening?bankId=' + encodeURIComponent(id));
    else errorMsg.value = failureMessage(job);
  }
  return () => {
    const visibleSection = section.value;
    return (
      <section className={View.classes('site-page', 'view-listeningmodule')}>
        {!isPractice.value || !visibleSection ? (
          <div className="site-head view-listeningmodule">
            <div>
              <a href={isPractice.value ? backTarget.value.href : '/practice/ai'} className="site-btn sm">
                <ArrowLeft size={14} />
                {isPractice.value ? backTarget.value.label : s.value.hub}
              </a>
              <h1>{s.value.listening}</h1>
              {!isPractice.value && <p>{s.value.listeningSubtitle}</p>}
            </div>
            {!isPractice.value && (
              <span className="site-pill blue">{s.value.workflowTag} · {ext.value.listeningConfig.difficulty}</span>
            )}
          </div>
        ) : null}
        {errorMsg.value ? (
          <div role="alert" className={View.classes('site-alert error', 'view-listeningmodule')}>
            {errorMsg.value}
          </div>
        ) : null}
        {!isPractice.value && currentRun.value && (
            <>
              <WorkflowPipelineBar meta={currentRun.value.meta} />
              <div className="site-row" role="status">
                <span className="site-note">{jobText.value.working}</span>
                <a className="site-btn sm" href="/practice/ai/bank?skill=listening">{s.value.backToBank}</a>
                <button className="site-btn sm" onClick={() => currentRun.value?.controller.abort()}>
                  {jobText.value.cancel}
                </button>
              </div>
            </>
          )}
        {!isPractice.value ? (
          <div
            className={View.classes('site-panel', 'view-listeningmodule')}
            style={View.style('display:grid;gap:16px;')}
          >
            <div className={View.classes('site-row', 'view-listeningmodule')}>
              <button
                onClick={() => (ext.value.listeningConfig.mode = 'single')}
                className={View.classes(
                  'site-btn sm',
                  ext.value.listeningConfig.mode === 'single' && 'primary',
                  'view-listeningmodule',
                )}
              >
                {s.value.singleMode}
              </button>
              <button
                onClick={() => (ext.value.listeningConfig.mode = 'full')}
                className={View.classes(
                  'site-btn sm',
                  ext.value.listeningConfig.mode === 'full' && 'primary',
                  'view-listeningmodule',
                )}
              >
                {s.value.fullFourSections}
              </button>
              <label
                className={View.classes('site-row', 'view-listeningmodule')}
                style={View.style('margin-left:auto;font-size:13px;')}
              >
                <input
                  type="checkbox"
                  className="view-listeningmodule"
                  checked={ext.value.listeningConfig.absurdMode}
                  onChange={(__event) => {
                    ext.value.listeningConfig.absurdMode = __event.currentTarget.checked;
                  }}
                />
                {s.value.absurdMode}
              </label>
            </div>
            <div className={View.classes('site-grid-2', 'view-listeningmodule')}>
              <label className={View.classes('site-field', 'view-listeningmodule')}>
                <span className="view-listeningmodule">{s.value.difficulty}</span>
                <select
                  className="view-listeningmodule"
                  value={ext.value.listeningConfig.difficulty ?? ''}
                  onChange={(__event) => {
                    ext.value.listeningConfig.difficulty = View.inputValue(
                      __event.currentTarget,
                      ext.value.listeningConfig.difficulty,
                    );
                  }}
                >
                  {View.items(difficulties).map((d, __index) => (
                    <View.Fragment key={View.keyFor(__index)}>
                      {
                        <option value={d} className="view-listeningmodule">
                          {d}
                        </option>
                      }
                    </View.Fragment>
                  ))}
                </select>
              </label>
              {ext.value.listeningConfig.mode === 'single' ? (
                <>
                  <label className={View.classes('site-field', 'view-listeningmodule')}>
                    <span className="view-listeningmodule">{s.value.questionType}</span>
                    <select
                      className="view-listeningmodule"
                      value={ext.value.listeningConfig.practiceType ?? ''}
                      onChange={(__event) => {
                        ext.value.listeningConfig.scenario = 'random';
                        ext.value.listeningConfig.practiceType = View.inputValue(
                          __event.currentTarget,
                          ext.value.listeningConfig.practiceType,
                        );
                      }}
                    >
                      {View.items(listeningTypes).map((qt, __index) => (
                        <View.Fragment key={View.keyFor(__index)}>
                          {
                            <option value={qt} className="view-listeningmodule">
                              {paperLabel(qt)}
                            </option>
                          }
                        </View.Fragment>
                      ))}
                    </select>
                  </label>
                  <label className={View.classes('site-field', 'view-listeningmodule')}>
                    <span className="view-listeningmodule">Section {singlePart.value} · {e.value.scenario}</span>
                    <select
                      className="view-listeningmodule"
                      value={selectedScenario.value}
                      onChange={(__event) => {
                        ext.value.listeningConfig.scenario = View.inputValue(
                          __event.currentTarget,
                          ext.value.listeningConfig.scenario,
                        );
                      }}
                    >
                      {View.items(scenarios.value).map((scenario, __index) => (
                        <View.Fragment key={View.keyFor(__index)}>
                          {
                            <option value={scenario} className="view-listeningmodule">
                              {paperLabel(scenario)}
                            </option>
                          }
                        </View.Fragment>
                      ))}
                    </select>
                  </label>
                </>
              ) : (
                <>
                  <label className={View.classes('site-field', 'view-listeningmodule')}>
                    <span className="view-listeningmodule">{e.value.scope}</span>
                    <select
                      className="view-listeningmodule"
                      value={(() => ext.value.listeningConfig.fullScope ?? 'all')() ?? ''}
                      onChange={(__event) => {
                        ((v) => (ext.value.listeningConfig.fullScope = v))(
                          View.inputValue(
                            __event.currentTarget,
                            (() => ext.value.listeningConfig.fullScope ?? 'all')(),
                          ),
                        );
                      }}
                    >
                      <option value="all" className="view-listeningmodule">
                        {e.value.paper}
                      </option>
                      <option value="single" className="view-listeningmodule">
                        {e.value.section}
                      </option>
                    </select>
                  </label>
                  {singleSection.value ? (
                    <label className={View.classes('site-field', 'view-listeningmodule')}>
                      <span className="view-listeningmodule">{e.value.section}</span>
                      <select
                        className="view-listeningmodule"
                        value={(() => ext.value.listeningConfig.sectionNum ?? 1)() ?? ''}
                        onChange={(__event) => {
                          ((v) => (ext.value.listeningConfig.sectionNum = v))(
                            View.inputValue(__event.currentTarget, (() => ext.value.listeningConfig.sectionNum ?? 1)()),
                          );
                        }}
                      >
                        {View.items(sectionNumbers).map((n, __index) => (
                          <View.Fragment key={View.keyFor(__index)}>
                            {
                              <option value={n} className="view-listeningmodule">
                                {'Section '}
                                {n}
                              </option>
                            }
                          </View.Fragment>
                        ))}
                      </select>
                    </label>
                  ) : null}
                  {View.items(sectionNumbers).map((n, __index) => (
                    <View.Fragment key={View.keyFor(__index)}>
                      {
                        <>
                          {!singleSection.value || (ext.value.listeningConfig.sectionNum ?? 1) === n
                            ? (() => {
                                const key = `scenarioS${n}` as const;
                                return (
                                  <label className={View.classes('site-field', 'view-listeningmodule')}>
                                    <span className="view-listeningmodule">
                                      {'Section '}
                                      {n}
                                      {' · '}
                                      {e.value.scenario}
                                    </span>
                                    <select
                                      className="view-listeningmodule"
                                      value={ext.value.listeningConfig[key] ?? ''}
                                      onChange={(__event) => {
                                        ext.value.listeningConfig[key] = View.inputValue(
                                          __event.currentTarget,
                                          ext.value.listeningConfig[key],
                                        );
                                      }}
                                    >
                                      {View.items(sectionScenarios[n]).map((sc, __index) => (
                                        <View.Fragment key={View.keyFor(__index)}>
                                          {
                                            <option value={sc} className="view-listeningmodule">
                                              {paperLabel(sc)}
                                            </option>
                                          }
                                        </View.Fragment>
                                      ))}
                                    </select>
                                  </label>
                                );
                              })()
                            : null}
                        </>
                      }
                    </View.Fragment>
                  ))}
                </>
              )}
            </div>
            {ext.value.listeningConfig.mode === 'single' && (
              <p className="site-note" aria-live="polite">
                <strong>{paperLabel(ext.value.listeningConfig.practiceType)}</strong> · {questionHint(ext.value.listeningConfig.practiceType)}
              </p>
            )}
            <ExamVocabularyConfig plans={ext.value.plans} config={ext.value.listeningConfig} />
            <label className={View.classes('site-field', 'view-listeningmodule')}>
              <span className="view-listeningmodule">{s.value.customPrompt}</span>
              <textarea
                rows={2}
                className="view-listeningmodule"
                value={ext.value.listeningConfig.customPrompt ?? ''}
                onInput={(__event) => {
                  ext.value.listeningConfig.customPrompt = View.inputValue(
                    __event.currentTarget,
                    ext.value.listeningConfig.customPrompt,
                  );
                }}
              />
            </label>
            <div className={View.classes('site-row', 'view-listeningmodule')}>
              <button onClick={startSample} className={View.classes('site-btn primary', 'view-listeningmodule')}>
                {s.value.startListeningPractice}
              </button>
              <button
                disabled={busy.value || !validWordRange(ext.value.listeningConfig)}
                onClick={generateViaWorkflow}
                className={View.classes('site-btn', 'view-listeningmodule')}
              >
                <WandSparkles size={15} />
                {s.value.generateWorkflow}
              </button>
              <span className={View.classes('site-note', 'view-listeningmodule')}>{e.value.sample}</span>
            </div>
          </div>
        ) : (
          <>
            {visibleSection ? (
              <>
                <ExamUnderline key={View.keyFor(visibleSection)} selector=".listening-paper.view-listeningmodule" />
                <div className="exam-toolbar audio-tools view-listeningmodule">
                  <ListeningPlayer key={View.keyFor(visibleSection)} transcript={visibleSection.transcript} />
                  <span className="exam-time" ref={View.refFor(__input, 'clockTarget', (node) => { clockTarget.value = node; })} />
                </div>
                <div className="site-panel listening-paper view-listeningmodule" style={{display:'grid', gap:14, alignContent:'start'}}>
                  {parts.value.length > 1 && (
                    <div className="site-row">
                      {parts.value.map((sec, idx) => (
                        <button key={sec.number} onClick={() => switchSection(idx)}
                          className={View.classes('site-btn sm', activeSecIdx.value === idx && 'primary')}>
                          Section {sec.number}
                        </button>
                      ))}
                    </div>
                  )}
                  <h1>{visibleSection.title}</h1>
                  {formSlots.value.length ? (
                    <div className={View.classes('site-table-wrap', 'view-listeningmodule')}>
                      <table className={View.classes('site-table', 'view-listeningmodule')}>
                        <thead className="view-listeningmodule">
                          <tr className="view-listeningmodule">
                            <th className="view-listeningmodule">{'Field'}</th>
                            <th className="view-listeningmodule">{'Details'}</th>
                          </tr>
                        </thead>
                        <tbody className="view-listeningmodule">
                          {formSlots.value.map((row, index) => (
                            <tr key={index} className="view-listeningmodule">
                              <td className="view-listeningmodule"><strong>{row.field}</strong></td>
                              <td className="view-listeningmodule">
                                {row.cells.map((cell, column) => {
                                  const id = cell.id;
                                  if (!id) return cell.text;
                                  return (
                                    <View.Fragment key={column}>
                                      {cell.instructions && <span className="site-note">{cell.instructions} </span>}
                                      <input
                                        id={'ls-card-' + id}
                                        disabled={visibleSection.submitted}
                                        aria-label={s.value.inlineBlankAria.replace('{n}', cell.label!)}
                                        placeholder={'Q' + cell.label}
                                        className={View.classes('blank-inp', 'view-listeningmodule')}
                                        value={ext.value.listeningAnswers[id] ?? ''}
                                        onChange={(event) => { ext.value.listeningAnswers[id] = event.currentTarget.value; }}
                                      />
                                    </View.Fragment>
                                  );
                                })}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : null}
                  {visibleSection.mapLabels ? (
                    <div className={View.classes('map-box', 'view-listeningmodule')}>
                      <p className={View.classes('site-note', 'view-listeningmodule')}>{s.value.mapHint}</p>
                      <svg
                        viewBox="0 0 360 240"
                        role="img"
                        aria-label={s.value.mapHint}
                        className="view-listeningmodule"
                      >
                        <rect
                          x="8"
                          y="8"
                          width="344"
                          height="224"
                          rx="10"
                          fill="#f8fafc"
                          stroke="#cbd5e1"
                          className="view-listeningmodule"
                        />
                        {visibleSection.source !== 'workflow' ? (
                          <>
                            <rect
                              x="24"
                              y="24"
                              width="90"
                              height="58"
                              rx="6"
                              fill="#bbf7d0"
                              opacity="0.55"
                              stroke="#4ade80"
                              className="view-listeningmodule"
                            />
                            <text
                              x="69"
                              y="57"
                              fontSize="10"
                              textAnchor="middle"
                              fill="#166534"
                              className="view-listeningmodule"
                            >
                              {'Garden'}
                            </text>
                            <ellipse
                              cx="195"
                              cy="145"
                              rx="58"
                              ry="30"
                              fill="#93c5fd"
                              opacity="0.55"
                              stroke="#60a5fa"
                              className="view-listeningmodule"
                            />
                            <text
                              x="195"
                              y="149"
                              fontSize="11"
                              textAnchor="middle"
                              fill="#1e40af"
                              className="view-listeningmodule"
                            >
                              {'Lake'}
                            </text>
                            <circle
                              cx="148"
                              cy="70"
                              r="14"
                              fill="#bfdbfe"
                              stroke="#60a5fa"
                              className="view-listeningmodule"
                            />
                            <circle cx="148" cy="70" r="5" fill="#93c5fd" className="view-listeningmodule" />
                            <rect
                              x="22"
                              y="168"
                              width="44"
                              height="44"
                              rx="4"
                              fill="#e5e7eb"
                              stroke="#9ca3af"
                              className="view-listeningmodule"
                            />
                            <text
                              x="44"
                              y="194"
                              fontSize="11"
                              fontWeight="600"
                              textAnchor="middle"
                              fill="#4b5563"
                              className="view-listeningmodule"
                            >
                              {'P'}
                            </text>
                            <rect
                              x="132"
                              y="196"
                              width="90"
                              height="24"
                              rx="5"
                              fill="#f1f5f9"
                              stroke="#94a3b8"
                              className="view-listeningmodule"
                            />
                            <text
                              x="177"
                              y="212"
                              fontSize="10"
                              textAnchor="middle"
                              fill="#334155"
                              className="view-listeningmodule"
                            >
                              {'South Gate'}
                            </text>
                          </>
                        ) : null}
                        {View.items(visibleSection.mapLabels).map((pt, __index) => (
                          <View.Fragment key={View.keyFor(__index)}>
                            {(() => {
                              const x = (visibleSection.source === 'workflow'||pt.label===pt.key && pt.x<=100 && pt.y<=100) ? 24 + pt.x * 3.12 : pt.x;
                              const y = (visibleSection.source === 'workflow'||pt.label===pt.key && pt.x<=100 && pt.y<=100) ? 24 + pt.y * 1.92 : pt.y;
                              return (
                                <g className="view-listeningmodule">
                                  <rect
                                    x={x - 16}
                                    y={y - 16}
                                    width="32"
                                    height="32"
                                    rx="4"
                                    fill="#ffffff"
                                    stroke="#1f2937"
                                    strokeWidth="1.5"
                                    className="view-listeningmodule"
                                  />
                                  <text
                                    x={x}
                                    y={y + 6}
                                    fontSize="16"
                                    fontWeight="800"
                                    textAnchor="middle"
                                    fill="#1f2937"
                                    className="view-listeningmodule"
                                  >
                                    {pt.key}
                                  </text>
                                </g>
                              );
                            })()}
                          </View.Fragment>
                        ))}
                      </svg>
                    </div>
                  ) : null}
                  {visibleSection.hasMap ? (
                    <img
                      src={listeningMap}
                      alt={s.value.mapHint}
                      className="view-listeningmodule"
                      style={View.style('max-width:100%;height:auto;')}
                    />
                  ) : null}
                  {visibleSection.number === 4 &&
                  visibleSection.source !== 'workflow' && visibleSection.scenario === 'science_lecture' &&
                  visibleSection.questions.some((q) => q.type === 'flowchart') ? (
                    <div
                      aria-label={s.value.flowchartTitle}
                      className={View.classes('flow-strip', 'view-listeningmodule')}
                    >
                      <span className={View.classes('flow-step', 'view-listeningmodule')}>{'1. Intake Screen'}</span>
                      <span className={View.classes('flow-arrow', 'view-listeningmodule')}>{'→'}</span>
                      <span className={View.classes('flow-step', 'view-listeningmodule')}>{'2. _____ Filtration'}</span>
                      <span className={View.classes('flow-arrow', 'view-listeningmodule')}>{'→'}</span>
                      <span className={View.classes('flow-step', 'view-listeningmodule')}>{'3. Reverse Osmosis'}</span>
                      <span className={View.classes('flow-arrow', 'view-listeningmodule')}>{'→'}</span>
                      <span className={View.classes('flow-step', 'view-listeningmodule')}>{'4. Final Treatment'}</span>
                    </div>
                  ) : null}
                  {View.items(visibleSection.questions).map((q, idx) => (
                    <View.Fragment key={View.keyFor(q.id)}>
                      {
                        <>
                          {!formIds.value.has(q.id)
                            ? (() => {
                                const ok = matchesAnswer(q, ext.value.listeningAnswers[q.id]);
                                return (
                                  <div
                                    id={`ls-card-${q.id}`}
                                    className="view-listeningmodule"
                                    style={View.style(
                                      'border-top:1px solid #eef0f3;padding-top:12px;display:grid;gap:8px;',
                                    )}
                                  >
                                    <div
                                      className={View.classes('site-row', 'view-listeningmodule')}
                                      style={View.style('justify-content:space-between;')}
                                    >
                                      <span className={View.classes('site-pill', 'view-listeningmodule')}>
                                        {'Q'}
                                        {q.number ?? idx + 1}
                                        {' · '}
                                        {paperLabel(q.type)}
                                      </span>
                                      {visibleSection.submitted && q.answer ? (
                                        <span
                                          className={View.classes(
                                            'site-pill',
                                            ok && 'green',
                                            !ok && 'red',
                                            'view-listeningmodule',
                                          )}
                                        >
                                          {ok ? s.value.correctLabel : q.answer}
                                        </span>
                                      ) : null}
                                    </div>
                                    {q.instructions ? (
                                      <p
                                        className={View.classes('site-note', 'view-listeningmodule')}
                                        style={View.style('white-space:pre-line')}
                                      >
                                        {q.instructions}
                                      </p>
                                    ) : null}
                                    {!q.options && /_{3,}/.test(q.prompt) ? (
                                      (() => {
                                        const blank = q.prompt.match(/_{3,}/)!;
                                        return (
                                          <p className="view-listeningmodule">
                                            {q.prompt.slice(0, blank.index)}{' '}
                                            <input
                                              disabled={visibleSection.submitted}
                                              aria-label={s.value.inlineBlankAria.replace(
                                                '{n}',
                                                String(q.number ?? idx + 1),
                                              )}
                                              placeholder={s.value.answerPlaceholder}
                                              className={View.classes('blank-inp', 'view-listeningmodule')}
                                              value={ext.value.listeningAnswers[q.id] ?? ''}
                                              onInput={(__event) => {
                                                ext.value.listeningAnswers[q.id] = View.inputValue(
                                                  __event.currentTarget,
                                                  ext.value.listeningAnswers[q.id],
                                                );
                                              }}
                                            />{' '}
                                            {q.prompt.slice((blank.index ?? 0) + blank[0].length)}
                                          </p>
                                        );
                                      })()
                                    ) : (
                                      <p className="view-listeningmodule">{q.prompt}</p>
                                    )}
                                    {(q.type === 'map' || q.type === 'matching') && q.options ? (
                                      (() => {
                                        const letters = matrixLetters(q.options);
                                        return (
                                          <>
                                            {q.options.some((o) => o.length > 3) ? (
                                              <div className={View.classes('legend-box', 'view-listeningmodule')}>
                                                {View.items(q.options).map((opt, oi) => (
                                                  <View.Fragment key={View.keyFor(oi)}>
                                                    {
                                                      <span className="view-listeningmodule">
                                                        <strong className="view-listeningmodule">
                                                          {letters[oi]}
                                                          {'.'}
                                                        </strong>{' '}
                                                        {opt}
                                                      </span>
                                                    }
                                                  </View.Fragment>
                                                ))}
                                              </div>
                                            ) : null}
                                            <MatchingLetterGrid
                                              rows={[{ id: q.id, label: `Q${q.number ?? idx + 1}` }]}
                                              letters={letters}
                                              getAnswer={() =>
                                                currentMatrixLetter(q.options!, ext.value.listeningAnswers[q.id] ?? '')
                                              }
                                              onAnswer={(id, letter) => {
                                                ext.value.listeningAnswers[id] = resolveMatrixChoice(
                                                  q.options!,
                                                  letter,
                                                );
                                              }}
                                              reviewMode={visibleSection.submitted}
                                              correctById={
                                                q.answer
                                                  ? { [q.id]: currentMatrixLetter(q.options, q.answer) }
                                                  : undefined
                                              }
                                            />
                                          </>
                                        );
                                      })()
                                    ) : (
                                      <>
                                        {q.options ? (
                                          <div className={View.classes('site-row', 'view-listeningmodule')}>
                                            {View.items(q.options).map((opt, __index) => (
                                              <View.Fragment key={View.keyFor(__index)}>
                                                {
                                                  <label
                                                    className={View.classes('site-row', 'view-listeningmodule')}
                                                    style={View.style('font-size:14px;cursor:pointer;')}
                                                  >
                                                    <input
                                                      type="radio"
                                                      name={q.id}
                                                      value={opt}
                                                      disabled={visibleSection.submitted}
                                                      className="view-listeningmodule"
                                                      checked={ext.value.listeningAnswers[q.id] === opt}
                                                      onChange={(__event) => {
                                                        ext.value.listeningAnswers[q.id] = opt;
                                                      }}
                                                    />
                                                    {opt}
                                                  </label>
                                                }
                                              </View.Fragment>
                                            ))}
                                          </div>
                                        ) : (
                                          <>
                                            {!/_{3,}/.test(q.prompt) ? (
                                              <input
                                                disabled={visibleSection.submitted}
                                                placeholder={s.value.answerPlaceholder}
                                                className="view-listeningmodule"
                                                style={View.style(
                                                  'border:1px solid #d9dce2;border-radius:8px;padding:8px 10px;max-width:280px;',
                                                )}
                                                value={ext.value.listeningAnswers[q.id] ?? ''}
                                                onInput={(__event) => {
                                                  ext.value.listeningAnswers[q.id] = View.inputValue(
                                                    __event.currentTarget,
                                                    ext.value.listeningAnswers[q.id],
                                                  );
                                                }}
                                              />
                                            ) : null}
                                          </>
                                        )}
                                      </>
                                    )}
                                  </div>
                                );
                              })()
                            : null}
                        </>
                      }
                    </View.Fragment>
                  ))}
                </div>
                <PracticeBottomBar
                  parts={bottomParts.value}
                  answeredMap={ext.value.listeningAnswers}
                  onSelectPart={switchSection}
                  onJump={jumpToQuestion}
                  onExit={() => navigate(backTarget.value.href)}
                  clockTarget={clockTarget.value}
                  onSubmit={parts.value.every((part) => part.submitted) ? () => navigate(report.value) : submitPaper}
                  submitLabel={parts.value.every((part) => part.submitted) ? s.value.viewAttempt : s.value.submitAndReport}
                  exitLabel={backTarget.value.label}
                  ref={View.refFor(__input, 'timer', (__node) => {
                    timer.value = __node;
                  })}
                />
              </>
            ) : (
              <div className={View.classes('site-empty', 'view-listeningmodule')}>{s.value.noData}</div>
            )}
          </>
        )}
      </section>
    );
  };
});
export default ListeningModule;
