import QuestionActions from '../../components/site/QuestionActions';
import type { MockPractice } from './pages/mockPractice';
import { OrientationFeatures } from '../../components/site/ListeningMaterial';
import * as View from '../../react/view';
import './ListeningModule.css';
import { tick, onMount } from '../../react/view';
import listeningMap from '../../site/catalog/listening-map.jpg';
import { practiceParts, practicePath } from '../../site/bank';
import { ArrowLeft } from 'lucide-react';
import { jobText } from '../../i18n/paperJobs';
import { activeRun, addPaperJob, canGenerate, failureMessage, runPaperJob, type PaperJob } from '../../site/paperJobs';
import { siteText as s } from '../../i18n/site';
import { navigate, routeStore } from '../../router';
import { paperLabel, questionHint } from '../../i18n/paperLabels';
import { examText as e } from '../../i18n/exam';
import { validWordRange } from '../../site/paperWorkflow';
import { confirmSubmission, instructionText, matchesAnswer, samplePractice } from '../../site/examReview';
import PaperOptions from '../../components/site/PaperOptions';
import { missingVocabulary, preparePaperConfig } from '../../site/paperOptions';
import WorkflowPipelineBar from '../../components/site/WorkflowPipelineBar';
import { ExamDivider, ExamUnderline } from '../../components/site/ExamTools';
import PracticeBottomBar from '../../components/site/PracticeBottomBar';
import ListeningPlayer from '../../components/site/ListeningPlayer';
import MatchingLetterGrid from '../../components/site/MatchingLetterGrid';
import type { ExtendedSiteState } from '../../site/types';
type ViewProps = { mock?: MockPractice; paperJobs?: PaperJob[]; ext: ExtendedSiteState; initialTab?: 'practice' | 'config' };
const ListeningModule = View.component<ViewProps>(function ListeningModule(__input) {
  const ext = View.prop(__input, 'ext');
  const mock = View.prop(__input, 'mock');
  const paperJobs = View.prop(__input, 'paperJobs', () => []);
  const pending = View.computed(() => paperJobs.value.find((job) =>
    !('questionType' in job.config) && activeRun(job.id),
  ));
  const currentRun = View.computed(() => pending.value && activeRun(pending.value.id));
  const busy = View.computed(() => Boolean(currentRun.value));
  const initialTab = View.prop(__input, 'initialTab', () => 'config' as const);

  const isPractice = View.computed(() => initialTab.value === 'practice');
  const query = View.computed(() => routeStore.value.query);
  const parts = View.computed(() => mock.value?.listening ?? practiceParts(ext.value.listeningSections, query.value));
  const answers = View.computed(() => mock.value?.answers ?? ext.value.listeningAnswers);
  const report = View.computed(() => practicePath('/listening/result', query.value));

  const clockTarget = View.state<HTMLSpanElement>();
  const timer = View.state<{ flushTimer(): void }>();
  let mounted = false;
  onMount(() => {
    mounted = true;
    return () => { mounted = false; };
  });

  async function submitPaper() {
    if (mock.value) return mock.value.end('submit');
    if (!confirmSubmission(parts.value, answers.value, e.value.confirm)) return;
    for (const part of parts.value) part.submitted = true;
    await tick();
    navigate(report.value);
  }

  const activeSecIdx = View.state(mock.value?.part.selected ?? 0);
  const width = View.state(52);
  const showQuestions = View.state(true);
  const lastAutoType = View.state('');
  const errorMsg = View.state('');

  View.watch(() => {
    const reqType = query.value.type ?? '';
    if (mock.value || !isPractice.value || !reqType || reqType === lastAutoType.value) return;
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

  async function jumpToQuestion(qid: string) {
    if (!showQuestions.value) {
      showQuestions.value = true;
      await tick();
    }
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
        return { text: '', id: question.id, label: String(question.number ?? number) };
      }),
    }));
  });
  // Keep the material pane useful even for sections without a map or a form.
  const groups = View.computed(() => {
    const rows: { first: number; last: number; type: string; instruction: string; id: string }[] = [];
    section.value?.questions.forEach((question, i) => {
      const number = question.number ?? i + 1;
      const previous = rows.at(-1);
      const instruction = question.instructions?.trim() || questionHint(question.type);
      if (previous && previous.type === question.type && previous.instruction === instruction) {
        previous.last = number;
      } else {
        rows.push({ first: number, last: number, type: question.type, instruction, id: question.id });
      }
    });
    return rows;
  });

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
    if (mock.value) mock.value.part.selected = idx;
    document.querySelectorAll('.listening-paper > article, .listening-paper > .questions-pane')
      .forEach((pane) => pane.scrollTo(0, 0));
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
    if (busy.value || !validWordRange(ext.value.listeningConfig) || missingVocabulary(ext.value.listeningConfig)) return;
    if (!canGenerate()) return;
    errorMsg.value = '';
    const config = preparePaperConfig(View.snapshot(ext.value.listeningConfig));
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
          <PaperOptions config={ext.value.listeningConfig} plans={ext.value.plans} busy={busy.value}
            startSample={startSample} generate={generateViaWorkflow} />
        ) : (
          <>
            {visibleSection ? (
              <>
                <ExamUnderline key={View.keyFor(visibleSection)} selector=".listening-paper.view-listeningmodule" />
                <div className="exam-toolbar view-listeningmodule">
                  <div className="site-row listening-sections">
                    {parts.value.map((sec, idx) => (
                      <button key={sec.number} onClick={() => switchSection(idx)}
                        aria-pressed={activeSecIdx.value === idx}
                        className={View.classes('site-btn sm', activeSecIdx.value === idx && 'primary')}>
                        Section {sec.number}
                      </button>
                    ))}
                  </div>
                  <div className="listening-elapsed">
                    {!mock.value && <span className="site-note">{e.value.elapsed}</span>}
                    <span className="exam-time" ref={View.refFor(__input, 'clockTarget', (node) => { clockTarget.value = node; })} />
                  </div>
                  <div className="site-row listening-tools">
                    {showQuestions.value && (
                      <input type="range" min="35" max="68" aria-label={e.value.materialWidth}
                        className="width-slider" value={width.value}
                        onChange={(event) => { width.value = event.currentTarget.valueAsNumber; }} />
                    )}
                    <button className="site-btn sm" aria-pressed={showQuestions.value}
                      onClick={() => { showQuestions.value = !showQuestions.value; }}>
                      {e.value.questions}
                    </button>
                  </div>
                </div>
                <div className={View.classes('split-view listening-paper view-listeningmodule',
                    !showQuestions.value && 'without-questions')}
                  style={{ '--text-width': width.value + 'fr', '--question-width': 100 - width.value + 'fr' }}>
                  {showQuestions.value && (
                    <ExamDivider label={e.value.materialWidth} column={1} value={width.value}
                      min={35} max={68} onChange={(next) => { width.value = next; }} />
                  )}
                  <article className="site-panel listening-material view-listeningmodule">
                    <h1>{visibleSection.title}</h1>
                    <ListeningPlayer key={View.keyFor(visibleSection)} transcript={visibleSection.transcript} />
                    <div className="listening-instructions">
                      {groups.value.map((group) => (
                        <div key={group.id}>
                          <button onClick={() => jumpToQuestion(group.id)}>
                            Q{group.first}{group.last !== group.first && '–' + group.last} · {paperLabel(group.type)}
                          </button>
                          <p>{instructionText(group.instruction)}</p>
                        </div>
                      ))}
                    </div>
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
                                        <input
                                          id={'ls-field-' + id}
                                          disabled={visibleSection.submitted}
                                          aria-label={s.value.inlineBlankAria.replace('{n}', cell.label!)}
                                          placeholder={'Q' + cell.label}
                                          className={View.classes('blank-inp', 'view-listeningmodule')}
                                          value={answers.value[id] ?? ''}
                                          onChange={(event) => { answers.value[id] = event.currentTarget.value; }}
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
                    {visibleSection.mapLabels && !visibleSection.hasMap ? (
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
                          {visibleSection.source !== 'workflow' && !visibleSection.copyOf?.startsWith('legacy:') ? (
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
                          <OrientationFeatures points={visibleSection.mapFeatures} markers={visibleSection.mapLabels} />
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
                    visibleSection.source !== 'workflow' && !visibleSection.copyOf?.startsWith('legacy:') && visibleSection.scenario === 'science_lecture' &&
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
                  </article>
                  {showQuestions.value && (
                    <div className="questions-pane view-listeningmodule">
                      {visibleSection.questions.map((q, idx) => {
                        const ok = matchesAnswer(q, answers.value[q.id], 'listening');
                        return (
                          <div key={q.id} id={'ls-card-' + q.id} className="site-panel view-listeningmodule">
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
                              <details>
                                <summary>{e.value.howToAnswer}</summary>
                                <p className="site-note">{questionHint(q.type)}</p>
                              </details>
                              {!visibleSection.submitted && <QuestionActions mock={mock.value} id={q.id} answers={answers.value} />}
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
                                {instructionText(q.instructions)}
                              </p>
                            ) : null}
                            {!q.options?.length && /_{3,}/.test(q.prompt) ? (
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
                                      value={answers.value[q.id] ?? ''}
                                      onInput={(__event) => {
                                        answers.value[q.id] = View.inputValue(
                                          __event.currentTarget,
                                          answers.value[q.id],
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
                            {(q.type === 'map' || q.type === 'matching') && q.options?.length ? (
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
                                        currentMatrixLetter(q.options!, answers.value[q.id] ?? '')
                                      }
                                      onAnswer={(id, letter) => {
                                        answers.value[id] = resolveMatrixChoice(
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
                                {q.options?.length ? (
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
                                              checked={answers.value[q.id] === opt}
                                              onChange={(__event) => {
                                                answers.value[q.id] = opt;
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
                                        aria-label={s.value.inlineBlankAria.replace('{n}', String(q.number ?? idx + 1))}
                                        placeholder={s.value.answerPlaceholder}
                                        className="view-listeningmodule"
                                        type="text"
                                        value={answers.value[q.id] ?? ''}
                                        onInput={(__event) => {
                                          answers.value[q.id] = View.inputValue(
                                            __event.currentTarget,
                                            answers.value[q.id],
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
                      })}
                    </div>
                  )}
                </div>
                <PracticeBottomBar
                  parts={bottomParts.value}
                  answeredMap={answers.value}
                  onSelectPart={switchSection}
                  onJump={jumpToQuestion}
                  onExit={() => mock.value ? mock.value.end('forfeit') : navigate(backTarget.value.href)}
                  mock={mock.value}
                  clockTarget={clockTarget.value}
                  onSubmit={!mock.value && parts.value.every((part) => part.submitted) ? () => navigate(report.value) : submitPaper}
                  submitLabel={!mock.value && parts.value.every((part) => part.submitted) ? s.value.viewAttempt : s.value.submitAndReport}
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
