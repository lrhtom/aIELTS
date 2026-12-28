import * as View from '../../../react/view';
import './ResultReviewPage.css';
import { ArrowLeft, BookMarked, CheckCircle2, RotateCcw, XCircle } from 'lucide-react';
import { localeStore } from '../../../i18n';
import { siteText as s } from '../../../i18n/site';
import { navigate, routeStore } from '../../../router';
import { tick } from '../../../react/view';
import { copyPaper, practiceParts, practicePath } from '../../../site/bank';
import { examText as e } from '../../../i18n/exam';
import { matchesAnswer, elapsedTime, estimatedBand, itemPath, locateSource } from '../../../site/examReview';
import ExamMarkedText from '../../../components/site/ExamMarkedText';
import ExamSpeech from '../../../components/site/ExamSpeech';
import PracticeBottomBar from '../../../components/site/PracticeBottomBar';
import type { ExtendedSiteState } from '../../../site/types';
import type { Study } from '../../teacher/study';
type ViewProps = {
  skill: 'reading' | 'listening';
  study: Study;
  ext: ExtendedSiteState;
};
const ResultReviewPage = View.component<ViewProps>(function ResultReviewPage(__input) {
  const skill = View.prop(__input, 'skill');
  const study = View.prop(__input, 'study');
  const ext = View.prop(__input, 'ext');

  const isZh = View.computed(() => localeStore.value.startsWith('zh'));
  const savedMsg = View.state('');

  const query = View.computed(() => routeStore.value.query);
  const practice = View.computed(() => practicePath('/' + skill.value, query.value));
  const analysis = View.computed(() => routeStore.value.path.endsWith('/analysis'));
  const report = View.computed(() => practicePath('/' + skill.value + '/result', query.value));
  const review = View.computed(() => practicePath('/' + skill.value + '/analysis', query.value));
  const back = View.computed(() =>
    analysis.value
      ? report.value
      : query.value.mockId
        ? '/mock/' + encodeURIComponent(query.value.mockId)
        : query.value.bankId
          ? '/practice/ai/bank?skill=' + skill.value
          : practice.value,
  );
  const paper = View.computed(() =>
    skill.value === 'reading'
      ? practiceParts(ext.value.readingPassages, query.value)
      : practiceParts(ext.value.listeningSections, query.value),
  );
  const parts = View.computed(() => paper.value.filter((part) => part.submitted));
  const elapsed = View.computed(() => parts.value.reduce((sum, part) => sum + (part.elapsedSeconds ?? 0), 0));
  const items = View.computed(() =>
    parts.value.flatMap((part) =>
      part.questions.map((q) => {
        const userAnswer = (answeredMap.value[q.id] ?? '').trim();
        const expected = (q.answer ?? '').trim();
        return {
          ...q,
          group: 'label' in part ? part.label : 'Section ' + part.number,
          userAnswer,
          expected,
          evidence: 'evidence' in q ? q.evidence : '',
          correct: matchesAnswer(q, userAnswer),
        };
      }),
    ),
  );
  const graded = View.computed(() => items.value.filter((i) => i.expected));
  const rightCount = View.computed(() => graded.value.filter((i) => i.correct).length);
  const wrongCount = View.computed(() => graded.value.filter((i) => i.userAnswer && !i.correct).length);
  const blankCount = View.computed(() => graded.value.length - rightCount.value - wrongCount.value);
  const band = View.computed(() =>
    graded.value.length === items.value.length && parts.value.length === paper.value.length
      ? estimatedBand(skill.value, rightCount.value, graded.value.length)
      : null,
  );
  const typeStats = View.computed(() =>
    [...new Set(items.value.map((item) => item.type))].map((type) => {
      const group = graded.value.filter((item) => item.type === type);
      return { type, right: group.filter((item) => item.correct).length, total: group.length };
    }),
  );
  const accuracy = View.computed(() =>
    graded.value.length ? Math.round((rightCount.value / graded.value.length) * 100) + '%' : '—',
  );
  const bottomParts = View.computed(() =>
    parts.value.map((part) => ({
      label: 'label' in part ? part.label : 'Section ' + part.number,
      ids: part.questions.map((q) => q.id),
      numbers: part.questions.map((q, i) => q.number ?? i + 1),
      timing: part,
    })),
  );
  const answeredMap = View.computed(() =>
    skill.value === 'reading' ? ext.value.readingAnswers : ext.value.listeningAnswers,
  );
  const resultMap = View.computed(() => {
    const map: Record<string, boolean> = {};
    for (const item of graded.value) map[item.id] = item.correct;
    return map;
  });

  const activeReviewPart = View.state(0);
  const material = View.computed(() => parts.value[activeReviewPart.value]);
  const focused = View.state('');
  const source = View.state<HTMLElement>();
  const paragraphs = View.computed(() =>
    !material.value
      ? []
      : 'paragraphs' in material.value
        ? material.value.paragraphs
        : [{ key: '', text: material.value.transcript }],
  );
  const match = View.computed(() => {
    const item = items.value.find((value) => value.id === focused.value);
    return item && locateSource(item, paragraphs.value);
  });

  async function locate(id: string) {
    focused.value = id;
    showSource.value = true;
    await tick();
    source.value?.querySelector('mark')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function jumpToItem(id: string) {
    focused.value = id;
    if (showSource.value && window.innerWidth > 900) void locate(id);
    document.getElementById(`rv-card-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  const showSource = View.state(true);
  const width = View.state(50);
  const activeBottomParts = View.computed(() =>
    bottomParts.value.map((p, idx) => ({ ...p, active: idx === activeReviewPart.value })),
  );

  View.watch(() => {
    const target = query.value.question;
    if (!analysis.value || !target) return;
    const index = bottomParts.value.findIndex((part) => part.ids.includes(target));
    if (index < 0) return;
    activeReviewPart.value = index;
    void tick().then(() => jumpToItem(target));
  });

  function saveMistakeToNotebook(prompt: string, expected: string) {
    const term = expected || prompt.slice(0, 32);
    if (!study.value.words.some((w) => w.term.toLowerCase() === term.toLowerCase())) {
      study.value.words.unshift({ term, meaning: prompt.slice(0, 80) });
    }
    const nb = ext.value.notebooks[0];
    if (nb && !nb.entries.some((e) => e.word.toLowerCase() === term.toLowerCase())) {
      nb.entries.unshift({
        id: crypto.randomUUID(),
        word: term,
        phonetic: '',
        customMeaning: prompt.slice(0, 100),
        notes: `${skill.value} review mistake`,
        tags: [skill.value, 'mistake'],
        masteryLevel: 0,
        addedAt: Date.now(),
        lastReviewed: null,
      });
    }
    savedMsg.value = isZh.value ? `已将「${term}」加入生词本` : `Saved "${term}" to notebook`;
  }

  async function retryPractice() {
    let paperId: string | undefined;
    if (skill.value === 'reading') {
      const copies = copyPaper(View.snapshot(practiceParts(ext.value.readingPassages, query.value)));
      paperId = copies[0]?.paperId;
      ext.value.readingPassages.unshift(...copies);
    } else {
      const copies = copyPaper(View.snapshot(practiceParts(ext.value.listeningSections, query.value)));
      paperId = copies[0]?.paperId;
      ext.value.listeningSections.unshift(...copies);
    }
    if (!paperId) return;
    await tick();
    navigate('/' + skill.value + '?bankId=' + paperId);
  }
  return () => (
    <section className={View.classes('site-page', 'view-resultreviewpage')}>
      <div className={View.classes('site-head', 'view-resultreviewpage')}>
        <div className="view-resultreviewpage">
          <button
            onClick={() => navigate(back.value)}
            className={View.classes('site-btn sm', 'view-resultreviewpage')}
            style={View.style('margin-bottom:8px;')}
          >
            <ArrowLeft size={14} />
            {s.value.back}
          </button>
          {parts.value[0]?.customName ? (
            <span className={View.classes('site-note', 'view-resultreviewpage')}>{parts.value[0].customName}</span>
          ) : null}
          <h1 className="view-resultreviewpage">
            {analysis.value
              ? s.value[skill.value] + ' · ' + s.value.analysis
              : skill.value === 'reading'
                ? s.value.readingResult
                : s.value.listeningResult}
          </h1>
        </div>
        <div className={View.classes('site-row', 'view-resultreviewpage')}>
          {parts.value.length < paper.value.length ? (
            <a href={practice.value} className={View.classes('site-btn sm', 'view-resultreviewpage')}>
              {e.value.returnPractice}
            </a>
          ) : null}
          {analysis.value ? (
            <>
              {showSource.value ? (
                <input
                  type="range"
                  min="32"
                  max="65"
                  aria-label={e.value.width}
                  className={View.classes('resize', 'view-resultreviewpage')}
                  value={width.value ?? ''}
                  onInput={(__event) => {
                    width.value = View.inputValue(__event.currentTarget, width.value);
                  }}
                />
              ) : null}
              <button
                aria-pressed={showSource.value}
                onClick={() => (showSource.value = !showSource.value)}
                className={View.classes('site-btn sm', 'view-resultreviewpage')}
              >
                {s.value.referenceText}
              </button>
              <a href={report.value} className={View.classes('site-btn primary sm', 'view-resultreviewpage')}>
                {s.value.returnResult}
              </a>
            </>
          ) : (
            <>
              {items.value.length ? (
                <>
                  {!query.value.mockId ? (
                    <button onClick={retryPractice} className={View.classes('site-btn sm', 'view-resultreviewpage')}>
                      <RotateCcw size={14} />
                      {s.value.resetAttempt}
                    </button>
                  ) : null}
                  <a href={review.value} className={View.classes('site-btn primary sm', 'view-resultreviewpage')}>
                    {s.value.reviewAnswers}
                  </a>
                </>
              ) : null}
            </>
          )}
        </div>
      </div>
      {savedMsg.value ? (
        <div role="status" className={View.classes('site-alert info', 'view-resultreviewpage')}>
          {savedMsg.value}
        </div>
      ) : null}
      {!items.value.length ? (
        <div className={View.classes('site-empty', 'view-resultreviewpage')}>{s.value.noSubmission}</div>
      ) : (
        <>
          <div className={View.classes('site-stat-bar', 'view-resultreviewpage')}>
            {band.value !== null ? (
              <div className={View.classes('site-stat', 'view-resultreviewpage')}>
                <span className="view-resultreviewpage">{e.value.band}</span>
                <strong className="view-resultreviewpage">{band.value.toFixed(1)}</strong>
              </div>
            ) : null}
            {items.value.length > graded.value.length ? (
              <div className={View.classes('site-stat', 'view-resultreviewpage')}>
                <span className="view-resultreviewpage">{e.value.pending}</span>
                <strong className="view-resultreviewpage">{items.value.length - graded.value.length}</strong>
              </div>
            ) : null}
            <div className={View.classes('site-stat', 'view-resultreviewpage')}>
              <span className="view-resultreviewpage">{isZh.value ? '正确率' : 'Accuracy'}</span>
              <strong className="view-resultreviewpage">{accuracy.value}</strong>
            </div>
            <div className={View.classes('site-stat', 'view-resultreviewpage')}>
              <span className="view-resultreviewpage">{isZh.value ? '答对' : 'Correct'}</span>
              <strong className="view-resultreviewpage" style={View.style('color:#067647;')}>
                {rightCount.value}
                {' / '}
                {graded.value.length}
              </strong>
            </div>
            <div className={View.classes('site-stat', 'view-resultreviewpage')}>
              <span className="view-resultreviewpage">{isZh.value ? '答错' : 'Wrong'}</span>
              <strong className="view-resultreviewpage" style={View.style('color:#b42318;')}>
                {wrongCount.value}
              </strong>
            </div>
            <div className={View.classes('site-stat', 'view-resultreviewpage')}>
              <span className="view-resultreviewpage">{isZh.value ? '未作答' : 'Blank'}</span>
              <strong className="view-resultreviewpage">{blankCount.value}</strong>
            </div>
          </div>
          {!analysis.value ? (
            <>
              <div className={View.classes('site-row summary', 'view-resultreviewpage')}>
                <span className={View.classes('site-pill', 'view-resultreviewpage')}>
                  {e.value.elapsed}
                  {' · '}
                  {elapsedTime(elapsed.value)}
                </span>
                <strong className="view-resultreviewpage">{e.value.mixed}</strong>
                {View.items(typeStats.value).map((stat, __index) => (
                  <View.Fragment key={View.keyFor(__index)}>
                    {
                      <span className={View.classes('site-pill', 'view-resultreviewpage')}>
                        {stat.type.replaceAll('_', ' ')}
                        {' · '}
                        {stat.total ? stat.right + '/' + stat.total : e.value.pending}
                      </span>
                    }
                  </View.Fragment>
                ))}
              </div>
              {View.items(bottomParts.value).map((group, i) => (
                <View.Fragment key={View.keyFor(i)}>
                  {
                    <section
                      className={View.classes('site-panel', 'view-resultreviewpage')}
                      style={View.style('margin-bottom:14px;')}
                    >
                      <strong className="view-resultreviewpage">
                        {group.label}
                        {' · '}
                        {parts.value[i]?.title}
                      </strong>
                      <div
                        className={View.classes('site-row', 'view-resultreviewpage')}
                        style={View.style('margin-top:12px;')}
                      >
                        {View.items(group.ids).map((id, j) => (
                          <View.Fragment key={View.keyFor(j)}>
                            {
                              <a
                                href={itemPath(review.value, id)}
                                className={View.classes(
                                  'site-btn sm',
                                  resultMap.value[id] && 'correct',
                                  resultMap.value[id] === false && 'incorrect',
                                  'view-resultreviewpage',
                                )}
                              >
                                {' Q'}
                                {parts.value[i]?.questions[j]?.number ?? j + 1}{' '}
                                {resultMap.value[id] === undefined ? '—' : resultMap.value[id] ? '✓' : '×'}
                              </a>
                            }
                          </View.Fragment>
                        ))}
                      </div>
                    </section>
                  }
                </View.Fragment>
              ))}
            </>
          ) : (
            <>
              <div
                className={View.classes('analysis-layout', !showSource.value && 'wide', 'view-resultreviewpage')}
                style={{ '--text-width': width.value + 'fr', '--question-width': 100 - width.value + 'fr' }}
              >
                <div className="view-resultreviewpage" style={View.style('display:grid;gap:12px;')}>
                  {View.items(
                    items.value.filter((item) =>
                      activeBottomParts.value[activeReviewPart.value]?.ids.includes(item.id),
                    ),
                  ).map((item, idx) => (
                    <View.Fragment key={View.keyFor(item.id)}>
                      {
                        <article
                          id={`rv-card-${item.id}`}
                          className={View.classes(
                            'site-panel',
                            focused.value === item.id && 'focused',
                            'view-resultreviewpage',
                          )}
                          style={View.style('display:grid;gap:8px;')}
                        >
                          <div
                            className={View.classes('site-row', 'view-resultreviewpage')}
                            style={View.style('justify-content:space-between;')}
                          >
                            <span className={View.classes('site-row', 'view-resultreviewpage')}>
                              {!item.expected ? (
                                <span className={View.classes('site-pill', 'view-resultreviewpage')}>
                                  {s.value.pendingGrade}
                                </span>
                              ) : (
                                <>
                                  {item.correct ? (
                                    <CheckCircle2 size={16} color="#067647" />
                                  ) : (
                                    <XCircle size={16} color="#b42318" />
                                  )}
                                </>
                              )}
                              <strong className="view-resultreviewpage">
                                {'Q'}
                                {item.number ?? idx + 1}
                                {' · '}
                                {item.group}
                              </strong>
                              <span className={View.classes('site-pill', 'view-resultreviewpage')}>
                                {item.type.replaceAll('_', ' ')}
                              </span>
                            </span>
                            {!item.correct && item.expected ? (
                              <button
                                onClick={() => saveMistakeToNotebook(item.prompt, item.expected)}
                                className={View.classes('site-btn sm', 'view-resultreviewpage')}
                              >
                                <BookMarked size={13} />
                                {isZh.value ? '错题存生词本' : 'Save mistake'}
                              </button>
                            ) : null}
                          </div>
                          {item.instructions ? (
                            <p className={View.classes('site-note', 'view-resultreviewpage')}>{item.instructions}</p>
                          ) : null}
                          <p className="view-resultreviewpage" style={View.style('font-size:14px;')}>
                            {item.prompt}
                          </p>
                          {item.options?.length ? (
                            <div className={View.classes('choices', 'view-resultreviewpage')}>
                              {View.items(item.options).map((option, __index) => (
                                <View.Fragment key={View.keyFor(__index)}>
                                  {
                                    <span
                                      className={View.classes(
                                        matchesAnswer(item, option) && 'correct',
                                        option === item.userAnswer && !item.correct && 'incorrect',
                                        'view-resultreviewpage',
                                      )}
                                    >
                                      {option}
                                    </span>
                                  }
                                </View.Fragment>
                              ))}
                            </div>
                          ) : null}
                          <div className={View.classes('site-row', 'view-resultreviewpage')}>
                            <span
                              className={View.classes(
                                'site-pill',
                                item.correct && 'green',
                                Boolean(item.expected) && !item.correct && 'red',
                                'view-resultreviewpage',
                              )}
                            >
                              {isZh.value ? '你的作答' : 'Your answer'}
                              {': '}
                              {item.userAnswer || (isZh.value ? '未答' : '—')}
                            </span>
                            <span className={View.classes('site-pill blue', 'view-resultreviewpage')}>
                              {isZh.value ? '参考答案' : 'Answer'}
                              {': '}
                              {item.expected || '—'}
                            </span>
                          </div>
                          {item.explanation ? (
                            <p className={View.classes('site-note', 'view-resultreviewpage')}>{item.explanation}</p>
                          ) : null}
                          {item.evidence ? (
                            <p
                              className={View.classes('site-note', 'view-resultreviewpage')}
                              style={View.style('background:#f5f8ff;padding:6px 10px;border-radius:6px;')}
                            >
                              {e.value.evidence}
                              {' · “'}
                              {item.evidence}
                              {'”'}
                            </p>
                          ) : null}
                          {locateSource(item, paragraphs.value) ? (
                            <button
                              onClick={() => locate(item.id)}
                              className={View.classes('site-btn sm locate', 'view-resultreviewpage')}
                            >
                              {e.value.locate}
                            </button>
                          ) : null}
                        </article>
                      }
                    </View.Fragment>
                  ))}
                </div>
                {showSource.value && material.value ? (
                  <View.Fragment key={View.keyFor(activeReviewPart.value)}>
                    {
                      <aside
                        className={View.classes('source-panel site-panel', 'view-resultreviewpage')}
                        ref={View.refFor(__input, 'source', (__node) => {
                          source.value = __node;
                        })}
                      >
                        <h2 className="view-resultreviewpage">{material.value.title}</h2>
                        {'transcript' in material.value ? <ExamSpeech transcript={material.value.transcript} /> : null}
                        {View.items(paragraphs.value).map((paragraph, __index) => (
                          <View.Fragment key={View.keyFor(__index)}>
                            {
                              <p className="view-resultreviewpage">
                                {paragraph.key ? (
                                  <>
                                    <strong className="view-resultreviewpage">
                                      {paragraph.key}
                                      {'.'}
                                    </strong>{' '}
                                  </>
                                ) : null}
                                <ExamMarkedText
                                  text={paragraph.text}
                                  highlights={match.value?.key === paragraph.key ? [match.value.text] : []}
                                />
                              </p>
                            }
                          </View.Fragment>
                        ))}
                        {material.value.targetVocab ? (
                          <>
                            <h3 className="view-resultreviewpage">{e.value.target}</h3>
                            <div className={View.classes('site-row', 'view-resultreviewpage')}>
                              {View.items(material.value.targetVocab.split('\n')).map((word, __index) => (
                                <View.Fragment key={View.keyFor(__index)}>
                                  {
                                    <>
                                      {word.trim() ? (
                                        <span className={View.classes('site-pill', 'view-resultreviewpage')}>
                                          {word.trim()}
                                        </span>
                                      ) : null}
                                    </>
                                  }
                                </View.Fragment>
                              ))}
                            </div>
                          </>
                        ) : null}
                      </aside>
                    }
                  </View.Fragment>
                ) : null}
              </div>
              <PracticeBottomBar
                parts={activeBottomParts.value}
                answeredMap={answeredMap.value}
                resultMap={resultMap.value}
                onSelectPart={async (idx) => {
                  activeReviewPart.value = idx;
                  await tick();
                  const firstId = bottomParts.value[idx]?.ids[0];
                  if (firstId) jumpToItem(firstId);
                }}
                onJump={jumpToItem}
                onExit={() => navigate(back.value)}
                exitLabel={s.value.back}
              />
            </>
          )}
        </>
      )}
    </section>
  );
});
export default ResultReviewPage;
