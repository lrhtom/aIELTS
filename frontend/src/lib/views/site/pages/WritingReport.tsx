import * as View from '../../../react/view';
import './WritingReport.css';
import type { Snippet } from '../../../react/view';
import { siteText as s } from '../../../i18n/site';
import { writingText as w } from '../../../i18n/writing';
import { readReport, annotate } from '../../../site/writingReport';
import type { WritingTaskDraft } from '../../../site/types';
import WritingVisual from './WritingVisual';
type ViewProps = { draft: WritingTaskDraft; analysis: boolean; actions?: Snippet };
const WritingReport = View.component<ViewProps>(function WritingReport(__input) {
  const draft = View.prop(__input, 'draft');
  const analysis = View.prop(__input, 'analysis');
  const actions = View.prop(__input, 'actions');
  const report = View.computed(() =>
    readReport(draft.value.feedback, ['task1', 'full_t1'].includes(draft.value.taskKind)),
  );
  const tabs = View.computed(
    () =>
      [
        {
          id: 'sentence',
          label: s.value.corrTabSentence,
          present: !!(report.value.sentence.length || report.value.summary),
        },
        { id: 'vocab', label: s.value.corrTabVocab, present: !!report.value.vocab.length },
        { id: 'improved', label: s.value.corrTabImproved, present: !!report.value.improved.en },
        { id: 'model', label: s.value.corrTabModel, present: !!report.value.model.en },
        { id: 'stats', label: s.value.corrTabStats, present: true },
      ] as const,
  );
  const active = View.editable<(typeof tabs.value)[number]['id']>(() => tabs.value.find((tab) => tab.present)!.id);
  const selected = View.state(-1);
  const translated = View.state(false);
  const corrections = View.computed(() =>
    active.value === 'sentence' || active.value === 'vocab' ? report.value[active.value] : [],
  );
  const annotated = View.computed(() => annotate(draft.value.response, analysis.value ? corrections.value : []));
  const panel = View.state<HTMLElement>();
  function highlight(index: number) {
    selected.value = index;
    panel.value?.querySelectorAll('.change')[index]?.scrollIntoView({ block: 'nearest' });
  }

  const textStats = View.computed(() => {
    const raw = draft.value?.response.trim() ?? '';
    if (!raw) return { words: 0, sentences: 0, paragraphs: 0, avgSentence: 0, ttr: 0 };
    const tokens = raw.toLowerCase().match(/[a-z]+(?:'[a-z]+)?/g) ?? [];
    const sentences = raw.split(/[.!?]+/).filter((part) => part.trim().length > 0).length || 1;
    const paragraphs = raw.split(/\n+/).filter((part) => part.trim().length > 0).length || 1;
    const unique = new Set(tokens).size;
    return {
      words: tokens.length,
      sentences,
      paragraphs,
      avgSentence: Number((tokens.length / sentences).toFixed(1)),
      ttr: tokens.length ? Math.round((unique / tokens.length) * 100) : 0,
    };
  });
  return () => (
    <div
      className={View.classes(
        analysis.value && 'correction-layout',
        !analysis.value && 'site-grid-2',
        'view-writingreport',
      )}
    >
      <article className={View.classes('site-panel', 'view-writingreport')}>
        <strong className="view-writingreport">{s.value.promptAndEssay}</strong>
        <p className={View.classes('site-note', 'view-writingreport')}>{draft.value.prompt || w.value.unspecified}</p>
        <WritingVisual draft={draft.value} />
        {draft.value.imageBase64?.startsWith('data:image/jpeg;base64,') ? (
          <img src={draft.value.imageBase64} alt={s.value.uploadRefImage} className="view-writingreport" />
        ) : null}
        <div className={View.classes('essay-box', 'view-writingreport')}>
          {View.items(annotated.value).length ? (
            View.items(annotated.value).map((span, __index) => (
              <View.Fragment key={View.keyFor(__index)}>
                {
                  <>
                    {span.index !== undefined ? (
                      <button
                        onClick={() => highlight(span.index!)}
                        className={View.classes('mark', selected.value === span.index && 'focus', 'view-writingreport')}
                      >
                        {span.text}
                      </button>
                    ) : (
                      <>{span.text}</>
                    )}
                  </>
                }
              </View.Fragment>
            ))
          ) : (
            <>{s.value.noEssayYet}</>
          )}
        </div>
        {actions.value?.()}
      </article>
      {analysis.value ? (
        <section
          className={View.classes('site-panel', 'view-writingreport')}
          ref={View.refFor(__input, 'panel', (__node) => {
            panel.value = __node;
          })}
        >
          <div className={View.classes('site-tabs', 'view-writingreport')}>
            {View.items(tabs.value).map((tab, __index) => (
              <View.Fragment key={View.keyFor(__index)}>
                {
                  <button
                    aria-pressed={active.value === tab.id}
                    onClick={() => {
                      active.value = tab.id;
                      selected.value = -1;
                      translated.value = false;
                    }}
                    className={View.classes('site-tab', 'view-writingreport')}
                  >
                    {tab.label}
                  </button>
                }
              </View.Fragment>
            ))}
          </div>
          {active.value === 'stats' ? (
            <>
              <p className={View.classes('site-note', 'view-writingreport')}>{s.value.statLocalOnly}</p>
              <div className={View.classes('stat-grid', 'view-writingreport')}>
                <div className={View.classes('stat-cell', 'view-writingreport')}>
                  <span className="view-writingreport">{s.value.statWords}</span>
                  <strong className="view-writingreport">{textStats.value.words}</strong>
                </div>
                <div className={View.classes('stat-cell', 'view-writingreport')}>
                  <span className="view-writingreport">{s.value.statSentences}</span>
                  <strong className="view-writingreport">{textStats.value.sentences}</strong>
                </div>
                <div className={View.classes('stat-cell', 'view-writingreport')}>
                  <span className="view-writingreport">{s.value.statParagraphs}</span>
                  <strong className="view-writingreport">{textStats.value.paragraphs}</strong>
                </div>
                <div className={View.classes('stat-cell', 'view-writingreport')}>
                  <span className="view-writingreport">{s.value.statAvgSent}</span>
                  <strong className="view-writingreport">{textStats.value.avgSentence}</strong>
                </div>
                <div className={View.classes('stat-cell', 'view-writingreport')}>
                  <span className="view-writingreport">{s.value.statTtr}</span>
                  <strong className="view-writingreport">
                    {textStats.value.ttr}
                    {'%'}
                  </strong>
                </div>
              </div>
            </>
          ) : (
            <>
              {active.value === 'model' || active.value === 'improved' ? (
                (() => {
                  const variant = report.value[active.value];
                  return (
                    <>
                      {variant.zh ? (
                        <button
                          onClick={() => (translated.value = !translated.value)}
                          className={View.classes('site-btn sm', 'view-writingreport')}
                        >
                          {translated.value ? w.value.original : w.value.translated}
                        </button>
                      ) : null}
                      <p className="view-writingreport">
                        {(translated.value && variant.zh ? variant.zh : variant.en) || w.value.missing}
                      </p>
                    </>
                  );
                })()
              ) : (
                <>
                  {View.items(corrections.value).length ? (
                    View.items(corrections.value).map((correction, i) => (
                      <View.Fragment key={View.keyFor(i)}>
                        {
                          <div
                            className={View.classes('change', selected.value === i && 'focus', 'view-writingreport')}
                          >
                            <del className="view-writingreport">{correction.original}</del>
                            <ins className="view-writingreport">{correction.improved}</ins>
                            {correction.label ? (
                              <strong className="view-writingreport">{correction.label}</strong>
                            ) : null}
                            {correction.explanation ? (
                              <p className="view-writingreport">{correction.explanation}</p>
                            ) : null}
                          </div>
                        }
                      </View.Fragment>
                    ))
                  ) : (
                    <p className="view-writingreport">
                      {active.value === 'sentence' && report.value.summary ? report.value.summary : w.value.missing}
                    </p>
                  )}
                </>
              )}
            </>
          )}
        </section>
      ) : null}
      <aside className={View.classes('site-panel', 'view-writingreport')}>
        {report.value.overall ? (
          <div className={View.classes('band', 'view-writingreport')}>
            <strong className="view-writingreport">{w.value.overall}</strong>
            <b className="view-writingreport">{report.value.overall}</b>
          </div>
        ) : null}
        <strong className="view-writingreport">{s.value.fourCriteria}</strong>
        {View.items(report.value.criteria).map((item, __index) => (
          <View.Fragment key={View.keyFor(__index)}>
            {
              <div className={View.classes('criterion', 'view-writingreport')}>
                <div className={View.classes('site-list-row', 'view-writingreport')}>
                  <span className="view-writingreport">{item.label}</span>
                  <span className={View.classes('site-pill', !!item.score && 'blue', 'view-writingreport')}>
                    {item.score || (draft.value.feedback ? '—' : s.value.pendingGrade)}
                  </span>
                </div>
                {item.note ? <p className={View.classes('site-note', 'view-writingreport')}>{item.note}</p> : null}
              </div>
            }
          </View.Fragment>
        ))}
        {report.value.summary && (!analysis.value || report.value.sentence.length || active.value !== 'sentence') ? (
          <p className="view-writingreport">{report.value.summary}</p>
        ) : null}
        {View.items(report.value.suggestions).map((group, __index) => (
          <View.Fragment key={View.keyFor(__index)}>
            {
              <>
                {group.items.length ? (
                  <>
                    <strong className="view-writingreport">{w.value[group.key]}</strong>
                    <ul className="view-writingreport">
                      {View.items(group.items).map((item, __index) => (
                        <View.Fragment key={View.keyFor(__index)}>
                          {<li className="view-writingreport">{item}</li>}
                        </View.Fragment>
                      ))}
                    </ul>
                  </>
                ) : null}
              </>
            }
          </View.Fragment>
        ))}
      </aside>
    </div>
  );
});
export default WritingReport;
