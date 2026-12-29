import * as View from '../../react/view';
import { derived } from '../../react/store';
import { localeStore } from '../../i18n';
import { SiteError } from '../../site/backend';
import { ApiClientError } from '../../api';
import type { FeedbackItem, SurveyItem } from '../../site/types';

export const prepOptions = ['lt1m', '1to3m', '3to6m', '6mplus'] as const;
export const ratingKeys = [
  'allSkills',
  'readingRelevant',
  'listeningClear',
  'speakingAnxiety',
  'writingFeedback',
  'vocabMemory',
  'easyNavigate',
  'recommend',
] as const;
export const basicRatings = ['overall', 'ease', 'accuracy'] as const;
export const categories = ['bug', 'feature', 'content', 'other'] as const;
export type Survey = SurveyItem & {
  prepDuration?: string;
  targetBand?: string;
  ratings?: Record<string, number>;
  mostUseful?: string;
  improvements?: string;
};
export type FeedbackData = {
  feedbacks: (FeedbackItem & { title?: string })[];
  surveys: Survey[];
};
const zh = {
  demo: '访客演示 · 操作仅保存到当前浏览器。',
  denied: '当前账号没有访问权限，请确认登录状态。',
  fail: '请求未完成，请刷新核对记录后再试。',
  invalid: '请检查填写的内容、长度和取值范围。',
  refresh: '刷新',
  next: '下一页',
  previous: '上一页',
  all: '全部',
  bug: '程序问题',
  feature: '功能建议',
  content: '内容纠错',
  other: '其他',
  open: '待处理',
  reviewing: '处理中',
  resolved: '已处理',
  reply: '回复',
  title: '反馈标题',
  detail: '详细说明',
  review: '查看详情',
  overall: '整体体验',
  ease: '易用性',
  accuracy: '准确性',
  prepDuration: '备考时长',
  targetBand: '目标分数',
  allSkills: '覆盖听说读写四项备考需求',
  readingRelevant: '阅读材料贴近考试',
  listeningClear: '听力语音清晰',
  speakingAnxiety: '口语练习有助于缓解紧张',
  writingFeedback: '写作批改有帮助',
  vocabMemory: '词汇复习帮助记忆',
  easyNavigate: '页面操作方便',
  recommend: '愿意推荐给其他考生',
  mostUseful: '最有帮助的功能',
  improvements: '希望改进的方面',
  extended: '补充问卷（选填）',
  rating: '1 分最低，5 分最高',
  lt1m: '不足 1 个月',
  '1to3m': '1–3 个月',
  '3to6m': '3–6 个月',
  '6mplus': '超过 6 个月',
  reuse: '基于上次填写',
  mean: '平均分',
  byte: '字节',
  export: '导出问卷',
  status: '反馈状态',
  category: '类别',
  failedSave: '本地保存失败，请检查浏览器存储空间。',
};
const en: typeof zh = {
  demo: 'Guest demo · Changes stay in this browser.',
  denied: 'Access denied. Check the signed-in account.',
  fail: 'Request failed. Refresh the records before retrying.',
  invalid: 'Check field values, lengths and ranges.',
  refresh: 'Refresh',
  next: 'Next',
  previous: 'Previous',
  all: 'All',
  bug: 'Bug',
  feature: 'Feature',
  content: 'Content',
  other: 'Other',
  open: 'Open',
  reviewing: 'Under review',
  resolved: 'Resolved',
  reply: 'Reply',
  title: 'Feedback title',
  detail: 'Description',
  review: 'Details',
  overall: 'Overall',
  ease: 'Ease of use',
  accuracy: 'Accuracy',
  prepDuration: 'Preparation time',
  targetBand: 'Target band',
  allSkills: 'Covers all four IELTS skills',
  readingRelevant: 'Reading relevance',
  listeningClear: 'Listening clarity',
  speakingAnxiety: 'Speaking practice reduces anxiety',
  writingFeedback: 'Useful writing feedback',
  vocabMemory: 'Vocabulary retention',
  easyNavigate: 'Easy navigation',
  recommend: 'Would recommend',
  mostUseful: 'Most useful feature',
  improvements: 'Suggested improvements',
  extended: 'Additional questions (optional)',
  rating: '1 is lowest and 5 is highest',
  lt1m: 'Under 1 month',
  '1to3m': '1–3 months',
  '3to6m': '3–6 months',
  '6mplus': 'Over 6 months',
  reuse: 'Reuse latest response',
  mean: 'Mean rating',
  byte: 'bytes',
  export: 'Export surveys',
  status: 'Feedback status',
  category: 'Category',
  failedSave: 'Unable to save. Check browser storage.',
};
export const feedbackText = derived(localeStore, (locale) => (locale.startsWith('zh') ? zh : en));

export function feedbackError(error: unknown) {
  if (error instanceof SiteError || error instanceof ApiClientError) {
    if ([401, 403].includes(error.status)) return 'denied';
    if ([400, 409, 422].includes(error.status)) return 'invalid';
  }
  return 'fail';
}

export function size(text: string) {
  return new TextEncoder().encode(text.trim()).length;
}

import './FeedbackRecords.css';
import { platformText as t } from '../../i18n/platform';
import { timeZoneStore } from '../../auth';
import { formatDateTime } from '../../format';
import { siteText as s } from '../../i18n/site';
import { distribution, exportReport } from '../../site/surveyReport';
const allRatings = [...basicRatings, ...ratingKeys] as const;
function score(row: Survey, k: (typeof allRatings)[number]) {
  return k === 'overall' || k === 'accuracy' || k === 'ease' ? row[k] : row.ratings?.[k];
}
function fields(row: Survey) {
  const l = feedbackText.value;
  const prep = prepOptions.find((k) => k === row.prepDuration);
  return [
    ...allRatings.map((k) => [l[k], score(row, k) ? score(row, k) + '/5' : '—'] as const),
    [l.prepDuration, prep ? l[prep] : row.prepDuration],
    [l.targetBand, row.targetBand],
    [l.mostUseful, row.mostUseful],
    [l.improvements, row.improvements],
    [s.value.surveyComment, row.comment],
  ] as const;
}
export const SurveyPreview = View.component<{ row: Survey }>(function SurveyPreview(input) {
  const row = View.prop(input, 'row');
  return () => (
    <div className="site-panel">
      <h3>
        {s.value.surveyTab} · {new Date(row.value.createdAt).toLocaleDateString(localeStore.value)}
      </h3>
      {fields(row.value).map(([key, value]) => (
        <p key={key} style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>
          {key} · {value || '—'}
        </p>
      ))}
      <SurveyActions row={row.value} />
    </div>
  );
});
const SurveyActions = View.component<{ row?: Survey; report?: string[] }>(function SurveyActions(input) {
  const row = View.prop(input, 'row'),
    report = View.prop(input, 'report');
  const notice = View.state('');
  async function output(answers: boolean, copy = false) {
    notice.value = '';
    const lines = report.value ?? [
      s.value.surveyTab,
      feedbackText.value.rating,
      ...fields(row.value!).map(([label, value]) => label + (answers ? ' · ' + (value || '—') : '')),
    ];
    try {
      await exportReport(lines, copy);
      if (copy) notice.value = t.value.copied;
    } catch {
      notice.value = copy ? t.value.copyFailed : t.value.exportFailed;
    }
  }
  return () => (
    <div className="site-row">
      {(report.value ? [true] : [false, true]).map((answer) => (
        <View.Fragment key={String(answer)}>
          <button type="button" className="site-btn sm" onClick={() => output(answer)}>
            {t.value.download} · {report.value ? t.value.summary : answer ? t.value.answers : t.value.questions} PNG
          </button>
          {!report.value ? (
            <button type="button" className="site-btn sm" onClick={() => output(answer, true)}>
              {t.value.copy} · {answer ? t.value.answers : t.value.questions} PNG
            </button>
          ) : null}
        </View.Fragment>
      ))}
      {notice.value ? <span role="status">{notice.value}</span> : null}
    </div>
  );
});
type ViewProps = {
  data: FeedbackData;
  busy: boolean;
  resolve?: (id: string, action?: 'review' | 'reopen' | 'resolve') => void;
  remove?: (action: 'delete_feedback' | 'delete_survey', id: string, title: string) => void;
};
const FeedbackRecords = View.component<ViewProps>(function FeedbackRecords(__input) {
  const data = View.prop(__input, 'data');
  const busy = View.prop(__input, 'busy');
  const resolve = View.prop(__input, 'resolve');
  const remove = View.prop(__input, 'remove');

  const labels = feedbackText;
  const status = View.state('');
  const category = View.state('');
  const feedPage = View.state(0);
  const surveyPage = View.state(0);
  const limit = 10;
  const records = View.computed(() =>
    (data.value.feedbacks ?? []).filter(
      (record) =>
        (!status.value || record.status === status.value) && (!category.value || record.category === category.value),
    ),
  );
  const surveys = View.computed(() => data.value.surveys ?? []);
  const summary = View.computed(() =>
    allRatings.map((key) => ({
      key,
      ...distribution(surveys.value.map((row) => score(row, key))),
    })),
  );
  const surveyOffset = View.computed(() =>
    Math.min(surveyPage.value, Math.max(0, Math.ceil(surveys.value.length / limit) - 1)),
  );
  const offset = View.computed(() =>
    Math.min(feedPage.value, Math.max(0, Math.ceil(records.value.length / limit) - 1)),
  );

  function date(time: number) {
    return formatDateTime(new Date(time), localeStore.value, timeZoneStore.value);
  }

  function exportSurveys() {
    const blob = new Blob([JSON.stringify(surveys.value, null, 2)], {
      type: 'application/json',
    });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.download = 'surveys.json';
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return () =>
    (() => {
      const pagination = (page: number, total: number, go: (value: number) => void) => (
        <>
          {total > limit ? (
            <div className={View.classes('site-row', 'view-feedbackrecords')}>
              <button
                disabled={!page}
                onClick={() => go(page - 1)}
                className={View.classes('site-btn sm', 'view-feedbackrecords')}
              >
                {labels.value.previous}
              </button>
              <span className="view-feedbackrecords">
                {page + 1}
                {' / '}
                {Math.ceil(total / limit)}
              </span>
              <button
                disabled={(page + 1) * limit >= total}
                onClick={() => go(page + 1)}
                className={View.classes('site-btn sm', 'view-feedbackrecords')}
              >
                {labels.value.next}
              </button>
            </div>
          ) : null}
        </>
      );
      return (
        <>
          {' '}
          <section className={View.classes('site-section', 'view-feedbackrecords')}>
            <div className={View.classes('site-row heading', 'view-feedbackrecords')}>
              <h2 className="view-feedbackrecords">
                {s.value.fbTab}
                {' ('}
                {records.value.length}
                {')'}
              </h2>
              <div className={View.classes('site-row', 'view-feedbackrecords')}>
                <select
                  aria-label={labels.value.status}
                  onChange={(__event) => {
                    status.value = View.inputValue(__event.currentTarget, status.value);
                    (() => (feedPage.value = 0))?.();
                  }}
                  className="view-feedbackrecords"
                  value={status.value ?? ''}
                >
                  <option value="" className="view-feedbackrecords">
                    {labels.value.status}
                    {' · '}
                    {labels.value.all}
                  </option>
                  <option value="open" className="view-feedbackrecords">
                    {labels.value.open}
                  </option>
                  <option value="reviewing" className="view-feedbackrecords">
                    {labels.value.reviewing}
                  </option>
                  <option value="resolved" className="view-feedbackrecords">
                    {labels.value.resolved}
                  </option>
                </select>
                <select
                  aria-label={labels.value.category}
                  onChange={(__event) => {
                    category.value = View.inputValue(__event.currentTarget, category.value);
                    (() => (feedPage.value = 0))?.();
                  }}
                  className="view-feedbackrecords"
                  value={category.value ?? ''}
                >
                  <option value="" className="view-feedbackrecords">
                    {labels.value.category}
                    {' · '}
                    {labels.value.all}
                  </option>
                  {View.items(categories).map((key, __index) => (
                    <View.Fragment key={View.keyFor(__index)}>
                      {
                        <option value={key} className="view-feedbackrecords">
                          {labels.value[key]}
                        </option>
                      }
                    </View.Fragment>
                  ))}
                </select>
              </div>
            </div>
            <div className={View.classes('site-list', 'view-feedbackrecords')}>
              {View.items(records.value.slice(offset.value * limit, (offset.value + 1) * limit)).length ? (
                View.items(records.value.slice(offset.value * limit, (offset.value + 1) * limit)).map(
                  (row, __index) => (
                    <View.Fragment key={View.keyFor(row.id)}>
                      {
                        <article className={View.classes('site-list-row', 'view-feedbackrecords')}>
                          <div className={View.classes('body', 'view-feedbackrecords')}>
                            <div className={View.classes('site-row', 'view-feedbackrecords')}>
                              <span className={View.classes('site-pill', 'view-feedbackrecords')}>
                                {labels.value[row.category]}
                              </span>
                              <strong className="view-feedbackrecords">{row.title ?? ''}</strong>
                              <span className={View.classes('site-note', 'view-feedbackrecords')}>
                                {date(row.createdAt)}
                              </span>
                            </div>
                            <p className="view-feedbackrecords">{row.content}</p>
                            {row.reply ? (
                              <p className={View.classes('site-note', 'view-feedbackrecords')}>
                                {labels.value.reply}
                                {' · '}
                                {row.reply}
                              </p>
                            ) : null}
                          </div>
                          <div className={View.classes('site-row', 'view-feedbackrecords')}>
                            <span
                              className={View.classes(
                                'site-pill',
                                row.status === 'resolved' && 'green',
                                'view-feedbackrecords',
                              )}
                            >
                              {labels.value[row.status]}
                            </span>
                            {resolve.value && row.status !== 'open' ? (
                              <button
                                className="site-btn sm"
                                disabled={busy.value}
                                onClick={() => resolve.value?.(row.id, 'reopen')}
                              >
                                {t.value.reopen}
                              </button>
                            ) : null}
                            {resolve.value && row.status !== 'reviewing' ? (
                              <button
                                className="site-btn sm"
                                disabled={busy.value}
                                onClick={() => resolve.value?.(row.id, 'review')}
                              >
                                {labels.value.reviewing}
                              </button>
                            ) : null}
                            {resolve.value && row.status !== 'resolved' ? (
                              <button
                                disabled={busy.value}
                                onClick={() => resolve.value?.(row.id)}
                                className={View.classes('site-btn sm', 'view-feedbackrecords')}
                              >
                                {s.value.resolveFeedback}
                              </button>
                            ) : null}
                            {remove.value ? (
                              <button
                                disabled={busy.value}
                                onClick={() =>
                                  remove.value?.('delete_feedback', row.id, row.title || date(row.createdAt))
                                }
                                className={View.classes('site-btn sm', 'view-feedbackrecords')}
                              >
                                {s.value.delete}
                              </button>
                            ) : null}
                          </div>
                        </article>
                      }
                    </View.Fragment>
                  ),
                )
              ) : (
                <div className={View.classes('site-empty', 'view-feedbackrecords')}>{s.value.noData}</div>
              )}
            </div>
            {pagination(offset.value, records.value.length, (value) => (feedPage.value = value))}
          </section>
          <section className={View.classes('site-section', 'view-feedbackrecords')}>
            <div className={View.classes('site-row heading', 'view-feedbackrecords')}>
              <h2 className="view-feedbackrecords">
                {s.value.surveyTab}
                {' ('}
                {surveys.value.length}
                {')'}
              </h2>
              {surveys.value.length ? (
                <button onClick={exportSurveys} className={View.classes('site-btn sm', 'view-feedbackrecords')}>
                  {labels.value.export}
                </button>
              ) : null}
            </div>
            {resolve.value && surveys.value.length ? (
              <div className="site-panel">
                <h3>{t.value.summary}</h3>
                {summary.value.map((row) => (
                  <div key={row.key} style={{ marginBottom: 10 }}>
                    <strong>
                      {labels.value[row.key]} · {labels.value.mean} {row.mean} · n={row.total}
                    </strong>
                    <div className="site-row">
                      {row.counts.map((n, i) => (
                        <span key={i}>
                          {i + 1} ★ <progress max={row.total || 1} value={n} style={{ width: 60 }} /> {n}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
                <SurveyActions
                  report={[
                    t.value.summary + ' · ' + surveys.value.length,
                    ...summary.value.map(
                      (row) =>
                        labels.value[row.key] +
                        ' · ' +
                        labels.value.mean +
                        ' ' +
                        row.mean +
                        ' · n=' +
                        row.total +
                        '\n' +
                        row.counts.map((n, i) => i + 1 + ' ★  ' + n).join('     '),
                    ),
                  ]}
                />
              </div>
            ) : null}
            <div className={View.classes('site-list', 'view-feedbackrecords')}>
              {View.items(surveys.value.slice(surveyOffset.value * limit, (surveyOffset.value + 1) * limit)).length ? (
                View.items(surveys.value.slice(surveyOffset.value * limit, (surveyOffset.value + 1) * limit)).map(
                  (row, __index) => (
                    <View.Fragment key={View.keyFor(row.id)}>
                      {
                        <details className={View.classes('site-panel', 'view-feedbackrecords')}>
                          <summary className="view-feedbackrecords">
                            {View.items(basicRatings).map((key, __index) => (
                              <View.Fragment key={View.keyFor(__index)}>
                                {
                                  <>
                                    {row[key] > 0 ? (
                                      <span className="view-feedbackrecords">
                                        {labels.value[key]} {row[key]}
                                        {'/5'}
                                      </span>
                                    ) : null}
                                  </>
                                }
                              </View.Fragment>
                            ))}
                            {row.ratings?.recommend && !row.overall ? (
                              <span className="view-feedbackrecords">
                                {labels.value.recommend} {row.ratings.recommend}
                                {'/5'}
                              </span>
                            ) : null}
                            <span className={View.classes('site-note', 'view-feedbackrecords')}>
                              {date(row.createdAt)}
                            </span>
                          </summary>
                          {View.items(prepOptions).map((key, __index) => (
                            <View.Fragment key={View.keyFor(__index)}>
                              {
                                <>
                                  {key === row.prepDuration ? (
                                    <p className="view-feedbackrecords">
                                      {labels.value.prepDuration}
                                      {' · '}
                                      {labels.value[key]}
                                    </p>
                                  ) : null}
                                </>
                              }
                            </View.Fragment>
                          ))}
                          {row.prepDuration && !prepOptions.some((key) => key === row.prepDuration) ? (
                            <p className="view-feedbackrecords">
                              {labels.value.prepDuration}
                              {' · '}
                              {row.prepDuration}
                            </p>
                          ) : null}
                          {row.targetBand ? (
                            <p className="view-feedbackrecords">
                              {labels.value.targetBand}
                              {' · '}
                              {row.targetBand}
                            </p>
                          ) : null}
                          {View.items(ratingKeys).map((key, __index) => (
                            <View.Fragment key={View.keyFor(__index)}>
                              {
                                <>
                                  {row.ratings?.[key] ? (
                                    <p className="view-feedbackrecords">
                                      {labels.value[key]}
                                      {' · '}
                                      {row.ratings[key]}
                                      {'/5'}
                                    </p>
                                  ) : null}
                                </>
                              }
                            </View.Fragment>
                          ))}
                          {row.mostUseful ? (
                            <p className="view-feedbackrecords">
                              {labels.value.mostUseful}
                              {' · '}
                              {row.mostUseful}
                            </p>
                          ) : null}
                          {row.improvements ? (
                            <p className="view-feedbackrecords">
                              {labels.value.improvements}
                              {' · '}
                              {row.improvements}
                            </p>
                          ) : null}
                          <p className="view-feedbackrecords">
                            {s.value.surveyComment}
                            {' · '}
                            {row.comment || '—'}
                          </p>
                          <SurveyActions row={row} />
                          {remove.value && !row.id.startsWith('legacy-') ? (
                            <button
                              disabled={busy.value}
                              onClick={() => remove.value?.('delete_survey', row.id, date(row.createdAt))}
                              className={View.classes('site-btn sm', 'view-feedbackrecords')}
                            >
                              {s.value.delete}
                            </button>
                          ) : null}
                        </details>
                      }
                    </View.Fragment>
                  ),
                )
              ) : (
                <div className={View.classes('site-empty', 'view-feedbackrecords')}>{s.value.noData}</div>
              )}
            </div>
            {pagination(surveyOffset.value, surveys.value.length, (value) => (surveyPage.value = value))}
          </section>
        </>
      );
    })();
});
export default FeedbackRecords;
