import * as View from '../../react/view';
import './ReadingModule.css';
import { tick, onDestroy } from '../../react/view';
import { practiceParts, practicePath, resetPractice } from '../../site/bank';
import { ArrowLeft, Check, Highlighter, RotateCcw, Trash2, WandSparkles } from 'lucide-react';
import { apiClient } from '../../api';
import { siteText as s } from '../../i18n/site';
import { navigate, routeStore } from '../../router';
import { examText as e } from '../../i18n/exam';
import { generatePaper, validWordRange, readingGroups } from '../../site/paperWorkflow';
import { confirmSubmission, itemPath, matchesAnswer, samplePractice } from '../../site/examReview';
import ExamVocabularyConfig from '../../components/site/ExamVocabularyConfig';
import WorkflowPipelineBar from '../../components/site/WorkflowPipelineBar';
import PracticeBottomBar from '../../components/site/PracticeBottomBar';
import ExamMarkedText from '../../components/site/ExamMarkedText';
import MatchingLetterGrid from '../../components/site/MatchingLetterGrid';
import type { DifficultyBand, ExtendedSiteState, ReadingQuestionType, WorkflowRunMeta } from '../../site/types';
type ViewProps = { ext: ExtendedSiteState; initialTab?: 'practice' | 'config' };
const ReadingModule = View.component<ViewProps>(function ReadingModule(__input) {
  const ext = View.prop(__input, 'ext');
  const initialTab = View.prop(__input, 'initialTab', () => 'config' as const);

  const difficulties: DifficultyBand[] = ['6.0', '6.5', '7.0', '7.5', '8.0', '8.5'];
  const groups = Object.keys(readingGroups) as (keyof typeof readingGroups)[];
  const customMix = View.computed(
    () => ext.value.readingConfig.mode === 'full' && ext.value.readingConfig.fullScope === 'single',
  );

  function selectType(type: ReadingQuestionType) {
    if (!customMix.value) {
      ext.value.readingConfig.questionType = type;
      return;
    }
    const types = ext.value.readingConfig.questionTypes ?? [];
    if (!types.includes(type) && types.length >= 3) return;
    ext.value.readingConfig.questionTypes = types.includes(type)
      ? types.filter((value) => value !== type)
      : [...types, type];
  }

  const topics = ['random', 'environment', 'education', 'technology', 'history', 'science', 'society', 'urbanization'];

  const isPractice = View.computed(() => initialTab.value === 'practice');
  const query = View.computed(() => routeStore.value.query);
  const parts = View.computed(() => practiceParts(ext.value.readingPassages, query.value));
  const report = View.computed(() => practicePath('/reading/result', query.value));

  const activePassageIdx = View.state(0);
  const passage = View.computed(() => parts.value[activePassageIdx.value] ?? parts.value[0]);
  const timer = View.state<{ flushTimer(): void }>();
  const article = View.state<HTMLElement>();
  const showWords = View.state(false);
  const showQuestions = View.state(true);
  const hideMeaning = View.state(false);
  const searchTerm = View.state('');
  const width = View.state(52);
  const selection = View.state('');
  const vocabulary = View.computed(() => {
    if (!showWords.value) return [];
    const words = new Map<string, string>();
    for (const row of (passage.value?.targetVocab ?? '').split(/\n/)) {
      const [term, ...details] = row.trim().split(/\s+-\s+/);
      if (term) words.set(term, details.join(' - '));
    }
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
    selection.value = '';
    void tick().then(() => {
      article.value?.scrollTo(0, 0);
      article.value?.parentElement?.querySelector('.questions-pane')?.scrollTo(0, 0);
    });
  }
  const controller = new AbortController();

  onDestroy(() => controller.abort());

  async function checkPart() {
    if (!passage.value || !confirmSubmission([passage.value], ext.value.readingAnswers, e.value.confirm)) return;
    timer.value?.flushTimer();
    passage.value.submitted = true;
    const target = itemPath(practicePath('/reading/analysis', query.value), passage.value.questions[0]?.id);
    await tick();
    navigate(target);
  }

  async function submitPaper() {
    if (!confirmSubmission(parts.value, ext.value.readingAnswers, e.value.confirm)) return;
    for (const part of parts.value) part.submitted = true;
    await tick();
    navigate(report.value);
  }

  const lastAutoType = View.state('');
  const wfMeta = View.state<WorkflowRunMeta | null>(null);
  const busy = View.state(false);
  const errorMsg = View.state('');

  // Auto-locate the passage containing the requested questionType when arriving from config
  View.watch(() => {
    const reqType = query.value.type ?? '';
    if (!isPractice.value || !reqType || reqType === lastAutoType.value) return;
    const hitIdx = parts.value.findIndex((p) => p.questions.some((q) => q.type === reqType));
    if (hitIdx >= 0) activePassageIdx.value = hitIdx;
    lastAutoType.value = reqType;
  });

  const highlights = View.computed(() => (passage.value ? (ext.value.readingHighlights[passage.value.id] ?? []) : []));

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

  const score = View.computed(() => {
    if (!passage.value) return { right: 0, total: 0 };
    const checkable = passage.value.questions.filter((q) => q.answer);
    const right = checkable.filter((q) => matchesAnswer(q, ext.value.readingAnswers[q.id])).length;
    return { right, total: checkable.length };
  });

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

  function addHighlight() {
    if (!passage.value || typeof window === 'undefined') return;
    const text = selection.value;
    if (!text) return;
    const current = ext.value.readingHighlights[passage.value.id] ?? [];
    if (!current.includes(text)) {
      ext.value.readingHighlights[passage.value.id] = [...current, text.slice(0, 180)];
    }
    selection.value = '';
    window.getSelection()?.removeAllRanges();
  }

  function clearHighlights() {
    if (!passage.value) return;
    ext.value.readingHighlights[passage.value.id] = [];
  }

  function removeHighlight(snippet: string) {
    if (!passage.value) return;
    ext.value.readingHighlights[passage.value.id] = (ext.value.readingHighlights[passage.value.id] ?? []).filter(
      (h) => h !== snippet,
    );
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
    if (busy.value || !validWordRange(ext.value.readingConfig)) return;
    busy.value = true;
    errorMsg.value = '';
    try {
      const config = View.snapshot(ext.value.readingConfig);
      if (config.mode !== 'full' || config.fullScope !== 'single') delete config.questionTypes;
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
      ext.value.readingPassages.unshift(...result.data);
      await tick();
      navigate('/reading?bankId=' + paperId);
    } catch {
      if (!controller.signal.aborted) errorMsg.value = s.value.wfUnavailable;
    } finally {
      busy.value = false;
    }
  }
  return () => {
    const visiblePassage = passage.value;
    return (
      <>
        <View.Listener target="document" event="selectionchange" handler={captureSelection} />
        <section className={View.classes('site-page', 'view-readingmodule')}>
          <div className={View.classes('site-head', 'view-readingmodule')}>
            <div className="view-readingmodule">
              {isPractice.value ? (
                <button
                  onClick={async () => {
                    timer.value?.flushTimer();
                    await tick();
                    navigate(backTarget.value.href);
                  }}
                  className={View.classes('site-btn sm', 'view-readingmodule')}
                  style={View.style('margin-bottom:8px;')}
                >
                  <ArrowLeft size={14} />
                  {backTarget.value.label}
                </button>
              ) : (
                <a href="/practice/ai" className={View.classes('site-btn sm', 'view-readingmodule')}>
                  <ArrowLeft size={14} />
                  {s.value.hub}
                </a>
              )}
              <h1 className="view-readingmodule">{s.value.reading}</h1>
              {!isPractice.value ? <p className="view-readingmodule">{s.value.readingSubtitle}</p> : null}
            </div>
            {isPractice.value ? (
              <span className={View.classes('site-pill blue', 'view-readingmodule')}>
                {parts.value.reduce((sum, item) => sum + item.questions.length, 0)} {s.value.questionCount}
              </span>
            ) : (
              <span className={View.classes('site-pill blue', 'view-readingmodule')}>
                {s.value.workflowTag}
                {' · '}
                {ext.value.readingConfig.difficulty}
              </span>
            )}
          </div>
          {errorMsg.value ? (
            <div role="alert" className={View.classes('site-alert error', 'view-readingmodule')}>
              {errorMsg.value}
            </div>
          ) : null}
          <WorkflowPipelineBar meta={wfMeta.value} />
          {!isPractice.value ? (
            <div
              className={View.classes('site-panel', 'view-readingmodule')}
              style={View.style('display:grid;gap:16px;')}
            >
              <div className={View.classes('site-row', 'view-readingmodule')}>
                <button
                  onClick={() => (ext.value.readingConfig.mode = 'single')}
                  className={View.classes(
                    'site-btn sm',
                    ext.value.readingConfig.mode === 'single' && 'primary',
                    'view-readingmodule',
                  )}
                >
                  {s.value.singleMode}
                </button>
                <button
                  onClick={() => (ext.value.readingConfig.mode = 'full')}
                  className={View.classes(
                    'site-btn sm',
                    ext.value.readingConfig.mode === 'full' && 'primary',
                    'view-readingmodule',
                  )}
                >
                  {s.value.fullMode}
                </button>
                <label
                  className={View.classes('site-row', 'view-readingmodule')}
                  style={View.style('font-size:13px;margin-left:auto;')}
                >
                  <input
                    type="checkbox"
                    className="view-readingmodule"
                    checked={ext.value.readingConfig.absurdMode}
                    onChange={(__event) => {
                      ext.value.readingConfig.absurdMode = __event.currentTarget.checked;
                    }}
                  />
                  {s.value.absurdMode}
                </label>
              </div>
              {ext.value.readingConfig.mode === 'full' ? (
                <div className={View.classes('site-grid-2', 'view-readingmodule')}>
                  <label className={View.classes('site-field', 'view-readingmodule')}>
                    <span className="view-readingmodule">{e.value.scope}</span>
                    <select
                      className="view-readingmodule"
                      value={ext.value.readingConfig.fullScope ?? ''}
                      onChange={(__event) => {
                        ext.value.readingConfig.fullScope = View.inputValue(
                          __event.currentTarget,
                          ext.value.readingConfig.fullScope,
                        );
                      }}
                    >
                      <option value="all" className="view-readingmodule">
                        {e.value.paper}
                      </option>
                      <option value="single" className="view-readingmodule">
                        {e.value.passage}
                      </option>
                    </select>
                  </label>
                  {customMix.value ? (
                    <label className={View.classes('site-field', 'view-readingmodule')}>
                      <span className="view-readingmodule">{e.value.passage}</span>
                      <select
                        className="view-readingmodule"
                        value={ext.value.readingConfig.passageNum ?? ''}
                        onChange={(__event) => {
                          ext.value.readingConfig.passageNum = View.inputValue(
                            __event.currentTarget,
                            ext.value.readingConfig.passageNum,
                          );
                        }}
                      >
                        {View.items([1, 2, 3]).map((n, __index) => (
                          <View.Fragment key={View.keyFor(__index)}>
                            {
                              <option value={n} className="view-readingmodule">
                                {'Passage '}
                                {n}
                              </option>
                            }
                          </View.Fragment>
                        ))}
                      </select>
                    </label>
                  ) : null}
                </div>
              ) : null}
              <div className={View.classes('site-grid-3', 'view-readingmodule')}>
                <label className={View.classes('site-field', 'view-readingmodule')}>
                  <span className="view-readingmodule">{s.value.difficulty}</span>
                  <select
                    className="view-readingmodule"
                    value={ext.value.readingConfig.difficulty ?? ''}
                    onChange={(__event) => {
                      ext.value.readingConfig.difficulty = View.inputValue(
                        __event.currentTarget,
                        ext.value.readingConfig.difficulty,
                      );
                    }}
                  >
                    {View.items(difficulties).map((d, __index) => (
                      <View.Fragment key={View.keyFor(__index)}>
                        {
                          <option value={d} className="view-readingmodule">
                            {d}
                          </option>
                        }
                      </View.Fragment>
                    ))}
                  </select>
                </label>
                <label className={View.classes('site-field', 'view-readingmodule')}>
                  <span className="view-readingmodule">{s.value.topic}</span>
                  <select
                    className="view-readingmodule"
                    value={ext.value.readingConfig.topic ?? ''}
                    onChange={(__event) => {
                      ext.value.readingConfig.topic = View.inputValue(
                        __event.currentTarget,
                        ext.value.readingConfig.topic,
                      );
                    }}
                  >
                    {View.items(topics).map((tp, __index) => (
                      <View.Fragment key={View.keyFor(__index)}>
                        {
                          <option value={tp} className="view-readingmodule">
                            {tp}
                          </option>
                        }
                      </View.Fragment>
                    ))}
                  </select>
                </label>
                {ext.value.readingConfig.mode === 'single' &&
                ['true_false', 'yes_no'].includes(ext.value.readingConfig.questionType) ? (
                  <label className={View.classes('site-field', 'view-readingmodule')}>
                    <span className="view-readingmodule">{s.value.judgementMode}</span>
                    <select
                      className="view-readingmodule"
                      value={ext.value.readingConfig.judgementMode ?? ''}
                      onChange={(__event) => {
                        ext.value.readingConfig.judgementMode = View.inputValue(
                          __event.currentTarget,
                          ext.value.readingConfig.judgementMode,
                        );
                      }}
                    >
                      <option value="normal" className="view-readingmodule">
                        {e.value.normal}
                      </option>
                      <option value="easy" className="view-readingmodule">
                        {e.value.easy}
                      </option>
                    </select>
                  </label>
                ) : null}
              </div>
              {ext.value.readingConfig.mode === 'single' || customMix.value ? (
                <>
                  <div className="view-readingmodule">
                    <div
                      className={View.classes('site-note', 'view-readingmodule')}
                      style={View.style('margin-bottom:8px;')}
                    >
                      {customMix.value ? e.value.mix : s.value.questionType}{' '}
                      {customMix.value ? (
                        <>
                          {' · '}
                          {ext.value.readingConfig.questionTypes?.length ?? 0}
                          {' / 3 '}
                          <button
                            onClick={() => (ext.value.readingConfig.questionTypes = [])}
                            className={View.classes('site-btn sm', 'view-readingmodule')}
                          >
                            {e.value.resetMix}
                          </button>
                        </>
                      ) : null}
                    </div>
                    <div className={View.classes('site-grid-2', 'view-readingmodule')}>
                      {View.items(groups).map((g, __index) => (
                        <View.Fragment key={View.keyFor(__index)}>
                          {
                            <div
                              className="view-readingmodule"
                              style={View.style('border:1px solid #eef0f3;border-radius:10px;padding:10px;')}
                            >
                              <strong
                                className="view-readingmodule"
                                style={View.style('font-size:12.5px;color:#475467;')}
                              >
                                {e.value[g]}
                              </strong>
                              <div
                                className={View.classes('site-row', 'view-readingmodule')}
                                style={View.style('margin-top:6px;gap:6px;')}
                              >
                                {View.items(readingGroups[g]).map((qt, __index) => (
                                  <View.Fragment key={View.keyFor(__index)}>
                                    {
                                      <button
                                        disabled={
                                          customMix.value &&
                                          (ext.value.readingConfig.questionTypes?.length ?? 0) >= 3 &&
                                          !ext.value.readingConfig.questionTypes?.includes(qt)
                                        }
                                        onClick={() => selectType(qt)}
                                        className={View.classes(
                                          'site-btn sm',
                                          (customMix.value
                                            ? ext.value.readingConfig.questionTypes?.includes(qt)
                                            : ext.value.readingConfig.questionType === qt) && 'primary',
                                          'view-readingmodule',
                                        )}
                                      >
                                        {qt.replaceAll('_', ' ')}
                                      </button>
                                    }
                                  </View.Fragment>
                                ))}
                              </div>
                            </div>
                          }
                        </View.Fragment>
                      ))}
                    </div>
                  </div>
                  {customMix.value ? (
                    <p className={View.classes('site-note', 'view-readingmodule')}>{e.value.fullOnly}</p>
                  ) : null}
                </>
              ) : null}
              <ExamVocabularyConfig plans={ext.value.plans} config={ext.value.readingConfig} />
              <label className={View.classes('site-field', 'view-readingmodule')}>
                <span className="view-readingmodule">{s.value.customPrompt}</span>
                <textarea
                  rows={2}
                  className="view-readingmodule"
                  value={ext.value.readingConfig.customPrompt ?? ''}
                  onInput={(__event) => {
                    ext.value.readingConfig.customPrompt = View.inputValue(
                      __event.currentTarget,
                      ext.value.readingConfig.customPrompt,
                    );
                  }}
                />
              </label>
              <div className={View.classes('site-row', 'view-readingmodule')}>
                <button onClick={startSample} className={View.classes('site-btn primary', 'view-readingmodule')}>
                  {s.value.startReadingPractice}
                </button>
                <button
                  disabled={busy.value || !validWordRange(ext.value.readingConfig)}
                  onClick={generateViaWorkflow}
                  className={View.classes('site-btn', 'view-readingmodule')}
                >
                  <WandSparkles size={15} />
                  {s.value.generateWorkflow}
                </button>
                <span className={View.classes('site-note', 'view-readingmodule')}>{e.value.sample}</span>
              </div>
            </div>
          ) : (
            <>
              {visiblePassage ? (
                <>
                  <div
                    className={View.classes('site-row', 'view-readingmodule')}
                    style={View.style('margin-bottom:12px;')}
                  >
                    {View.items(parts.value).map((p, idx) => (
                      <View.Fragment key={View.keyFor(p.id)}>
                        {
                          <button
                            onClick={() => switchPassage(idx)}
                            className={View.classes(
                              'site-btn sm',
                              activePassageIdx.value === idx && 'primary',
                              'view-readingmodule',
                            )}
                          >
                            {p.label}
                          </button>
                        }
                      </View.Fragment>
                    ))}
                    <div className={View.classes('site-row tools', 'view-readingmodule')}>
                      <button
                        aria-pressed={showWords.value}
                        onClick={() => {
                          showWords.value = !showWords.value;
                        }}
                        className={View.classes('site-btn sm', 'view-readingmodule')}
                      >
                        {e.value.words}
                      </button>
                      <button
                        aria-pressed={showQuestions.value}
                        onClick={() => {
                          showQuestions.value = !showQuestions.value;
                        }}
                        className={View.classes('site-btn sm', 'view-readingmodule')}
                      >
                        {e.value.questions}
                      </button>
                      {showQuestions.value ? (
                        <input
                          type="range"
                          min="35"
                          max="68"
                          aria-label={e.value.width}
                          className={View.classes('width-slider', 'view-readingmodule')}
                          value={width.value ?? ''}
                          onInput={(__event) => {
                            width.value = View.inputValue(__event.currentTarget, width.value);
                          }}
                        />
                      ) : null}
                    </div>
                  </div>
                  <div
                    className={View.classes(
                      'split-view',
                      showWords.value && 'with-words',
                      !showQuestions.value && 'without-questions',
                      'view-readingmodule',
                    )}
                    style={{ '--text-width': width.value + 'fr', '--question-width': 100 - width.value + 'fr' }}
                  >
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
                            onClick={addHighlight}
                            className={View.classes('site-btn sm', 'view-readingmodule')}
                          >
                            <Highlighter size={13} />
                            {s.value.highlightSelected}
                          </button>
                          {highlights.value.length ? (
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
                              <ExamMarkedText text={para.text} highlights={highlights.value} />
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
                                    {h}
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
                              const isCorrect = matchesAnswer(q, ext.value.readingAnswers[q.id]);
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
                                      {q.type.replaceAll('_', ' ')}
                                    </span>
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
                                      {q.instructions}
                                    </p>
                                  ) : null}
                                  {!q.options && hasInlineBlank(q.prompt) ? (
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
                                            value={ext.value.readingAnswers[q.id] ?? ''}
                                            onInput={(__event) => {
                                              ext.value.readingAnswers[q.id] = View.inputValue(
                                                __event.currentTarget,
                                                ext.value.readingAnswers[q.id],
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
                                              currentMatrixLetter(q.options!, ext.value.readingAnswers[q.id] ?? '')
                                            }
                                            onAnswer={(id, letter) => {
                                              ext.value.readingAnswers[id] = resolveMatrixChoice(q.options!, letter);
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
                                          value={ext.value.readingAnswers[q.id] ?? ''}
                                          onChange={(__event) => {
                                            ext.value.readingAnswers[q.id] = View.inputValue(
                                              __event.currentTarget,
                                              ext.value.readingAnswers[q.id],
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
                                                        checked={ext.value.readingAnswers[q.id] === opt}
                                                        onChange={(__event) => {
                                                          ext.value.readingAnswers[q.id] = opt;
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
                                                  value={ext.value.readingAnswers[q.id] ?? ''}
                                                  onInput={(__event) => {
                                                    ext.value.readingAnswers[q.id] = View.inputValue(
                                                      __event.currentTarget,
                                                      ext.value.readingAnswers[q.id],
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
                        <div className={View.classes('site-row', 'view-readingmodule')}>
                          {!visiblePassage.submitted ? (
                            <button
                              onClick={checkPart}
                              className={View.classes('site-btn primary', 'view-readingmodule')}
                            >
                              <Check size={15} />
                              {s.value.checkAnswers}
                            </button>
                          ) : (
                            <>
                              <span className={View.classes('site-pill', 'view-readingmodule')}>
                                {score.value.total
                                  ? `${s.value.scoreLabel} · ${score.value.right} / ${score.value.total}`
                                  : s.value.pendingGrade}
                              </span>
                              <a
                                href={report.value}
                                className={View.classes('site-btn primary sm', 'view-readingmodule')}
                              >
                                {s.value.viewAttempt}
                              </a>
                              <button
                                onClick={() => {
                                  resetPractice(visiblePassage, ext.value);
                                }}
                                className={View.classes('site-btn', 'view-readingmodule')}
                              >
                                <RotateCcw size={14} />
                                {s.value.resetAttempt}
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    ) : null}
                  </div>
                  <PracticeBottomBar
                    parts={bottomParts.value}
                    answeredMap={ext.value.readingAnswers}
                    onSelectPart={switchPassage}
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
