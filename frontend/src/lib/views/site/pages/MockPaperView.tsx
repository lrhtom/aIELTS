import * as View from '../../../react/view';
import './MockPaperView.css';
import { Check, Flag } from 'lucide-react';
import { tick } from '../../../react/view';
import { examText as m } from '../../../i18n/SpeakingMock';
import { siteText as s } from '../../../i18n/site';
import { teacherText as t } from '../../../i18n/teacher';
import { matchesAnswer } from '../../../site/examReview';
import listeningMap from '../../../site/catalog/listening-map.jpg';
import ExamSpeech from '../../../components/site/ExamSpeech';
import type { ExamPart } from '../../teacher/exams';
type ViewProps = { part: ExamPart; analysis?: boolean };
const MockPaperView = View.component<ViewProps>(function MockPaperView(__input) {
  const part = View.prop(__input, 'part');
  const analysis = View.prop(__input, 'analysis', () => false);
  const reviewTab = View.state(0);
  const errorsOnly = View.state(false);
  const tab = View.computed(() => (analysis.value ? reviewTab.value : (part.value.selected ?? 0)));
  const page = View.computed(() => part.value.paper?.[tab.value]);
  const answers = View.computed(() => new Map(part.value.tasks.map((task) => [task.id, task])));
  const visible = View.computed(
    () =>
      page.value?.questions.filter((q) => !errorsOnly.value || !matchesAnswer(q, answers.value.get(q.id)?.response)) ??
      [],
  );

  function mark(id: string) {
    const current = part.value.marked ?? [];
    part.value.marked = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
  }

  async function select(index: number, id?: string) {
    if (analysis.value) reviewTab.value = index;
    else part.value.selected = index;
    if (id) {
      await tick();
      document.getElementById('mock-question-' + id)?.scrollIntoView({ block: 'center' });
    }
  }
  return () => {
    const visiblePage = page.value;
    return (
      <>
        <div className={View.classes('site-row tabs', 'view-mockpaperview')}>
          {View.items(part.value.paper ?? []).map((material, i) => (
            <View.Fragment key={View.keyFor(i)}>
              {
                <button
                  aria-pressed={tab.value === i}
                  onClick={() => select(i)}
                  className={View.classes('site-btn sm', tab.value === i && 'primary', 'view-mockpaperview')}
                >
                  {'paragraphs' in material ? m.value.passage : m.value.part} {i + 1}{' '}
                  {material.questions.filter((q) => answers.value.get(q.id)?.response.trim()).length}
                  {'/'}
                  {material.questions.length}
                </button>
              }
            </View.Fragment>
          ))}
          {analysis.value ? (
            <label className="view-mockpaperview">
              <input
                type="checkbox"
                className="view-mockpaperview"
                checked={errorsOnly.value}
                onChange={(__event) => {
                  errorsOnly.value = __event.currentTarget.checked;
                }}
              />{' '}
              {m.value.mistakes}
            </label>
          ) : null}
        </div>
        {visiblePage ? (
          <View.Fragment key={View.keyFor(visiblePage)}>
            {
              <div className={View.classes('split-view', 'view-mockpaperview')}>
                <article className={View.classes('reading', 'view-mockpaperview')}>
                  <h2 className="view-mockpaperview">{visiblePage.title}</h2>
                  {'paragraphs' in visiblePage ? (
                    <>
                      {View.items(visiblePage.paragraphs).map((paragraph, __index) => (
                        <View.Fragment key={View.keyFor(__index)}>
                          {
                            <p className="view-mockpaperview">
                              <strong className="view-mockpaperview">{paragraph.key}</strong> {paragraph.text}
                            </p>
                          }
                        </View.Fragment>
                      ))}
                    </>
                  ) : (
                    <>
                      <ExamSpeech transcript={visiblePage.transcript} />
                      {analysis.value ? (
                        <details className="view-mockpaperview">
                          <summary className="view-mockpaperview">{s.value.showTranscript}</summary>
                          <p className="view-mockpaperview">{visiblePage.transcript}</p>
                        </details>
                      ) : null}
                      {visiblePage.hasMap ? (
                        <img src={listeningMap} alt={s.value.mapHint} className="view-mockpaperview" />
                      ) : null}
                      {visiblePage.mapLabels?.length ? (
                        <svg
                          viewBox="0 0 360 240"
                          role="img"
                          aria-label={s.value.mapHint}
                          className="view-mockpaperview"
                        >
                          <rect
                            x="2"
                            y="2"
                            width="356"
                            height="236"
                            rx="8"
                            fill="#f6f9ff"
                            stroke="#d1e0fb"
                            className="view-mockpaperview"
                          />
                          {View.items(visiblePage.mapLabels).map((point, __index) => (
                            <View.Fragment key={View.keyFor(__index)}>
                              {
                                <text x={point.x} y={point.y} textAnchor="middle" className="view-mockpaperview">
                                  {point.label}
                                </text>
                              }
                            </View.Fragment>
                          ))}
                        </svg>
                      ) : null}
                      {visiblePage.formRows ? (
                        <table className={View.classes('site-table', 'view-mockpaperview')}>
                          <tbody className="view-mockpaperview">
                            {View.items(visiblePage.formRows).map((row, __index) => (
                              <View.Fragment key={View.keyFor(__index)}>
                                {
                                  <tr className="view-mockpaperview">
                                    <th className="view-mockpaperview">{row.label}</th>
                                    <td className="view-mockpaperview">{row.value}</td>
                                  </tr>
                                }
                              </View.Fragment>
                            ))}
                          </tbody>
                        </table>
                      ) : null}
                      {View.items(visiblePage.questions).map((q, i) => (
                        <View.Fragment key={View.keyFor(i)}>
                          {
                            <>
                              {q.instructions && q.instructions !== visiblePage.questions[i - 1]?.instructions ? (
                                <p className="view-mockpaperview">{q.instructions}</p>
                              ) : null}
                            </>
                          }
                        </View.Fragment>
                      ))}
                    </>
                  )}
                </article>
                <div className={View.classes('questions-pane', 'view-mockpaperview')}>
                  <div className={View.classes('site-row jump', 'view-mockpaperview')}>
                    {View.items(visible.value).map((q, __index) => (
                      <View.Fragment key={View.keyFor(__index)}>
                        {
                          <button
                            onClick={() => select(tab.value, q.id)}
                            className={View.classes(
                              'site-btn sm',
                              answers.value.get(q.id)?.response.trim() && 'done',
                              'view-mockpaperview',
                            )}
                          >
                            {q.number}
                            {part.value.marked?.includes(q.id) ? <Flag size={12} /> : null}
                          </button>
                        }
                      </View.Fragment>
                    ))}
                  </div>
                  {View.items(visible.value).length ? (
                    View.items(visible.value).map((q, i) => (
                      <View.Fragment key={View.keyFor(q.id)}>
                        {(() => {
                          const task = answers.value.get(q.id);
                          const flagged = part.value.marked?.includes(q.id);
                          return (
                            <>
                              {task ? (
                                <article
                                  id={'mock-question-' + q.id}
                                  className={View.classes('question', 'view-mockpaperview')}
                                >
                                  {'paragraphs' in visiblePage &&
                                  q.instructions &&
                                  q.instructions !== visible.value[i - 1]?.instructions ? (
                                    <p className={View.classes('site-note', 'view-mockpaperview')}>{q.instructions}</p>
                                  ) : null}
                                  <div className={View.classes('site-row', 'view-mockpaperview')}>
                                    <strong className="view-mockpaperview">
                                      {q.number}
                                      {'. '}
                                      {q.prompt}
                                    </strong>
                                    {!analysis.value ? (
                                      <button
                                        aria-pressed={Boolean(flagged)}
                                        onClick={() => mark(q.id)}
                                        className={View.classes('site-btn sm', 'view-mockpaperview')}
                                      >
                                        <Flag size={13} />
                                        {flagged ? m.value.marked : m.value.mark}
                                      </button>
                                    ) : null}
                                  </div>
                                  {analysis.value ? (
                                    (() => {
                                      const correct = matchesAnswer(q, task.response);
                                      return (
                                        <>
                                          <p
                                            className={View.classes(
                                              'site-pill',
                                              correct && 'green',
                                              !correct && 'red',
                                              'view-mockpaperview',
                                            )}
                                          >
                                            {t.value.yourAnswer}
                                            {' · '}
                                            {task.response || t.value.unanswered}
                                          </p>
                                          <p className="view-mockpaperview">
                                            <strong className="view-mockpaperview">{t.value.reference}</strong>
                                            {' · '}
                                            {q.answer}
                                          </p>
                                          {q.explanation ? <p className="view-mockpaperview">{q.explanation}</p> : null}
                                          {'evidence' in q && q.evidence ? (
                                            <blockquote className="view-mockpaperview">{q.evidence}</blockquote>
                                          ) : null}
                                        </>
                                      );
                                    })()
                                  ) : (
                                    <>
                                      {q.options?.length ? (
                                        <>
                                          {View.items(q.options).map((option, __index) => (
                                            <View.Fragment key={View.keyFor(__index)}>
                                              {
                                                <label className={View.classes('option', 'view-mockpaperview')}>
                                                  <input
                                                    type="radio"
                                                    name={q.id}
                                                    checked={task.response === option}
                                                    onChange={() => (task.response = option)}
                                                    className="view-mockpaperview"
                                                  />
                                                  <span className="view-mockpaperview">{option}</span>
                                                </label>
                                              }
                                            </View.Fragment>
                                          ))}
                                          {task.response ? (
                                            <button
                                              onClick={() => (task.response = '')}
                                              className={View.classes('site-btn sm', 'view-mockpaperview')}
                                            >
                                              {m.value.clear}
                                            </button>
                                          ) : null}
                                        </>
                                      ) : (
                                        <label className={View.classes('site-field', 'view-mockpaperview')}>
                                          <input
                                            aria-label={q.prompt}
                                            maxLength={200}
                                            placeholder={m.value.input}
                                            className="view-mockpaperview"
                                            value={task.response ?? ''}
                                            onInput={(__event) => {
                                              task.response = View.inputValue(__event.currentTarget, task.response);
                                            }}
                                          />
                                        </label>
                                      )}
                                    </>
                                  )}
                                </article>
                              ) : null}
                            </>
                          );
                        })()}
                      </View.Fragment>
                    ))
                  ) : (
                    <p className={View.classes('site-row', 'view-mockpaperview')}>
                      <Check size={16} />
                      {m.value.allCorrect}
                    </p>
                  )}
                </div>
              </div>
            }
          </View.Fragment>
        ) : null}
      </>
    );
  };
});
export default MockPaperView;
