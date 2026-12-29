import {authStore} from '../../../auth';
import {includesWord,wordKey} from '../../../site/vocabulary';
import {localeStore as reviewLocale} from '../../../i18n';
import * as View from '../../../react/view';
import './ResultReviewPage.css';
import { ArrowLeft, BookMarked, CheckCircle2, RotateCcw, XCircle } from 'lucide-react';
import { siteText as s } from '../../../i18n/site';
import { navigate, routeStore } from '../../../router';
import { tick } from '../../../react/view';
import { copyPaper, practiceParts, practicePath } from '../../../site/bank';
import { paperLabel } from '../../../i18n/paperLabels';
import { examText as e } from '../../../i18n/exam';
import { matchesAnswer, elapsedTime, estimatedBand, itemPath, locateSource } from '../../../site/examReview';
import ExamMarkedText, { plainPassage, targetWords } from '../../../components/site/ExamMarkedText';
import ListeningPlayer from '../../../components/site/ListeningPlayer';
import { ExamDivider } from '../../../components/site/ExamTools';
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
          correct: matchesAnswer(q, userAnswer, skill.value),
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
  const original = View.computed(() =>
    !material.value
      ? []
      : 'paragraphs' in material.value
        ? material.value.paragraphs
        : [{ key: '', text: material.value.transcript }],
  );
  const showTargets = View.state(true);
  const targets = View.computed(() => targetWords(material.value?.targetVocab, original.value));
  const paragraphs = View.computed(() =>
    original.value.map((paragraph) => ({ key: paragraph.key, text: plainPassage(paragraph.text) })),
  );
  const match = View.computed(() => {
    const item = items.value.find((value) => value.id === focused.value);
    return item && locateSource(item, paragraphs.value);
  });

  async function locate(id: string) {
    focused.value = id;
    showSource.value = true;
    await tick();
    requestAnimationFrame(() => {
      if (focused.value === id) source.value?.querySelector('mark')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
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
    if (!target) return;
    const index = bottomParts.value.findIndex((part) => part.ids.includes(target));
    if (index < 0) return;
    activeReviewPart.value = index;
    const frame = requestAnimationFrame(() => jumpToItem(target));
    return () => cancelAnimationFrame(frame);
  });

  function saveMistakeToNotebook(prompt: string, expected: string) {
    const term = expected.trim() || prompt.slice(0, 32).trim();
 if(!term)return
    // Answer explanations are private, even when the first notebook is public.
    let nb = ext.value.notebooks.find((book) => !book.isPublic);
    if (!nb) {
      if (authStore.value.user?.role!=="admin" && ext.value.notebooks.length >= 10) {
        savedMsg.value = s.value.notebookLimitHit;
        return;
      }
      ext.value.notebooks.unshift({
        id: crypto.randomUUID(),
        title: s.value.words,
        description: '',
        color: 'blue',
        isPublic: false,
        createdAt: Date.now(),
        entries: [],
      });
      nb = ext.value.notebooks[0]!;
    }
    if (includesWord(nb.entries,term)){
 savedMsg.value=(reviewLocale.value.startsWith('zh')?'生词本中已有此词':'Already in notebook')+' · '+term
 return
 }
 if (!study.value.words.some((w) => wordKey(w.term) === wordKey(term))) {
      study.value.words.unshift({ term, meaning: prompt.slice(0, 80) });
    }
    {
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
    savedMsg.value = s.value.addedToNotebook + ' · ' + term;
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

  const activeItems = View.computed(() =>
    items.value.filter((item) => activeBottomParts.value[activeReviewPart.value]?.ids.includes(item.id)),
  );
  const activeQuestion = View.computed(() =>
    activeItems.value.find((item) => item.id === focused.value)?.id ?? activeItems.value[0]?.id,
  );

  function switchPart(index: number) {
    activeReviewPart.value = index;
    focused.value = '';
    requestAnimationFrame(() => {
      const firstId = bottomParts.value[index]?.ids[0];
      if (firstId) jumpToItem(firstId);
    });
  }

  return () => (
    <section className="site-page view-resultreviewpage">
      <header className="site-head view-resultreviewpage">
        <div>
          <button onClick={() => navigate(back.value)} className="site-btn sm">
            <ArrowLeft size={14} /> {s.value.back}
          </button>
          <h1>
            {analysis.value ? s.value[skill.value] + ' · ' + s.value.analysis
              : skill.value === 'reading' ? s.value.readingResult : s.value.listeningResult}
          </h1>
          {parts.value[0]?.customName && <p>{parts.value[0].customName}</p>}
        </div>
        {items.value.length > 0 && (
          <div className="site-row">
            <div className="exam-score">
              <strong>{rightCount.value} / {graded.value.length}</strong>
              <span>{e.value.accuracy} {accuracy.value}</span>
            </div>
            {band.value !== null && (
              <div className="exam-score">
                <strong>{band.value.toFixed(1)} / 9</strong>
                <span>{e.value.band}</span>
              </div>
            )}
            {showSource.value && (
              <input type="range" min="32" max="65" aria-label={e.value.width}
                className="resize view-resultreviewpage" value={width.value}
                onChange={(event) => { width.value = event.currentTarget.valueAsNumber; }} />
            )}
            <button className="site-btn sm" aria-pressed={showSource.value}
              onClick={() => { showSource.value = !showSource.value; }}>
              {showSource.value ? e.value.hideSource : e.value.showSource}
            </button>
            {parts.value.length < paper.value.length && (
              <a href={practice.value} className="site-btn sm">{e.value.returnPractice}</a>
            )}
            {!query.value.mockId && (
              <button onClick={retryPractice} className="site-btn sm">
                <RotateCcw size={14} /> {s.value.resetAttempt}
              </button>
            )}
            {analysis.value
              ? <a href={itemPath(report.value, activeQuestion.value)} className="site-btn primary sm">{s.value.returnResult}</a>
              : <a href={itemPath(review.value, activeQuestion.value)} className="site-btn primary sm">{s.value.reviewAnswers}</a>}
          </div>
        )}
        {!items.value.length && parts.value.length < paper.value.length && (
          <a href={practice.value} className="site-btn sm">{e.value.returnPractice}</a>
        )}
      </header>
      {savedMsg.value && <div role="status" className="site-alert info">{savedMsg.value}</div>}
      {!items.value.length ? (
        <div className="site-empty">{s.value.noSubmission}</div>
      ) : (
        <>
          <div className={View.classes('analysis-layout', !showSource.value && 'wide', 'view-resultreviewpage')}
            style={{ '--text-width': width.value + 'fr', '--question-width': 100 - width.value + 'fr' }}>
            {showSource.value && (
              <ExamDivider label={e.value.width} column={1} value={width.value} min={32} max={65}
                reversed onChange={(next) => { width.value = next; }} />
            )}
            <div key={activeReviewPart.value} className="exam-results">
              <details className="summary view-resultreviewpage">
                <summary>
                  {e.value.elapsed} {elapsedTime(elapsed.value)} · {e.value.correct} {rightCount.value} · {e.value.wrong} {wrongCount.value} · {e.value.blank} {blankCount.value}
                  {items.value.length > graded.value.length && ' · ' + e.value.pending + ' ' + (items.value.length - graded.value.length)}
                </summary>
                <div className="site-row">
                  <strong>{e.value.mixed}</strong>
                  {typeStats.value.map((stat) => (
                    <span key={stat.type} className="site-pill">
                      {paperLabel(stat.type)} · {stat.total ? stat.right + '/' + stat.total : e.value.pending}
                    </span>
                  ))}
                </div>
              </details>
              {activeItems.value.map((item, idx) => (
                <article key={item.id} id={'rv-card-' + item.id}
                  className={View.classes('site-panel view-resultreviewpage', focused.value === item.id && 'focused')}>
                  <div className="site-row">
                    {!item.expected ? <span className="site-pill">{s.value.pendingGrade}</span>
                      : item.correct ? <CheckCircle2 size={17} color="#067647" aria-label={e.value.correct} />
                      : <XCircle size={17} color="#b42318" aria-label={e.value.wrong} />}
                    <strong>Q{item.number ?? idx + 1} · {item.group}</strong>
                    <span className="site-pill">{paperLabel(item.type)}</span>
                    {!analysis.value && <a className="site-btn sm" href={itemPath(review.value, item.id)}>{s.value.analysis}</a>}
                  </div>
                  {item.instructions && <p className="site-note">{item.instructions}</p>}
                  <p>{item.prompt}</p>
                  {analysis.value && Boolean(item.options?.length) && (
                    <div className="choices view-resultreviewpage">
                      {item.options?.map((option, index) => (
                        <span key={index} className={View.classes('view-resultreviewpage',
                          matchesAnswer(item, option) && 'correct',
                          option === item.userAnswer && !item.correct && 'incorrect')}>
                          {option}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="site-row">
                    <span className={View.classes('site-pill', item.correct && 'green', Boolean(item.expected) && !item.correct && 'red')}>
                      {e.value.given} · {item.userAnswer || e.value.blank}
                    </span>
                    <span className="site-pill blue">{e.value.answer} · {item.expected || '—'}</span>
                  </div>
                  {item.explanation && <p className="site-note">{item.explanation}</p>}
                  {analysis.value && item.evidence && <blockquote>{e.value.evidence} · “{item.evidence}”</blockquote>}
                  <div className="site-row">
                    {locateSource(item, paragraphs.value) && (
                      <button className="site-btn sm" onClick={() => locate(item.id)}>{e.value.locate}</button>
                    )}
                    {!item.correct && item.expected && (
                      <button className="site-btn sm" onClick={() => saveMistakeToNotebook(item.prompt, item.expected)}>
                        <BookMarked size={13} /> {e.value.saveMistake}
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
            {showSource.value && material.value && (
              <aside key={'source-' + activeReviewPart.value} className="source-panel site-panel view-resultreviewpage"
                ref={View.refFor(__input, 'source', (node) => { source.value = node; })}>
                <h2 className="view-resultreviewpage">{material.value.title}</h2>
                {'transcript' in material.value && <ListeningPlayer transcript={material.value.transcript} />}
                {targets.value.length > 0 && (
                  <button className="site-btn sm" aria-pressed={showTargets.value}
                    onClick={() => { showTargets.value = !showTargets.value; }}>
                    {showTargets.value ? e.value.hideTargets : e.value.showTargets}
                  </button>
                )}
                {paragraphs.value.map((paragraph, index) => (
                  <p key={index} className="view-resultreviewpage">
                    {paragraph.key && <strong>{paragraph.key}. </strong>}
                    <ExamMarkedText text={paragraph.text} targets={showTargets.value ? targets.value : []}
                      highlights={match.value?.key === paragraph.key ? [match.value.text] : []} />
                  </p>
                ))}
                {showTargets.value && material.value.targetVocab && (
                  <>
                    <h3>{e.value.target}</h3>
                    <div className="site-row">
                      {material.value.targetVocab.split('\n').filter((word) => word.trim()).map((word, index) => (
                        <span className="site-pill" key={index}>{word.trim()}</span>
                      ))}
                    </div>
                  </>
                )}
              </aside>
            )}
          </div>
          <PracticeBottomBar parts={activeBottomParts.value} answeredMap={answeredMap.value}
            resultMap={resultMap.value} onSelectPart={switchPart} onJump={jumpToItem}
            onExit={() => navigate(back.value)} exitLabel={s.value.back} />
        </>
      )}
    </section>
  );
});
export default ResultReviewPage;
