import * as View from '../../react/view';
import './ListeningModule.css';
import { tick, onDestroy } from '../../react/view';
import listeningMap from '../../site/catalog/listening-map.jpg';
import { practiceParts, practicePath, resetPractice } from '../../site/bank';
import { ArrowLeft, Check, RotateCcw, WandSparkles } from 'lucide-react';
import { apiClient } from '../../api';
import { siteText as s } from '../../i18n/site';
import { navigate, routeStore } from '../../router';
import { examText as e } from '../../i18n/exam';
import { generatePaper, validWordRange, listeningTypes } from '../../site/paperWorkflow';
import { confirmSubmission, itemPath, matchesAnswer, samplePractice } from '../../site/examReview';
import ExamVocabularyConfig from '../../components/site/ExamVocabularyConfig';
import WorkflowPipelineBar from '../../components/site/WorkflowPipelineBar';
import PracticeBottomBar from '../../components/site/PracticeBottomBar';
import ExamSpeech from '../../components/site/ExamSpeech';
import MatchingLetterGrid from '../../components/site/MatchingLetterGrid';
import type { DifficultyBand, ExtendedSiteState, WorkflowRunMeta } from '../../site/types';
type ViewProps = { ext: ExtendedSiteState; initialTab?: 'practice' | 'config' };
const ListeningModule = View.component<ViewProps>(function ListeningModule(__input) {
  const ext = View.prop(__input, 'ext');
  const initialTab = View.prop(__input, 'initialTab', () => 'config' as const);

  const difficulties: DifficultyBand[] = ['6.0', '6.5', '7.0', '7.5', '8.0', '8.5'];
  const sectionNumbers = [1, 2, 3, 4] as const;
  const sectionScenarios: Record<1 | 2 | 3 | 4, string[]> = {
    1: [
      'random',
      'accommodation',
      'job_enquiry',
      'gym_signup',
      'travel_booking',
      'library_signup',
      'event_booking',
      'restaurant_booking',
    ],
    2: ['random', 'museum_tour', 'campus_orientation', 'park_intro', 'facility_opening', 'radio_show'],
    3: ['random', 'tutorial_discussion', 'group_project', 'thesis_meeting', 'assignment_review'],
    4: ['random', 'history_lecture', 'science_lecture', 'social_science_lecture', 'business_lecture', 'health_lecture'],
  };

  const scenarios = [...new Set(Object.values(sectionScenarios).flat())];
  const singleSection = View.computed(() => ext.value.listeningConfig.fullScope === 'single');
  const isPractice = View.computed(() => initialTab.value === 'practice');
  const query = View.computed(() => routeStore.value.query);
  const parts = View.computed(() => practiceParts(ext.value.listeningSections, query.value));
  const report = View.computed(() => practicePath('/listening/result', query.value));

  const timer = View.state<{ flushTimer(): void }>();
  const controller = new AbortController();

  onDestroy(() => controller.abort());

  async function checkPart() {
    if (!section.value || !confirmSubmission([section.value], ext.value.listeningAnswers, e.value.confirm)) return;
    timer.value?.flushTimer();
    section.value.submitted = true;
    const target = itemPath(practicePath('/listening/analysis', query.value), section.value.questions[0]?.id);
    await tick();
    navigate(target);
  }

  async function submitPaper() {
    if (!confirmSubmission(parts.value, ext.value.listeningAnswers, e.value.confirm)) return;
    for (const part of parts.value) part.submitted = true;
    await tick();
    navigate(report.value);
  }

  const activeSecIdx = View.state(0);
  const lastAutoType = View.state('');
  const showTranscript = View.state(false);
  const wfMeta = View.state<WorkflowRunMeta | null>(null);
  const busy = View.state(false);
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

  const score = View.computed(() => {
    if (!section.value) return { right: 0, total: 0 };
    const items = section.value.questions.filter((q) => q.answer);
    const right = items.filter((q) => matchesAnswer(q, ext.value.listeningAnswers[q.id])).length;
    return { right, total: items.length };
  });

  function findSlotQuestionId(token: string): string | null {
    const num = token.match(/\d+/)?.[0];
    if (!num) return null;
    const matching = section.value?.questions.find((q) => q.number === Number(num));
    if (matching) return matching.id;
    const candidate = `ls-q${num}`;
    if (section.value?.questions.some((q) => q.id === candidate)) return candidate;
    return section.value?.questions[Number(num) - 1]?.id ?? null;
  }

  function splitFormSlot(value: string): { before: string; slotId: string | null; label: string; after: string } {
    const m = value.match(/\[Q(\d+)\]/i);
    if (!m || m.index === undefined) return { before: value, slotId: null, label: '', after: '' };
    return {
      before: value.slice(0, m.index),
      slotId: findSlotQuestionId(m[0]),
      label: m[1]!,
      after: value.slice(m.index + m[0].length),
    };
  }

  const formSlots = View.computed(
    () =>
      section.value?.formRows?.map((row) => ({
        field: row.label,
        ...splitFormSlot(row.value),
      })) ?? [],
  );
  const formIds = View.computed(() => new Set(formSlots.value.map((row) => row.slotId)));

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
    showTranscript.value = false;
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
    busy.value = true;
    errorMsg.value = '';
    try {
      const config = View.snapshot(ext.value.listeningConfig);
      config.fullScope ??= 'all';
      config.sectionNum ??= 1;
      const result = await generatePaper(
        config,
        apiClient.getCsrfToken(),
        controller.signal,
        (meta) => (wfMeta.value = meta),
        ext.value.aiRetryLimit,
      );
      if (controller.signal.aborted) return;
      const paperId = result.data?.[0]?.paperId;
      if (!result.ok || !result.data || !paperId) {
        errorMsg.value = s.value.wfUnavailable;
        return;
      }
      ext.value.listeningSections.unshift(...result.data);
      await tick();
      navigate('/listening?bankId=' + paperId);
    } catch {
      if (!controller.signal.aborted) errorMsg.value = s.value.wfUnavailable;
    } finally {
      busy.value = false;
    }
  }
  return () => {
    const visibleSection = section.value;
    return (
      <section className={View.classes('site-page', 'view-listeningmodule')}>
        <div className={View.classes('site-head', 'view-listeningmodule')}>
          <div className="view-listeningmodule">
            {isPractice.value ? (
              <button
                onClick={async () => {
                  timer.value?.flushTimer();
                  await tick();
                  navigate(backTarget.value.href);
                }}
                className={View.classes('site-btn sm', 'view-listeningmodule')}
                style={View.style('margin-bottom:8px;')}
              >
                <ArrowLeft size={14} />
                {backTarget.value.label}
              </button>
            ) : (
              <a href="/practice/ai" className={View.classes('site-btn sm', 'view-listeningmodule')}>
                <ArrowLeft size={14} />
                {s.value.hub}
              </a>
            )}
            <h1 className="view-listeningmodule">{s.value.listening}</h1>
            {!isPractice.value ? <p className="view-listeningmodule">{s.value.listeningSubtitle}</p> : null}
          </div>
          {isPractice.value ? (
            <span className={View.classes('site-pill blue', 'view-listeningmodule')}>
              {parts.value.reduce((sum, item) => sum + item.questions.length, 0)} {s.value.questionCount}
            </span>
          ) : (
            <span className={View.classes('site-pill blue', 'view-listeningmodule')}>
              {s.value.workflowTag}
              {' · '}
              {ext.value.listeningConfig.difficulty}
            </span>
          )}
        </div>
        {errorMsg.value ? (
          <div role="alert" className={View.classes('site-alert error', 'view-listeningmodule')}>
            {errorMsg.value}
          </div>
        ) : null}
        <WorkflowPipelineBar meta={wfMeta.value} />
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
                              {qt.replaceAll('_', ' ')}
                            </option>
                          }
                        </View.Fragment>
                      ))}
                    </select>
                  </label>
                  <label className={View.classes('site-field', 'view-listeningmodule')}>
                    <span className="view-listeningmodule">{e.value.scenario}</span>
                    <select
                      className="view-listeningmodule"
                      value={ext.value.listeningConfig.scenario ?? ''}
                      onChange={(__event) => {
                        ext.value.listeningConfig.scenario = View.inputValue(
                          __event.currentTarget,
                          ext.value.listeningConfig.scenario,
                        );
                      }}
                    >
                      {View.items(scenarios).map((scenario, __index) => (
                        <View.Fragment key={View.keyFor(__index)}>
                          {
                            <option value={scenario} className="view-listeningmodule">
                              {scenario.replaceAll('_', ' ')}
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
                                              {sc.replaceAll('_', ' ')}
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
                <div
                  className={View.classes('site-row', 'view-listeningmodule')}
                  style={View.style('margin-bottom: 12px;')}
                >
                  {View.items(parts.value).map((sec, idx) => (
                    <View.Fragment key={View.keyFor(idx)}>
                      {
                        <button
                          onClick={() => switchSection(idx)}
                          className={View.classes(
                            'site-btn sm',
                            activeSecIdx.value === idx && 'primary',
                            'view-listeningmodule',
                          )}
                        >
                          {' Section '}
                          {sec.number}
                        </button>
                      }
                    </View.Fragment>
                  ))}
                </div>
                <div
                  className={View.classes('site-panel listening-paper', 'view-listeningmodule')}
                  style={View.style('display:grid;gap:14px;')}
                >
                  <div
                    className={View.classes('site-row audio-tools', 'view-listeningmodule')}
                    style={View.style('justify-content:space-between;')}
                  >
                    <div className={View.classes('site-row', 'view-listeningmodule')}>
                      <strong className="view-listeningmodule">{visibleSection.title}</strong>
                      <button
                        onClick={() => (showTranscript.value = !showTranscript.value)}
                        className={View.classes('site-btn sm', 'view-listeningmodule')}
                      >
                        {showTranscript.value ? s.value.hideTranscript : s.value.showTranscript}
                      </button>
                    </div>
                    <View.Fragment key={View.keyFor(visibleSection)}>
                      {<ExamSpeech transcript={visibleSection.transcript} />}
                    </View.Fragment>
                  </div>
                  {showTranscript.value ? (
                    <p className={View.classes('transcript', 'view-listeningmodule')}>{visibleSection.transcript}</p>
                  ) : null}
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
                          {View.items(formSlots.value).map((row, __index) => (
                            <View.Fragment key={View.keyFor(__index)}>
                              {
                                <tr
                                  id={row.slotId ? 'ls-card-' + row.slotId : undefined}
                                  className="view-listeningmodule"
                                >
                                  <td className="view-listeningmodule">
                                    <strong className="view-listeningmodule">{row.field}</strong>
                                  </td>
                                  <td className="view-listeningmodule">
                                    {row.slotId ? (
                                      <>
                                        {row.before}{' '}
                                        <input
                                          disabled={visibleSection.submitted}
                                          aria-label={s.value.inlineBlankAria.replace('{n}', row.label)}
                                          placeholder={`Q${row.label}`}
                                          className={View.classes('blank-inp', 'view-listeningmodule')}
                                          value={ext.value.listeningAnswers[row.slotId] ?? ''}
                                          onInput={(__event) => {
                                            if (!row.slotId) return;
                                            ext.value.listeningAnswers[row.slotId] = View.inputValue(
                                              __event.currentTarget,
                                              ext.value.listeningAnswers[row.slotId],
                                            );
                                          }}
                                        />{' '}
                                        {row.after}
                                      </>
                                    ) : (
                                      <>
                                        {row.before}
                                        {row.label ? '[Q' + row.label + ']' : ''}
                                        {row.after}
                                      </>
                                    )}
                                  </td>
                                </tr>
                              }
                            </View.Fragment>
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
                              const x = visibleSection.source === 'workflow' ? 24 + pt.x * 3.12 : pt.x;
                              const y = visibleSection.source === 'workflow' ? 24 + pt.y * 1.92 : pt.y;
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
                  !visibleSection.paperId &&
                  visibleSection.questions.some((q) => q.type === 'flowchart') ? (
                    <div
                      aria-label={s.value.flowchartTitle}
                      className={View.classes('flow-strip', 'view-listeningmodule')}
                    >
                      <span className={View.classes('flow-step', 'view-listeningmodule')}>{'1. Intake Screen'}</span>
                      <span className={View.classes('flow-arrow', 'view-listeningmodule')}>{'→'}</span>
                      <span className={View.classes('flow-step', 'view-listeningmodule')}>{'2. Sand Filtration'}</span>
                      <span className={View.classes('flow-arrow', 'view-listeningmodule')}>{'→'}</span>
                      <span className={View.classes('flow-step', 'view-listeningmodule')}>{'3. RO Membranes'}</span>
                      <span className={View.classes('flow-arrow', 'view-listeningmodule')}>{'→'}</span>
                      <span className={View.classes('flow-step', 'view-listeningmodule')}>{'4. Remineralisation'}</span>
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
                                        {q.type}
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
                  <div
                    className={View.classes('site-row', 'view-listeningmodule')}
                    style={View.style('padding-top:8px;')}
                  >
                    {!visibleSection.submitted ? (
                      <button onClick={checkPart} className={View.classes('site-btn primary', 'view-listeningmodule')}>
                        <Check size={15} />
                        {s.value.checkAnswers}
                      </button>
                    ) : (
                      <>
                        <span className={View.classes('site-pill', 'view-listeningmodule')}>
                          {score.value.total
                            ? `${s.value.scoreLabel} · ${score.value.right} / ${score.value.total}`
                            : s.value.pendingGrade}
                        </span>
                        <a href={report.value} className={View.classes('site-btn primary sm', 'view-listeningmodule')}>
                          {s.value.viewAttempt}
                        </a>
                        <button
                          onClick={() => resetPractice(visibleSection, ext.value)}
                          className={View.classes('site-btn', 'view-listeningmodule')}
                        >
                          <RotateCcw size={14} />
                          {s.value.resetAttempt}
                        </button>
                      </>
                    )}
                  </div>
                </div>
                <PracticeBottomBar
                  parts={bottomParts.value}
                  answeredMap={ext.value.listeningAnswers}
                  onSelectPart={switchSection}
                  onJump={jumpToQuestion}
                  onExit={() => navigate(backTarget.value.href)}
                  onSubmit={submitPaper}
                  submitLabel={s.value.submitAndReport}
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
