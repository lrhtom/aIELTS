import * as View from '../../react/view';
import './FeedbackPanel.css';
import { platformText as t } from '../../i18n/platform';
import { onMount } from '../../react/view';
import { authStore } from '../../auth';
import { siteText as s } from '../../i18n/site';
import { siteRequest } from '../../site/backend';
import FeedbackRecords, {
  SurveyPreview,
  basicRatings,
  categories,
  feedbackError,
  feedbackText as text,
  prepOptions,
  ratingKeys,
  size,
  type FeedbackData,
} from './FeedbackRecords';
type ViewProps = { owner: string | null; demo?: FeedbackData };
const FeedbackPanel = View.component<ViewProps>(function FeedbackPanel(__input) {
  const owner = View.prop(__input, 'owner');
  const demo = View.prop(__input, 'demo');
  const data = View.state<FeedbackData>();
  const busy = View.state(false);
  const notice = View.state('');
  const error = View.state('');
  const category = View.state<(typeof categories)[number]>('feature');
  const title = View.state('');
  const content = View.state('');
  const scores = View.state({ overall: 4, ease: 4, accuracy: 4 });
  const prepDuration = View.state('');
  const targetBand = View.state('');
  const ratings = View.state<Record<string, number>>({});
  const mostUseful = View.state('');
  const improvements = View.state('');
  const comment = View.state('');
  const editing = View.state(false);
  const expanded = View.state(false);
  const controller = new AbortController();
  const canSubmitFeedback = View.computed(
    () =>
      Boolean(title.value.trim() || content.value.trim()) && size(title.value) <= 200 && size(content.value) <= 8000,
  );
  const canSubmitSurvey = View.computed(
    () => size(comment.value) <= 8000 && size(mostUseful.value) <= 2000 && size(improvements.value) <= 2000,
  );
  const ready = View.computed(() =>
    owner.value
      ? authStore.value.user?.id === owner.value && authStore.value.authenticated
      : !authStore.value.authenticated && !authStore.value.user && !authStore.value.error && !!demo.value,
  );

  function reuse() {
    const record = data.value?.surveys?.[0];
    if (!record) return;
    scores.value = {
      overall: record.overall,
      ease: record.ease,
      accuracy: record.accuracy,
    };
    prepDuration.value = record.prepDuration ?? '';
    targetBand.value = record.targetBand ?? '';
    ratings.value = { ...record.ratings };
    mostUseful.value = record.mostUseful ?? '';
    improvements.value = record.improvements ?? '';
    comment.value = record.comment ?? '';
    expanded.value = true;
  }

  async function request(action?: 'feedback' | 'survey') {
    if (!ready.value || busy.value) return;
    if ((action === 'feedback' && !canSubmitFeedback.value) || (action === 'survey' && !canSubmitSurvey.value)) return;
    notice.value = error.value = '';
    busy.value = true;
    const feedback = {
      category: category.value,
      title: title.value.trim(),
      content: content.value.trim() || title.value.trim(),
    };
    const survey = {
      ...scores.value,
      prepDuration: prepDuration.value,
      targetBand: targetBand.value,
      ratings: { ...ratings.value },
      mostUseful: mostUseful.value.trim(),
      improvements: improvements.value.trim(),
      comment: comment.value.trim(),
    };
    try {
      if (owner.value) {
        const body = action ? { action, ...(action === 'survey' ? survey : feedback) } : undefined;
        const result = await siteRequest<FeedbackData>('feedback', body, 'POST', controller.signal);
        if (!ready.value || controller.signal.aborted) return;
        data.value = {
          feedbacks: result.feedbacks ?? [],
          surveys: result.surveys ?? [],
        };
      } else if (demo.value) {
        if (action === 'feedback') {
          demo.value.feedbacks.unshift({
            ...feedback,
            id: crypto.randomUUID(),
            status: 'open',
            createdAt: Date.now(),
          });
        } else if (action === 'survey') {
          demo.value.surveys.unshift({
            ...survey,
            id: crypto.randomUUID(),
            createdAt: Date.now(),
          });
        }
        data.value = demo.value;
      }
      if (action) notice.value = s.value.saved;
      if (action === 'feedback') title.value = content.value = '';
      if (action === 'survey') {
        scores.value = { overall: 4, ease: 4, accuracy: 4 };
        ratings.value = {};
        prepDuration.value = targetBand.value = mostUseful.value = improvements.value = comment.value = '';
        expanded.value = editing.value = false;
      }
    } catch (failure) {
      const key = feedbackError(failure);
      if (key === 'denied') data.value = undefined;
      error.value = text.value[key];
    } finally {
      busy.value = false;
    }
  }

  onMount(() => {
    void request();
    return () => controller.abort();
  });
  return () => (
    <>
      {!owner.value ? (
        <div className={View.classes('site-alert info', 'view-feedbackpanel')}>{text.value.demo}</div>
      ) : null}
      {error.value ? (
        <div role="alert" className={View.classes('site-alert error', 'view-feedbackpanel')}>
          {error.value}
        </div>
      ) : null}
      {notice.value ? (
        <div role="status" className={View.classes('site-alert info', 'view-feedbackpanel')}>
          {notice.value}
        </div>
      ) : null}
      <div className={View.classes('site-row refresh', 'view-feedbackpanel')}>
        <button
          disabled={busy.value}
          onClick={() => request()}
          className={View.classes('site-btn sm', 'view-feedbackpanel')}
        >
          {busy.value ? s.value.loading : text.value.refresh}
        </button>
      </div>
      {ready.value && data.value ? (
        <>
          <div className={View.classes('site-grid-2', 'view-feedbackpanel')} style={View.style('align-items:start')}>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void request('feedback');
              }}
              className={View.classes('site-panel', 'view-feedbackpanel')}
            >
              <fieldset disabled={busy.value} className="view-feedbackpanel">
                <legend className="view-feedbackpanel">{s.value.fbTab}</legend>
                <label className={View.classes('site-field', 'view-feedbackpanel')}>
                  <span className="view-feedbackpanel">{s.value.fbCategory}</span>
                  <select
                    className="view-feedbackpanel"
                    value={category.value ?? ''}
                    onChange={(__event) => {
                      category.value = View.inputValue(__event.currentTarget, category.value);
                    }}
                  >
                    {View.items(categories).map((key, __index) => (
                      <View.Fragment key={View.keyFor(__index)}>
                        {
                          <option value={key} className="view-feedbackpanel">
                            {text.value[key]}
                          </option>
                        }
                      </View.Fragment>
                    ))}
                  </select>
                </label>
                <label className={View.classes('site-field', 'view-feedbackpanel')}>
                  <span className="view-feedbackpanel">
                    {text.value.title}
                    {' · '}
                    {size(title.value)}
                    {'/200 '}
                    {text.value.byte}
                  </span>
                  <input
                    maxLength={200}
                    className="view-feedbackpanel"
                    value={title.value ?? ''}
                    onInput={(__event) => {
                      title.value = View.inputValue(__event.currentTarget, title.value);
                    }}
                  />
                </label>
                <label className={View.classes('site-field', 'view-feedbackpanel')}>
                  <span className="view-feedbackpanel">
                    {s.value.fbContent}
                    {' · '}
                    {size(content.value)}
                    {'/8000 '}
                    {text.value.byte}
                  </span>
                  <textarea
                    rows={5}
                    maxLength={8000}
                    className="view-feedbackpanel"
                    value={content.value ?? ''}
                    onInput={(__event) => {
                      content.value = View.inputValue(__event.currentTarget, content.value);
                    }}
                  />
                </label>
                {size(title.value) > 200 || size(content.value) > 8000 ? (
                  <p className={View.classes('site-alert error', 'view-feedbackpanel')}>{text.value.invalid}</p>
                ) : null}
                <button
                  type="submit"
                  disabled={!canSubmitFeedback.value}
                  className={View.classes('site-btn primary sm', 'view-feedbackpanel')}
                >
                  {s.value.submit}
                </button>
              </fieldset>
            </form>
            {data.value.surveys[0] && !editing.value ? (
              <div>
                <SurveyPreview row={data.value.surveys[0]} />
                <button type="button" className="site-btn sm" onClick={() => (editing.value = true)}>
                  {t.value.again}
                </button>
              </div>
            ) : (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void request('survey');
                }}
                className={View.classes('site-panel', 'view-feedbackpanel')}
              >
                <fieldset disabled={busy.value} className="view-feedbackpanel">
                  <legend className="view-feedbackpanel">{s.value.surveyTab}</legend>
                  <div className={View.classes('site-row', 'view-feedbackpanel')}>
                    <span className={View.classes('site-note', 'view-feedbackpanel')}>{text.value.rating}</span>
                    {data.value.surveys?.length ? (
                      <button
                        type="button"
                        onClick={reuse}
                        className={View.classes('site-btn sm', 'view-feedbackpanel')}
                      >
                        {text.value.reuse}
                      </button>
                    ) : null}
                  </div>
                  {View.items(basicRatings).map((key, __index) => (
                    <View.Fragment key={View.keyFor(__index)}>
                      {
                        <label className={View.classes('score', 'view-feedbackpanel')}>
                          <span className="view-feedbackpanel">{text.value[key]}</span>
                          <select
                            className="view-feedbackpanel"
                            value={scores.value[key] ?? ''}
                            onChange={(__event) => {
                              scores.value[key] = View.inputValue(__event.currentTarget, scores.value[key]);
                            }}
                          >
                            {View.items([1, 2, 3, 4, 5]).map((value, __index) => (
                              <View.Fragment key={View.keyFor(__index)}>
                                {
                                  <option value={value} className="view-feedbackpanel">
                                    {value}
                                    {' / 5'}
                                  </option>
                                }
                              </View.Fragment>
                            ))}
                          </select>
                        </label>
                      }
                    </View.Fragment>
                  ))}
                  <details
                    className="view-feedbackpanel"
                    open={expanded.value}
                    onToggle={(__event) => {
                      expanded.value = __event.currentTarget.open;
                    }}
                  >
                    <summary className="view-feedbackpanel">{text.value.extended}</summary>
                    <label className={View.classes('score', 'view-feedbackpanel')}>
                      <span className="view-feedbackpanel">{text.value.prepDuration}</span>
                      <select
                        className="view-feedbackpanel"
                        value={prepDuration.value ?? ''}
                        onChange={(__event) => {
                          prepDuration.value = View.inputValue(__event.currentTarget, prepDuration.value);
                        }}
                      >
                        <option value="" className="view-feedbackpanel">
                          {'—'}
                        </option>
                        {View.items(prepOptions).map((key, __index) => (
                          <View.Fragment key={View.keyFor(__index)}>
                            {
                              <option value={key} className="view-feedbackpanel">
                                {text.value[key]}
                              </option>
                            }
                          </View.Fragment>
                        ))}
                      </select>
                    </label>
                    <label className={View.classes('score', 'view-feedbackpanel')}>
                      <span className="view-feedbackpanel">{text.value.targetBand}</span>
                      <select
                        className="view-feedbackpanel"
                        value={targetBand.value ?? ''}
                        onChange={(__event) => {
                          targetBand.value = View.inputValue(__event.currentTarget, targetBand.value);
                        }}
                      >
                        <option value="" className="view-feedbackpanel">
                          {'—'}
                        </option>
                        {View.items(['5.5-6.0', '6.5', '7.0', '7.5+']).map((value, __index) => (
                          <View.Fragment key={View.keyFor(__index)}>
                            {
                              <option value={value} className="view-feedbackpanel">
                                {value}
                              </option>
                            }
                          </View.Fragment>
                        ))}
                      </select>
                    </label>
                    {View.items(ratingKeys).map((key, __index) => (
                      <View.Fragment key={View.keyFor(__index)}>
                        {
                          <label className={View.classes('score', 'view-feedbackpanel')}>
                            <span className="view-feedbackpanel">{text.value[key]}</span>
                            <select
                              value={ratings.value[key] ?? ''}
                              onChange={(event) => {
                                if (event.currentTarget.value) ratings.value[key] = Number(event.currentTarget.value);
                                else delete ratings.value[key];
                              }}
                              className="view-feedbackpanel"
                            >
                              <option value="" className="view-feedbackpanel">
                                {'—'}
                              </option>
                              {View.items([1, 2, 3, 4, 5]).map((value, __index) => (
                                <View.Fragment key={View.keyFor(__index)}>
                                  {
                                    <option value={value} className="view-feedbackpanel">
                                      {value}
                                      {' / 5'}
                                    </option>
                                  }
                                </View.Fragment>
                              ))}
                            </select>
                          </label>
                        }
                      </View.Fragment>
                    ))}
                    <label className={View.classes('site-field', 'view-feedbackpanel')}>
                      <span className="view-feedbackpanel">
                        {text.value.mostUseful}
                        {' · '}
                        {size(mostUseful.value)}
                        {'/2000 '}
                        {text.value.byte}
                      </span>
                      <textarea
                        rows={2}
                        maxLength={2000}
                        className="view-feedbackpanel"
                        value={mostUseful.value ?? ''}
                        onInput={(__event) => {
                          mostUseful.value = View.inputValue(__event.currentTarget, mostUseful.value);
                        }}
                      />
                    </label>
                    <label className={View.classes('site-field', 'view-feedbackpanel')}>
                      <span className="view-feedbackpanel">
                        {text.value.improvements}
                        {' · '}
                        {size(improvements.value)}
                        {'/2000 '}
                        {text.value.byte}
                      </span>
                      <textarea
                        rows={2}
                        maxLength={2000}
                        className="view-feedbackpanel"
                        value={improvements.value ?? ''}
                        onInput={(__event) => {
                          improvements.value = View.inputValue(__event.currentTarget, improvements.value);
                        }}
                      />
                    </label>
                  </details>
                  <label className={View.classes('site-field', 'view-feedbackpanel')}>
                    <span className="view-feedbackpanel">
                      {s.value.surveyComment}
                      {' · '}
                      {size(comment.value)}
                      {'/8000 '}
                      {text.value.byte}
                    </span>
                    <textarea
                      rows={2}
                      maxLength={8000}
                      className="view-feedbackpanel"
                      value={comment.value ?? ''}
                      onInput={(__event) => {
                        comment.value = View.inputValue(__event.currentTarget, comment.value);
                      }}
                    />
                  </label>
                  {!canSubmitSurvey.value ? (
                    <p className={View.classes('site-alert error', 'view-feedbackpanel')}>{text.value.invalid}</p>
                  ) : null}
                  <button
                    type="submit"
                    disabled={!canSubmitSurvey.value}
                    className={View.classes('site-btn primary sm', 'view-feedbackpanel')}
                  >
                    {s.value.submit}
                  </button>
                </fieldset>
              </form>
            )}
          </div>
          <h2 className={View.classes('records', 'view-feedbackpanel')}>
            {s.value.mineRecords}
            {' ('}
            {data.value.feedbacks.length + data.value.surveys.length}
            {')'}
          </h2>
          <FeedbackRecords data={data.value} busy={busy.value} />
        </>
      ) : null}
    </>
  );
});
export default FeedbackPanel;
