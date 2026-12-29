import * as View from '../../../react/view';
import './PlanPracticePage.css';
import { onDestroy, onMount } from '../../../react/view';
import { ArrowLeft, ChevronLeft, ChevronRight, PanelLeft, WandSparkles } from 'lucide-react';
import { apiClient } from '../../../api';
import { siteText as s } from '../../../i18n/site';
import { planText as planLabels } from '../../../i18n/planPractice';
import { vocabSessionText as t } from '../../../i18n/vocabSessions';
import { todayIsoDate } from '../../../site/storage';
import {
  copyProgress,
  openMaterial,
  finishPractice,
  generatePassage,
  normalizeCopy,
  passagePages,
  planPath,
  practiceWords,
  scanPassage,
  validTargets,
  type PlanActivity,
} from '../../../site/planPractice';
import WorkflowPipelineBar from '../../../components/site/WorkflowPipelineBar';
import type { ExtendedSiteState, LearningPlan, WorkflowRunMeta } from '../../../site/types';
type ViewProps = { plan: LearningPlan; activity: PlanActivity; ext: ExtendedSiteState };
const PlanPracticePage = View.component<ViewProps>(function PlanPracticePage(__input) {
  const plan = View.prop(__input, 'plan');
  const activity = View.prop(__input, 'activity');
  const ext = View.prop(__input, 'ext');

  const article = View.computed(() => activity.value === 'article');
  const today = View.state(todayIsoDate());
  const materialDay = View.computed(() => (article.value ? plan.value.articleDay : plan.value.storyDay) ?? today.value);
  const days = View.computed(() => [...new Set([today.value, materialDay.value, ...(plan.value.practiceHistory ?? [])
    .filter((entry) => entry.activity === activity.value).map((entry) => entry.day)])].sort().reverse());
  const label = View.computed(() => (article.value ? s.value.articleCopy : s.value.storyMode));
  const source = View.computed(() => (article.value ? plan.value.articleText : plan.value.storyText) ?? '');
  const title = View.computed(() => (article.value ? plan.value.articleTitle : plan.value.storyTitle) || label.value);
  const translation = View.computed(() =>
    article.value ? plan.value.articleTranslation : plan.value.storyTranslation,
  );
  const done = View.computed(() => (article.value ? plan.value.articleCopyDone : plan.value.storyModeDone));
  const selected = View.computed(() => practiceWords(plan.value, today.value).map((word) => word.word));
  const meanings = View.computed(
    () => new Map(plan.value.words.map((entry) => [normalizeCopy(entry.word).trim().toLowerCase(), entry.meaning])),
  );
  const savedTargets = View.computed(() => (article.value ? plan.value.articleTargets : plan.value.storyTargets));
  const passage = View.computed(() =>
    scanPassage(
      source.value,
      savedTargets.value?.length ? savedTargets.value : [...meanings.value.keys()],
      !article.value,
    ),
  );
  const targets = View.computed(() => passage.value.found);
  const incomplete = View.computed(
    () => !targets.value.length || (!!savedTargets.value?.length && passage.value.missing.length > 0),
  );
  const pages = View.computed(() => passagePages(passage.value.segments));
  const progress = View.computed(() => copyProgress(passage.value.text, plan.value.articleCopyDraft ?? ''));
  const clicked = View.computed(
    () => new Set((plan.value.storyClicked ?? []).map((word) => normalizeCopy(word).trim().toLowerCase())),
  );
  const ends = View.computed(
    () => new Map(passage.value.segments.filter((part) => !!part.word).map((part) => [part.word!, part.end])),
  );
  const collected = View.computed(() =>
    targets.value.filter((word) =>
      article.value ? (ends.value.get(word) ?? Infinity) <= progress.value.typed.length : clicked.value.has(word),
    ),
  );
  const focusPage = View.computed(() =>
    Math.max(
      0,
      pages.value.findIndex(
        (page) => (page.at(-1)?.end ?? 0) > Math.min(progress.value.total - 1, progress.value.typed.length),
      ),
    ),
  );
  const page = View.editable(() =>
    article.value
      ? focusPage.value
      : Math.max(
          0,
          pages.value.findIndex((items) => items.some((item) => item.word && !clicked.value.has(item.word))),
        ),
  );
  const sidebar = View.state(true);
  const sidebarWidth = View.state(270);
  const translating = View.state(false);
  const error = View.state('');
  const meta = View.state<WorkflowRunMeta | null>(null);
  const busy = View.state(false);
  const elapsed = View.editable(() => (article.value ? plan.value.articleSeconds : plan.value.storySeconds) ?? 0);
  const controller = new AbortController();

  onDestroy(() => controller.abort());

  onMount(() => {
    openMaterial(plan.value, activity.value, today.value, today.value);
    const timer = window.setInterval(() => {
      today.value = todayIsoDate();
      if (source.value && !done.value && !busy.value && !document.hidden) elapsed.value++;
    }, 1000);
    return () => window.clearInterval(timer);
  });

  function saveTime() {
    if (article.value) plan.value.articleSeconds = elapsed.value;
    else plan.value.storySeconds = elapsed.value;
  }

  function chooseDay(day: string) {
    if (busy.value || day === materialDay.value) return;
    saveTime();
    openMaterial(plan.value, activity.value, day, today.value);
    meta.value = null;
    error.value = '';
    elapsed.value = (article.value ? plan.value.articleSeconds : plan.value.storySeconds) ?? 0;
    page.value = article.value ? focusPage.value : 0;
  }

  async function generate() {
    if (busy.value || materialDay.value !== todayIsoDate() || done.value) return;
    const words = [...new Set(selected.value.map((item) => item.trim()))];
    if (!validTargets(words)) {
      error.value = words.length ? planLabels.value.limits : planLabels.value.noTargets;
      return;
    }
    if ((source.value || (article.value && plan.value.articleCopyDraft)) && !confirm(planLabels.value.replace)) return;
    const targetPlan = plan.value;
    error.value = '';
    busy.value = true;
    try {
      const result = await generatePassage(activity.value, plan.value.name, words, {
        signal: controller.signal,
        csrfToken: apiClient.getCsrfToken(),
        maxRetries: ext.value.aiRetryLimit,
        onUpdate: (value) => (meta.value = value),
      });
      if (controller.signal.aborted || targetPlan !== plan.value) return;
      if (!result.ok || !result.data) {
        error.value = result.missing.length
          ? planLabels.value.missing + ' ' + result.missing.join(', ')
          : planLabels.value.error;
        return;
      }
      const { text, title, translation } = result.data;
      if (article.value) {
        Object.assign(plan.value, {
          articleText: text,
          articleTitle: title,
          articleTranslation: translation,
          articleTargets: words,
          articleCopyDraft: '',
          articleCopyDone: false,
          articleSeconds: 0,
        });
      } else {
        Object.assign(plan.value, {
          storyText: text,
          storyTitle: title,
          storyTranslation: translation,
          storyTargets: words,
          storyClicked: [],
          storyModeDone: false,
          storyModeStage: 0,
          storySeconds: 0,
        });
      }
      elapsed.value = 0;
      page.value = 0;
    } catch {
      if (!controller.signal.aborted) error.value = planLabels.value.error;
    } finally {
      busy.value = false;
    }
  }

  function recordProgress(finished: boolean) {
    const today = todayIsoDate();
    if (plan.value.lockedDay !== today) {
      plan.value.lockedDay = today;
      plan.value.studiedTodayIds = [];
    }
    saveTime();
    if (!finished || incomplete.value) return;
    finishPractice(plan.value, activity.value, targets.value, today);
    if (ext.value.lastUndo?.scope === 'plan' && ext.value.lastUndo.ownerId === plan.value.id) ext.value.lastUndo = null;
  }

  function typeCopy(element: HTMLTextAreaElement) {
    if (busy.value || done.value) return;
    const input = copyProgress(passage.value.text, element.value);
    if (input.typed !== element.value) element.value = input.typed;
    plan.value.articleCopyDraft = input.typed;
    recordProgress(input.complete);
  }

  function toggle(word: string) {
    if (busy.value || done.value) return;
    const previousPage = page.value;
    const next = new Set(clicked.value);
    if (next.has(word)) next.delete(word);
    else next.add(word);
    const count = targets.value.filter((target) => next.has(target)).length;
    plan.value.storyClicked = [...next];
    page.value = previousPage;
    plan.value.storyModeStage = Math.min(2, Math.floor((count * 3) / targets.value.length));
    recordProgress(count === targets.value.length);
  }
  return () => (
    <section className={View.classes('site-page', 'view-planpracticepage')}>
      <header className={View.classes('site-head', 'view-planpracticepage')}>
        <div className="view-planpracticepage">
          <a href={planPath(plan.value.id)} className={View.classes('site-btn sm', 'view-planpracticepage')}>
            <ArrowLeft size={14} />
            {plan.value.name}
          </a>
          <h1 className="view-planpracticepage">{label.value}</h1>
        </div>
        <div className={View.classes('site-row', 'view-planpracticepage')}>
          <label className="site-row">
            {t.value.materialDate}
            <select value={materialDay.value} disabled={busy.value} onChange={(event) => chooseDay(event.currentTarget.value)}>
              {days.value.map((day) => <option key={day} value={day}>{day}</option>)}
            </select>
          </label>
          <button
            aria-expanded={sidebar.value}
            onClick={() => (sidebar.value = !sidebar.value)}
            className={View.classes('site-btn sm', 'view-planpracticepage')}
          >
            <PanelLeft size={15} />
            {sidebar.value ? planLabels.value.hide : planLabels.value.expand}
          </button>
          <button
            disabled={busy.value || !selected.value.length || materialDay.value !== today.value || done.value}
            onClick={generate}
            className={View.classes('site-btn sm primary', 'view-planpracticepage')}
          >
            <WandSparkles size={14} />
            {busy.value ? s.value.loading : source.value ? planLabels.value.regenerate : planLabels.value.generate}
          </button>
        </div>
      </header>
      <WorkflowPipelineBar meta={meta.value} />
      {error.value ? (
        <div role="alert" className={View.classes('site-alert error', 'view-planpracticepage')}>
          {error.value}
        </div>
      ) : null}
      {!source.value ? (
        <article className={View.classes('site-panel', 'view-planpracticepage')}>
          <h2 className="view-planpracticepage">
            {planLabels.value.target}
            {' · '}
            {selected.value.length}
          </h2>
          <p className="view-planpracticepage">
            {selected.value.join(', ') || (plan.value.words.length ? s.value.noDueInPlan : planLabels.value.noTargets)}
          </p>
          {article.value && plan.value.articleCopyDraft ? (
            <p className={View.classes('draft', 'view-planpracticepage')}>{plan.value.articleCopyDraft}</p>
          ) : null}
        </article>
      ) : (
        <>
          {incomplete.value ? (
            <p role="alert" className={View.classes('site-alert error', 'view-planpracticepage')}>
              {planLabels.value.missing} {savedTargets.value?.length ? passage.value.missing.join(', ') : ''}
            </p>
          ) : null}
          <div className={View.classes('site-row stats', 'view-planpracticepage')}>
            <span className="view-planpracticepage">
              {planLabels.value.time}{' '}
              <b className="view-planpracticepage">
                {Math.floor(elapsed.value / 60)}
                {':'}
                {String(elapsed.value % 60).padStart(2, '0')}
              </b>
            </span>
            <span className="view-planpracticepage">
              {article.value ? planLabels.value.copied : planLabels.value.collected}{' '}
              <b className="view-planpracticepage">
                {collected.value.length}
                {'/'}
                {targets.value.length}
              </b>
            </span>
            {article.value ? (
              <>
                <span className="view-planpracticepage">
                  {progress.value.typed.length}
                  {'/'}
                  {progress.value.total} {planLabels.value.count}
                </span>
                <span className="view-planpracticepage">
                  {planLabels.value.accuracy}{' '}
                  <b className="view-planpracticepage">
                    {progress.value.accuracy}
                    {'%'}
                  </b>
                </span>
              </>
            ) : null}
            <progress
              aria-label={label.value}
              max={article.value ? progress.value.total || 1 : targets.value.length || 1}
              value={article.value ? progress.value.typed.length : collected.value.length}
              className="view-planpracticepage"
            />
          </div>
          {done.value ? (
            <div role="status" className={View.classes('site-alert info site-row', 'view-planpracticepage')}>
              <strong className="view-planpracticepage">
                {s.value.done}
                {' · '}
                {materialDay.value === today.value ? planLabels.value.copiedToday : materialDay.value}
              </strong>
              <a href={planPath(plan.value.id)} className={View.classes('site-btn sm', 'view-planpracticepage')}>
                {s.value.back}
              </a>
            </div>
          ) : (
            <>
              {!incomplete.value &&
              (article.value ? progress.value.complete : collected.value.length === targets.value.length) ? (
                <button
                  disabled={busy.value}
                  onClick={() => recordProgress(true)}
                  className={View.classes('site-btn primary sm', 'view-planpracticepage')}
                >
                  {s.value.markComplete}
                </button>
              ) : null}
            </>
          )}
          <div
            className={View.classes('workspace', sidebar.value && 'sidebar', 'view-planpracticepage')}
            style={{ '--sidebar': sidebarWidth.value + 'px' }}
          >
            {sidebar.value ? (
              <aside className={View.classes('site-panel', 'view-planpracticepage')}>
                <div className={View.classes('site-tabs', 'view-planpracticepage')}>
                  <button
                    aria-pressed={!translating.value}
                    onClick={() => (translating.value = false)}
                    className={View.classes('site-tab', 'view-planpracticepage')}
                  >
                    {planLabels.value.target}
                  </button>
                  <button
                    aria-pressed={translating.value}
                    onClick={() => (translating.value = true)}
                    className={View.classes('site-tab', 'view-planpracticepage')}
                  >
                    {planLabels.value.translation}
                  </button>
                </div>
                <input
                  type="range"
                  min="210"
                  max="410"
                  aria-label={planLabels.value.adjust}
                  className={View.classes('width-control', 'view-planpracticepage')}
                  value={sidebarWidth.value ?? ''}
                  onInput={(__event) => {
                    sidebarWidth.value = View.inputValue(__event.currentTarget, sidebarWidth.value);
                  }}
                />
                {translating.value ? (
                  <p className="view-planpracticepage">{translation.value || planLabels.value.noTranslation}</p>
                ) : (
                  <>
                    {View.items(targets.value).map((word, __index) => (
                      <View.Fragment key={View.keyFor(__index)}>
                        {
                          <div
                            className={View.classes(
                              'entry',
                              collected.value.includes(word) && 'collected',
                              'view-planpracticepage',
                            )}
                          >
                            <strong className="view-planpracticepage">{word}</strong>
                            <small className="view-planpracticepage">
                              {passage.value.meanings.get(word) || meanings.value.get(word) || ''}
                            </small>
                          </div>
                        }
                      </View.Fragment>
                    ))}
                  </>
                )}
              </aside>
            ) : null}
            <article className={View.classes('site-panel', 'view-planpracticepage')}>
              <div className={View.classes('site-row heading', 'view-planpracticepage')}>
                <h2 className="view-planpracticepage">{title.value}</h2>
                {pages.value.length > 1 ? (
                  <div className={View.classes('site-row', 'view-planpracticepage')}>
                    <button
                      aria-label={s.value.prevPage}
                      disabled={page.value === 0}
                      onClick={() => page.value--}
                      className={View.classes('site-btn sm', 'view-planpracticepage')}
                    >
                      <ChevronLeft size={15} />
                    </button>
                    <span className="view-planpracticepage">
                      {page.value + 1}
                      {' / '}
                      {pages.value.length}
                    </span>
                    <button
                      aria-label={s.value.nextPage}
                      disabled={page.value >= pages.value.length - 1}
                      onClick={() => page.value++}
                      className={View.classes('site-btn sm', 'view-planpracticepage')}
                    >
                      <ChevronRight size={15} />
                    </button>
                  </div>
                ) : null}
              </div>
              {!article.value ? (
                <p className={View.classes('site-note', 'view-planpracticepage')}>{planLabels.value.storyHint}</p>
              ) : null}
              <div
                lang="en"
                aria-label={planLabels.value.source}
                role="group"
                className={View.classes('source', article.value && 'copy', 'view-planpracticepage')}
              >
                {View.items(pages.value[page.value] ?? []).map((segment, __index) => (
                  <View.Fragment key={View.keyFor(__index)}>
                    {
                      <>
                        {article.value ? (
                          <span
                            title={segment.word ? meanings.value.get(segment.word) : undefined}
                            className={View.classes(segment.word !== undefined && 'target', 'view-planpracticepage')}
                          >
                            {View.items(segment.text.split('')).map((char, i) => (
                              <View.Fragment key={View.keyFor(i)}>
                                {(() => {
                                  const at = segment.start + i;
                                  return (
                                    <span
                                      className={View.classes(
                                        progress.value.typed[at] === char && 'correct',
                                        at < progress.value.typed.length &&
                                          progress.value.typed[at] !== char &&
                                          'wrong',
                                        progress.value.typed.length === at && 'cursor',
                                        'view-planpracticepage',
                                      )}
                                    >
                                      {char}
                                    </span>
                                  );
                                })()}
                              </View.Fragment>
                            ))}
                          </span>
                        ) : (
                          <>
                            {segment.word ? (
                              (() => {
                                const word = segment.word;
                                return (
                                  <button
                                    aria-pressed={clicked.value.has(word)}
                                    disabled={busy.value || done.value}
                                    onClick={() => toggle(word)}
                                    className={View.classes('chip', 'view-planpracticepage')}
                                  >
                                    {segment.text}
                                    {clicked.value.has(word) ? (
                                      <small className="view-planpracticepage">
                                        {passage.value.meanings.get(word) || meanings.value.get(word) || ''}
                                      </small>
                                    ) : null}
                                  </button>
                                );
                              })()
                            ) : (
                              <>{segment.text}</>
                            )}
                          </>
                        )}
                      </>
                    }
                  </View.Fragment>
                ))}
              </div>
              {article.value ? (
                <textarea
                  rows={6}
                  lang="en"
                  spellCheck="false"
                  autoCapitalize="off"
                  autoComplete="off"
                  aria-label={s.value.articleCopy}
                  placeholder={planLabels.value.input}
                  value={plan.value.articleCopyDraft ?? ''}
                  disabled={busy.value || done.value || incomplete.value}
                  onInput={(event) => typeCopy(event.currentTarget)}
                  className="view-planpracticepage"
                />
              ) : null}
            </article>
          </div>
        </>
      )}
    </section>
  );
});
export default PlanPracticePage;
