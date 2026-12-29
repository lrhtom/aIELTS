import QuestionActions from '../../components/site/QuestionActions';
import type { MockPractice } from './pages/mockPractice';
import { intersectsMark, selectionRanges, toggleRanges, type ReadingMark } from '../../site/readingMarks';
import {localeStore as language} from '../../i18n'
import * as View from '../../react/view';
import './ReadingModule.css';
import { tick, onMount } from '../../react/view';
import { practiceParts, practicePath } from '../../site/bank';
import { ArrowLeft, Highlighter, Trash2 } from 'lucide-react';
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
import ExamMarkedText, { targetWords } from '../../components/site/ExamMarkedText';
import MatchingLetterGrid from '../../components/site/MatchingLetterGrid';
import type { ExtendedSiteState, ReadingQuestionType } from '../../site/types';
type ViewProps = { mock?: MockPractice; paperJobs?: PaperJob[]; ext: ExtendedSiteState; initialTab?: 'practice' | 'config' };
const ReadingModule = View.component<ViewProps>(function ReadingModule(__input) {
  const ext = View.prop(__input, 'ext');
  const mock = View.prop(__input, 'mock');
  const paperJobs = View.prop(__input, 'paperJobs', () => []);
  const pending = View.computed(() => paperJobs.value.find((job) =>
    'questionType' in job.config && activeRun(job.id),
  ));
  const currentRun = View.computed(() => pending.value && activeRun(pending.value.id));
  const busy = View.computed(() => Boolean(currentRun.value));
  const initialTab = View.prop(__input, 'initialTab', () => 'config' as const);

  const isPractice = View.computed(() => initialTab.value === 'practice');
  const query = View.computed(() => routeStore.value.query);
  const parts = View.computed(() => mock.value?.reading ?? practiceParts(ext.value.readingPassages, query.value));
  const answers = View.computed(() => mock.value?.answers ?? ext.value.readingAnswers);
  const report = View.computed(() => practicePath('/reading/result', query.value));

  const activePassageIdx = View.state(mock.value?.part.selected ?? 0);
  const passage = View.computed(() => parts.value[activePassageIdx.value] ?? parts.value[0]);
  const clockTarget = View.state<HTMLSpanElement>();
  const timer = View.state<{ flushTimer(): void }>();
  const article = View.state<HTMLElement>();
  const showTargets = View.state(true);
  const targets = View.computed(() => targetWords(passage.value?.targetVocab, passage.value?.paragraphs ?? []));
  const showWords = View.state(false);
  const showQuestions = View.state(true);
  const hideMeaning = View.state(false);
  const searchTerm = View.state('');
  const width = View.state(52);
  const dictionaryWidth = View.state(19);
  const selection = View.state('');
  const vocabulary = View.computed(() => {
    if (!showWords.value) return [];
    const words = new Map<string, string>();
    for (const row of (passage.value?.targetVocab ?? '').split(/\n/)) {
      const [term, ...details] = row.trim().split(/\s+-\s+/);
      if (term) words.set(term, details.join(' - '));
    }
    for (const word of targets.value) if (!words.has(word)) words.set(word, '');
    for (const plan of ext.value.plans) for (const word of plan.words) words.set(word.word, word.meaning);
    for (const book of ext.value.notebooks) for (const word of book.entries) words.set(word.word, word.customMeaning);
    const query = searchTerm.value.trim().toLowerCase();
    return [...words].filter(([term]) => term.toLowerCase().includes(query));
  });

  function captureSelection() {
    const current = window.getSelection();
    selection.value =
      current && article.value?.contains(current.anchorNode) && article.value.contains(current.focusNode)
        ? current.toString().trim().slice(0, 180)
        : '';
  }

  function switchPassage(index: number) {
    timer.value?.flushTimer();
    activePassageIdx.value = index;
    if (mock.value) mock.value.part.selected = index;
    selection.value = '';
    void tick().then(() => {
      article.value?.scrollTo(0, 0);
      article.value?.parentElement?.querySelector('.questions-pane')?.scrollTo(0, 0);
    });
  }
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

  const lastAutoType = View.state('');
  const errorMsg = View.state('');

  // Auto-locate the passage containing the requested questionType when arriving from config
  View.watch(() => {
    const reqType = query.value.type ?? '';
    if (mock.value || !isPractice.value || !reqType || reqType === lastAutoType.value) return;
    const hitIdx = parts.value.findIndex((p) => p.questions.some((q) => q.type === reqType));
    if (hitIdx >= 0) activePassageIdx.value = hitIdx;
    lastAutoType.value = reqType;
  });

  // Built-in papers may reuse passage IDs in separate exam attempts.
  const markKey = View.computed(() => mock.value
    ? 'mock:' + mock.value.examId + ':' + activePassageIdx.value
    : passage.value?.id ?? '');
  const highlights = View.computed(() => (passage.value ? (ext.value.readingHighlights[markKey.value] ?? []) : []));

  const backTarget = View.computed(() => {
    if (query.value.mockId)
      return { href: `/mock/${encodeURIComponent(query.value.mockId)}`, label: s.value.backToMock };
    if (query.value.bankId) return { href: '/practice/ai/bank?skill=reading', label: s.value.backToBank };
    return { href: '/practice/ai/reading', label: s.value.backToConfig };
  });

  async function jumpToQuestion(qid: string) {
    showQuestions.value = true;
    await tick();
    const el = document.getElementById(`rd-card-${qid}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  const bottomParts = View.computed(() =>
    parts.value.map((p, idx) => ({
      label: p.label,
      ids: p.questions.map((q) => q.id),
      numbers: p.questions.map((q, i) => q.number ?? i + 1),
      timing: p,
      active: idx === activePassageIdx.value,
    })),
  );

  function hasInlineBlank(prompt: string): boolean {
    return /_{3,}/.test(prompt);
  }

  function splitBlank(prompt: string): [string, string] {
    const m = prompt.match(/_{3,}/);
    if (!m || m.index === undefined) return [prompt, ''];
    return [prompt.slice(0, m.index), prompt.slice(m.index + m[0].length)];
  }

  function matrixLetters(options: string[]): string[] {
    if (options.every((o) => o.length <= 3)) return options;
    return options.map((_, i) => String.fromCharCode(65 + i));
  }

  function usesMatrix(qType: ReadingQuestionType, options?: string[]): boolean {
    if (!options?.length) return false;
    return qType === 'matching_info' || qType === 'matching_features';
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

  const underlines = View.computed(() => ext.value.readingUnderlines?.[markKey.value] ?? []);
  const zhReading = View.computed(() => language.value.startsWith('zh'));
  function hasMark(range: Range) {
    if (!article.value) return false;
    return selectionRanges(article.value, range).some((part) =>
      underlines.value.some((mark) => intersectsMark(mark, part)));
  }
  function markPassage(kind: 'line' | 'highlight', range?: Range) {
    const current = window.getSelection();
    const selected = range ?? (current?.rangeCount ? current.getRangeAt(0) : undefined);
    if (!passage.value || !article.value || !selected) return false;
    const ranges = selectionRanges(article.value, selected);
    if (!ranges.length) return false;
    const key = markKey.value;
    if (kind === 'line') {
      ext.value.readingUnderlines = {
        ...ext.value.readingUnderlines,
        [key]: toggleRanges(underlines.value, ranges),
      };
    } else {
      ext.value.readingHighlights[key] = toggleRanges(highlights.value, ranges, false);
    }
    selection.value = '';
    current?.removeAllRanges();
    return true;
  }

  function clearHighlights() {
    if (!passage.value) return;
    ext.value.readingHighlights[markKey.value] = [];
    if (ext.value.readingUnderlines) delete ext.value.readingUnderlines[markKey.value];
  }

  function removeHighlight(snippet: ReadingMark) {
    if (!passage.value) return;
    ext.value.readingHighlights[markKey.value] = highlights.value.filter((mark) => mark !== snippet);
  }

  async function startSample() {
    const path = samplePractice(ext.value, 'reading');
    if (!path) {
      errorMsg.value = s.value.noData;
      return;
    }
    await tick();
    navigate(path);
  }

  async function generateViaWorkflow() {
    if (busy.value || !validWordRange(ext.value.readingConfig) || missingVocabulary(ext.value.readingConfig)) return;
    if (!canGenerate()) return;
    errorMsg.value = '';
    const config = preparePaperConfig(View.snapshot(ext.value.readingConfig));
    const jobs = paperJobs.value;
    const job = addPaperJob(jobs, config);
    const id = await runPaperJob(jobs, job, ext.value);
    if (!mounted) return;
    if (id) navigate('/reading?bankId=' + encodeURIComponent(id));
    else errorMsg.value = failureMessage(job);
  }
  return () => {
    const visiblePassage = passage.value;
    return (
      <>
        <View.Listener target="document" event="selectionchange" handler={captureSelection} />
        <section className={View.classes('site-page', 'view-readingmodule')}>
          {!isPractice.value || !visiblePassage ? (
          <div className="site-head view-readingmodule">
            <div>
              <a href={isPractice.value ? backTarget.value.href : '/practice/ai'} className="site-btn sm">
                <ArrowLeft size={14} />
                {isPractice.value ? backTarget.value.label : s.value.hub}
              </a>
              <h1>{s.value.reading}</h1>
              {!isPractice.value && <p>{s.value.readingSubtitle}</p>}
            </div>
            {!isPractice.value && (
              <span className="site-pill blue">{s.value.workflowTag} · {ext.value.readingConfig.difficulty}</span>
            )}
          </div>
        ) : null}
        {errorMsg.value ? (
            <div role="alert" className={View.classes('site-alert error', 'view-readingmodule')}>
              {errorMsg.value}
            </div>
          ) : null}
          {!isPractice.value && currentRun.value && (
            <>
              <WorkflowPipelineBar meta={currentRun.value.meta} />
              <div className="site-row" role="status">
                <span className="site-note">{jobText.value.working}</span>
                <a className="site-btn sm" href="/practice/ai/bank?skill=reading">{s.value.backToBank}</a>
                <button className="site-btn sm" onClick={() => currentRun.value?.controller.abort()}>
                  {jobText.value.cancel}
                </button>
              </div>
            </>
          )}
          {!isPractice.value ? (
            <PaperOptions config={ext.value.readingConfig} plans={ext.value.plans} busy={busy.value}
              startSample={startSample} generate={generateViaWorkflow} />
          ) : (
            <>
              {visiblePassage ? (
                <>
                  <ExamUnderline key={visiblePassage.id} selector=".split-view.view-readingmodule"
                    hasMark={hasMark} onMark={(range) => markPassage('line', range)} />
                  <div className="exam-toolbar view-readingmodule">
                    <div className="site-row tools view-readingmodule">
                      <button className="site-btn sm view-readingmodule" aria-pressed={showWords.value}
                        onClick={() => { showWords.value = !showWords.value; }}>{e.value.words}</button>
                      <button className="site-btn sm view-readingmodule" aria-pressed={showQuestions.value}
                        onClick={() => { showQuestions.value = !showQuestions.value; }}>{e.value.questions}</button>
                      {showQuestions.value && (
                        <input type="range" min="35" max="68" aria-label={e.value.width}
                          className="width-slider view-readingmodule" value={width.value}
                          onChange={(event) => { width.value = event.currentTarget.valueAsNumber; }} />
                      )}
                    </div>
                    <span className="exam-time" ref={View.refFor(__input, 'clockTarget', (node) => { clockTarget.value = node; })} />
                    <button className="site-btn sm" aria-pressed={showTargets.value}
                      onClick={() => { showTargets.value = !showTargets.value; }}>
                      {showTargets.value ? e.value.hideTargets : e.value.showTargets}
                    </button>
                  </div>
                  <div
                    className={View.classes(
                      'split-view',
                      showWords.value && 'with-words',
                      !showQuestions.value && 'without-questions',
                      'view-readingmodule',
                    )}
                    style={{ '--text-width': width.value + 'fr', '--question-width': 100 - width.value + 'fr',
                      '--dictionary-width': dictionaryWidth.value + '%' }}
                  >
                    {showWords.value && (
                      <ExamDivider label={e.value.words} column={1} value={dictionaryWidth.value}
                        min={15} max={31} onChange={(next) => { dictionaryWidth.value = next; }} />
                    )}
                    {showQuestions.value && (
                      <ExamDivider label={e.value.width} column={showWords.value ? 2 : 1} value={width.value}
                        min={35} max={68} onChange={(next) => { width.value = next; }} />
                    )}
                    {showWords.value ? (
                      <aside className={View.classes('site-panel vocabulary', 'view-readingmodule')}>
                        <h2 className="view-readingmodule">{e.value.words}</h2>
                        <input
                          type="search"
                          placeholder={e.value.findWord}
                          className={View.classes('inline-inp', 'view-readingmodule')}
                          value={searchTerm.value ?? ''}
                          onInput={(__event) => {
                            searchTerm.value = View.inputValue(__event.currentTarget, searchTerm.value);
                          }}
                        />
                        <label className={View.classes('site-row', 'view-readingmodule')}>
                          <input
                            type="checkbox"
                            className="view-readingmodule"
                            checked={hideMeaning.value}
                            onChange={(__event) => {
                              hideMeaning.value = __event.currentTarget.checked;
                            }}
                          />
                          {e.value.hidden}
                        </label>
                        {View.items(vocabulary.value).length ? (
                          View.items(vocabulary.value).map(([term, meaning], __index) => (
                            <View.Fragment key={View.keyFor(__index)}>
                              {
                                <div className="view-readingmodule">
                                  <strong className="view-readingmodule">{term}</strong>
                                  {!hideMeaning.value ? (
                                    <p className={View.classes('site-note', 'view-readingmodule')}>{meaning}</p>
                                  ) : null}
                                </div>
                              }
                            </View.Fragment>
                          ))
                        ) : (
                          <p className={View.classes('site-note', 'view-readingmodule')}>{e.value.noWords}</p>
                        )}
                      </aside>
                    ) : null}
                    <article
                      className={View.classes('site-panel passage-pane', 'view-readingmodule')}
                      ref={View.refFor(__input, 'article', (__node) => {
                        article.value = __node;
                      })}
                    >
                      <div
                        className={View.classes('site-row mark-tools', 'view-readingmodule')}
                        style={View.style('justify-content:space-between;margin-bottom:10px;')}
                      >
                        <span className={View.classes('site-pill blue', 'view-readingmodule')}>
                          {visiblePassage.label}
                        </span>
                        <div className={View.classes('site-row', 'view-readingmodule')}>
                          {selection.value ? (
                            <button
                              onMouseDown={(event) => event.preventDefault()}
                              onClick={() => {
                                searchTerm.value = selection.value;
                                showWords.value = true;
                              }}
                              className={View.classes('site-btn sm', 'view-readingmodule')}
                            >
                              {e.value.words}
                              {' · '}
                              {selection.value.slice(0, 20)}
                            </button>
                          ) : null}
                          <button
                            disabled={!selection.value}
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => markPassage('highlight')}
                            className={View.classes('site-btn sm', 'view-readingmodule')}
                          >
                            <Highlighter size={13} />
                            {s.value.highlightSelected}
                          </button>
                          <button className="site-btn sm" disabled={!selection.value} onMouseDown={e=>e.preventDefault()} onClick={() => markPassage('line')}><u>{zhReading.value?'划线 / 取消':'Underline / remove'}</u></button>
 {highlights.value.length || underlines.value.length ? (
                            <button
                              aria-label={s.value.clearHighlights}
                              onClick={clearHighlights}
                              className={View.classes('site-btn sm', 'view-readingmodule')}
                            >
                              <Trash2 size={13} />
                            </button>
                          ) : null}
                        </div>
                      </div>
                      <h2
                        className="view-readingmodule"
                        style={View.style('font-size:18px;font-weight:650;margin-bottom:12px;')}
                      >
                        {visiblePassage.title}
                      </h2>
                      {View.items(visiblePassage.paragraphs).map((para, __index) => (
                        <View.Fragment key={View.keyFor(__index)}>
                          {
                            <p className={View.classes('para', 'view-readingmodule')}>
                              <strong className="view-readingmodule">
                                {para.key}
                                {'.'}
                              </strong>{' '}
                              <span data-reading-paragraph={__index}><ExamMarkedText paragraph={__index} text={para.text} highlights={highlights.value} underlines={underlines.value} targets={showTargets.value ? targets.value : []} /></span>
                            </p>
                          }
                        </View.Fragment>
                      ))}
                      {highlights.value.length ? (
                        <div className={View.classes('hl-box', 'view-readingmodule')}>
                          <strong className="view-readingmodule">{s.value.highlights}</strong>
                          {View.items(highlights.value).map((h, __index) => (
                            <View.Fragment key={View.keyFor(__index)}>
                              {
                                <div
                                  className={View.classes('site-row', 'view-readingmodule')}
                                  style={View.style('justify-content:space-between;')}
                                >
                                  <small className="view-readingmodule" style={View.style('flex:1;')}>
                                    {typeof h === 'string' ? h : h.text}
                                  </small>
                                  <button
                                    aria-label={s.value.delete}
                                    onClick={() => removeHighlight(h)}
                                    className={View.classes('site-btn sm', 'view-readingmodule')}
                                  >
                                    <Trash2 size={12} />
                                  </button>
                                </div>
                              }
                            </View.Fragment>
                          ))}
                        </div>
                      ) : null}
                    </article>
                    {showQuestions.value ? (
                      <div className={View.classes('questions-pane', 'view-readingmodule')}>
                        {View.items(visiblePassage.questions).map((q, idx) => (
                          <View.Fragment key={View.keyFor(q.id)}>
                            {(() => {
                              const isCorrect = matchesAnswer(q, answers.value[q.id]);
                              return (
                                <div
                                  id={`rd-card-${q.id}`}
                                  className={View.classes('site-panel', 'view-readingmodule')}
                                  style={View.style('display:grid;gap:10px;')}
                                >
                                  <div
                                    className={View.classes('site-row', 'view-readingmodule')}
                                    style={View.style('justify-content:space-between;')}
                                  >
                                    <span className={View.classes('site-pill', 'view-readingmodule')}>
                                      {'Q'}
                                      {q.number ?? idx + 1}
                                      {' · '}
                                      {paperLabel(q.type)}
 </span>
                                    <details>
                                      <summary>{e.value.howToAnswer}</summary>
                                      <p className="site-note">{questionHint(q.type)}</p>
                                    </details>
                                    {!visiblePassage.submitted && <QuestionActions mock={mock.value} id={q.id} answers={answers.value} />}
                                    {visiblePassage.submitted && q.answer ? (
                                      <span
                                        className={View.classes(
                                          'site-pill',
                                          isCorrect && 'green',
                                          !isCorrect && 'red',
                                          'view-readingmodule',
                                        )}
                                      >
                                        {isCorrect ? s.value.correctLabel : q.answer}
                                      </span>
                                    ) : null}
                                  </div>
                                  {q.instructions ? (
                                    <p
                                      className={View.classes('site-note', 'view-readingmodule')}
                                      style={View.style('white-space:pre-line')}
                                    >
                                      {instructionText(q.instructions)}
                                    </p>
                                  ) : null}
                                  {!q.options?.length && hasInlineBlank(q.prompt) ? (
                                    (() => {
                                      const [before, after] = splitBlank(q.prompt);
                                      return (
                                        <p className={View.classes('inline-prompt', 'view-readingmodule')}>
                                          {before}{' '}
                                          <input
                                            disabled={visiblePassage.submitted}
                                            aria-label={s.value.inlineBlankAria.replace('{n}', String(idx + 1))}
                                            placeholder={s.value.answerPlaceholder}
                                            className={View.classes('blank-inp', 'view-readingmodule')}
                                            value={answers.value[q.id] ?? ''}
                                            onInput={(__event) => {
                                              answers.value[q.id] = View.inputValue(
                                                __event.currentTarget,
                                                answers.value[q.id],
                                              );
                                            }}
                                          />{' '}
                                          {after}
                                        </p>
                                      );
                                    })()
                                  ) : (
                                    <p
                                      className="view-readingmodule"
                                      style={View.style('font-size:14.5px;line-height:1.6;')}
                                    >
                                      {q.prompt}
                                    </p>
                                  )}
                                  {usesMatrix(q.type, q.options) && q.options ? (
                                    (() => {
                                      const letters = matrixLetters(q.options);
                                      return (
                                        <>
                                          {q.options.some((o) => o.length > 3) ? (
                                            <div className={View.classes('legend-box', 'view-readingmodule')}>
                                              {View.items(q.options).map((opt, oi) => (
                                                <View.Fragment key={View.keyFor(oi)}>
                                                  {
                                                    <span className="view-readingmodule">
                                                      <strong className="view-readingmodule">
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
                                              answers.value[id] = resolveMatrixChoice(q.options!, letter);
                                            }}
                                            reviewMode={visiblePassage.submitted}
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
                                      {q.type === 'matching_headings' && q.options ? (
                                        <select
                                          disabled={visiblePassage.submitted}
                                          aria-label={q.prompt}
                                          className={View.classes('inline-inp', 'view-readingmodule')}
                                          value={answers.value[q.id] ?? ''}
                                          onChange={(__event) => {
                                            answers.value[q.id] = View.inputValue(
                                              __event.currentTarget,
                                              answers.value[q.id],
                                            );
                                          }}
                                        >
                                          <option value="" className="view-readingmodule">
                                            {s.value.selectHeading}
                                          </option>
                                          {View.items(q.options).map((opt, __index) => (
                                            <View.Fragment key={View.keyFor(__index)}>
                                              {
                                                <option value={opt} className="view-readingmodule">
                                                  {opt}
                                                </option>
                                              }
                                            </View.Fragment>
                                          ))}
                                        </select>
                                      ) : (
                                        <>
                                          {q.options ? (
                                            <div
                                              className="view-readingmodule"
                                              style={View.style('display:grid;gap:6px;')}
                                            >
                                              {View.items(q.options).map((opt, __index) => (
                                                <View.Fragment key={View.keyFor(__index)}>
                                                  {
                                                    <label className={View.classes('opt-row', 'view-readingmodule')}>
                                                      <input
                                                        type="radio"
                                                        name={q.id}
                                                        value={opt}
                                                        disabled={visiblePassage.submitted}
                                                        className="view-readingmodule"
                                                        checked={answers.value[q.id] === opt}
                                                        onChange={(__event) => {
                                                          answers.value[q.id] = opt;
                                                        }}
                                                      />
                                                      <span className="view-readingmodule">{opt}</span>
                                                    </label>
                                                  }
                                                </View.Fragment>
                                              ))}
                                            </div>
                                          ) : (
                                            <>
                                              {!hasInlineBlank(q.prompt) ? (
                                                <input
                                                  disabled={visiblePassage.submitted}
                                                  placeholder={s.value.answerPlaceholder}
                                                  className={View.classes('inline-inp', 'view-readingmodule')}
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
                                    </>
                                  )}
                                </div>
                              );
                            })()}
                          </View.Fragment>
                        ))}
                      </div>
                    ) : null}
                  </div>
                  <PracticeBottomBar
                    parts={bottomParts.value}
                    answeredMap={answers.value}
                    onSelectPart={switchPassage}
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
                <div className={View.classes('site-empty', 'view-readingmodule')}>{s.value.noData}</div>
              )}
            </>
          )}
        </section>
      </>
    );
  };
});
export default ReadingModule;
