import * as View from '../react/view';
import LearningCurveChart from '../components/LearningCurveChart';
import Page from '../components/ui/Page';
import PageHeader from '../components/ui/PageHeader';
import { ChartColumn, RefreshCw } from 'lucide-react';
import { onMount } from '../react/view';
import { t, localeStore } from '../i18n';
import { formatNumber, formatPercent } from '../format';
import { apiClient, ApiClientError } from '../api';
import type { ApiClient, StatsDetail } from '../api';
import Skeleton from '../components/ui/Skeleton';
import Button from '../components/ui/Button';
import HelpTip from '../components/ui/HelpTip';
import EmptyState from '../components/ui/EmptyState';

interface Props {
  client?: ApiClient;
  initialDetail?: StatsDetail | null;
  initialLoading?: boolean;
  initialError?: ApiClientError | Error | null;
}
type ViewProps = Props;
const StatsView = View.component<ViewProps>(function StatsView(__input) {
  const client = View.prop(__input, 'client', () => apiClient);
  const initialDetail = View.prop(__input, 'initialDetail', () => null);
  const initialLoading = View.prop(__input, 'initialLoading', () => true);
  const initialError = View.prop(__input, 'initialError', () => null);

  const loading = View.state(initialLoading.value);

  const error = View.state<ApiClientError | Error | null>(initialError.value);

  const detail = View.state<StatsDetail | null>(initialDetail.value);

  /** Retention rate of a table row: when the denominator (due review count) is 0 there is no readable ratio, so "no data" is shown instead of 0.0%. */
  function rowRetention(rate: number, total: number): string {
    return total > 0 ? formatPercent(rate, localeStore.value) : t.value('stats.retention_na');
  }

  /** The learning curve and the bars share one maximum baseline, so bar lengths can be compared with each other directly. */
  function maxOf(values: number[]): number {
    return values.reduce((max, v) => Math.max(max, v), 0);
  }

  /** Bar width: the percentage of value/max; returns 0 when value or max is non-positive (no bar is drawn for that row). */
  function barWidth(value: number, max: number): number {
    if (value <= 0 || max <= 0) return 0;
    return Math.min(100, (value / max) * 100);
  }

  /** Ratio bar width: a 0–1 ratio is converted straight into a percentage. */
  function percentWidth(rate: number): number {
    if (rate <= 0) return 0;
    return Math.min(100, rate * 100);
  }

  function round1(v: number): number {
    return Math.round(v * 10) / 10;
  }

  /** Whole numbers drop the .0, consistent with SSR's decimalText. */
  function decimalText(v: number): string {
    return Number.isInteger(v) ? String(v) : v.toFixed(1);
  }

  /**
   * Elapsed time is shown by magnitude (same criterion as elapsedLabel in internal/web/elapsed.go):
   * < 1 second in milliseconds, < 1 minute in seconds (one decimal), < 1 hour in minutes (one decimal), longer as "N hours M minutes".
   */
  function formatDuration(ms: number): string {
    const value = ms < 0 ? 0 : ms;
    if (value < 1000) {
      return t.value('stats.duration.milliseconds', { value: String(value) });
    }
    const secs = round1(value / 1000);
    if (secs < 60) {
      return t.value('stats.duration.seconds', { value: decimalText(secs) });
    }
    const mins = round1(value / 60000);
    if (mins < 60) {
      return t.value('stats.duration.minutes', { value: decimalText(mins) });
    }
    const total = Math.round(round1(value / 60000));
    const hours = Math.floor(total / 60);
    const rest = total % 60;
    if (rest === 0) {
      return t.value('stats.duration.hours', { hours: String(hours) });
    }
    return t.value('stats.duration.hours_minutes', { hours: String(hours), minutes: String(rest) });
  }

  /** Stability bucket label mapped to a language pack key; an unknown label falls back to "overall", so no bare identifier appears. */
  function retentionBucketKey(label: string): string {
    switch (label) {
      case '<1d':
        return 'stats.retention.bucket.lt1';
      case '1-7d':
        return 'stats.retention.bucket.d1_7';
      case '7-30d':
        return 'stats.retention.bucket.d7_30';
      case '30-90d':
        return 'stats.retention.bucket.d30_90';
      case '90-180d':
        return 'stats.retention.bucket.d90_180';
      case '180-365d':
        return 'stats.retention.bucket.d180_365';
      case '365d+':
        return 'stats.retention.bucket.d365plus';
      default:
        return 'stats.retention.overall';
    }
  }

  /** Grading source mapped to a language pack key; an unknown source shows "other". */
  function gradeSourceKey(source: string): string {
    switch (source) {
      case 'self':
        return 'stats.grade.self';
      case 'typed':
        return 'stats.grade.typed';
      case 'llm':
        return 'stats.grade.llm';
      default:
        return 'stats.grade.other';
    }
  }

  /**
   * Load the current user's stats detail (GET /api/v1/stats/detail).
   * The metric definitions share their source with the SSR stats page (internal/web/stats_api.go); this page only does localization and bar widths,
   * it never aggregates on its own and never invents any bucket or chart data.
   */
  async function fetchStats(): Promise<void> {
    loading.value = true;
    error.value = null;
    try {
      detail.value = await client.value.getStatsDetail();
    } catch (err) {
      error.value = err instanceof Error ? err : new Error(String(err));
    } finally {
      loading.value = false;
    }
  }

  onMount(() => {
    if (initialDetail.value === null && initialError.value === null) {
      fetchStats();
    }
  });

  const dueMax = View.computed(() =>
    detail.value
      ? maxOf([
          detail.value.due.today,
          detail.value.due.tomorrow,
          detail.value.due.within_7_days,
          detail.value.due.within_30_days,
          detail.value.due.later,
          detail.value.due.new,
        ])
      : 0,
  );
  const gradeMax = View.computed(() => (detail.value ? maxOf(detail.value.grades.map((g) => g.count)) : 0));
  return () => (
    <Page
      children={() => (
        <>
          <PageHeader
            title={t.value('stats.title')}
            actions={() => (
              <>
                {!loading.value && !error.value && detail.value && !detail.value.empty ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    label={t.value('stats.retry')}
                    title={t.value('stats.retry')}
                    onclick={fetchStats}
                    children={() => <RefreshCw aria-hidden="true" className="size-4" />}
                  />
                ) : null}
              </>
            )}
          />
          {loading.value ? (
            <Skeleton testId="stats-loading" label={t.value('stats.loading')} />
          ) : (
            <>
              {error.value ? (
                <div
                  data-testid={
                    error.value instanceof ApiClientError && error.value.isUnauthorized
                      ? 'stats-unauthorized'
                      : 'stats-failed'
                  }
                  className="py-16 text-center"
                >
                  <p className="text-base font-medium text-foreground">
                    {error.value instanceof ApiClientError && error.value.isUnauthorized ? (
                      <>{t.value('stats.unauthorized')}</>
                    ) : (
                      <>{t.value('stats.failed')}</>
                    )}
                  </p>
                  <Button
                    testId="stats-retry"
                    type="button"
                    onclick={fetchStats}
                    variant="outline"
                    size="lg"
                    class="mt-4"
                    children={() => (
                      <>
                        <RefreshCw aria-hidden="true" className="size-4" />
                        <span>{t.value('stats.retry')}</span>
                      </>
                    )}
                  />
                </div>
              ) : (
                <>
                  {detail.value && detail.value.empty ? (
                    <EmptyState testId="stats-empty" icon={ChartColumn} text={t.value('stats.empty')} />
                  ) : (
                    <>
                      {detail.value ? (
                        <div data-testid="stats-data" className="divide-y divide-border">
                          {' '}
                          <div className="grid grid-cols-2 pb-8 sm:grid-cols-5 sm:divide-x sm:divide-border">
                            <div data-testid="stats-volume" className="contents">
                              {View.items([
                                { key: 'stats.volume.today', value: detail.value.volume.today },
                                { key: 'stats.volume.last7', value: detail.value.volume.last_7_days },
                                { key: 'stats.volume.last30', value: detail.value.volume.last_30_days },
                              ]).map((row, i) => (
                                <View.Fragment key={View.keyFor(i)}>
                                  {
                                    <dl className="px-4 py-2 first:pl-0">
                                      <dt className="flex items-center gap-0.5 text-xs text-muted-foreground">
                                        {t.value('stats.volume.heading')}
                                        {' · '}
                                        {t.value(row.key)}{' '}
                                        {i === 0 ? (
                                          <HelpTip
                                            testId="stats-volume-help"
                                            label={t.value('stats.volume.heading')}
                                            text={t.value('help.stats.volume')}
                                          />
                                        ) : null}
                                      </dt>
                                      <dd className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
                                        {t.value('stats.volume.value', {
                                          count: formatNumber(row.value, localeStore.value),
                                        })}
                                      </dd>
                                    </dl>
                                  }
                                </View.Fragment>
                              ))}
                            </div>
                            <div data-testid="stats-streak" className="contents">
                              <dl className="px-4 py-2">
                                <dt className="flex items-center gap-0.5 text-xs text-muted-foreground">
                                  {t.value('stats.streak.current_label')}{' '}
                                  <HelpTip
                                    testId="stats-streak-help"
                                    label={t.value('stats.streak.heading')}
                                    text={t.value('help.stats.streak')}
                                  />
                                </dt>
                                <dd
                                  data-testid="stats-streak-current"
                                  className="mt-1 text-2xl font-semibold tabular-nums text-foreground"
                                >
                                  {t.value('stats.streak.days', {
                                    days: formatNumber(detail.value.streak.current, localeStore.value),
                                    count: detail.value.streak.current,
                                  })}
                                </dd>
                              </dl>
                              <dl className="px-4 py-2">
                                <dt className="text-xs text-muted-foreground">
                                  {t.value('stats.streak.longest_label')}
                                </dt>
                                <dd
                                  data-testid="stats-streak-longest"
                                  className="mt-1 text-2xl font-semibold tabular-nums text-foreground"
                                >
                                  {t.value('stats.streak.days', {
                                    days: formatNumber(detail.value.streak.longest, localeStore.value),
                                    count: detail.value.streak.longest,
                                  })}
                                </dd>
                              </dl>
                            </div>
                          </div>{' '}
                          <section data-testid="stats-curve" className="py-8">
                            <div className="flex items-center gap-1">
                              <h2 className="text-sm font-semibold text-foreground">
                                {t.value('stats.curve.heading')}
                              </h2>
                              <HelpTip
                                testId="stats-curve-help"
                                label={t.value('stats.curve.heading')}
                                text={t.value('help.stats.curve')}
                              />
                            </div>
                            <p className="mt-0.5 text-xs text-muted-foreground">{t.value('stats.curve.intro')}</p>
                            <div className="mt-4">
                              {detail.value.curve.length === 0 ? (
                                <p className="text-xs text-muted-foreground">{t.value('stats.curve.empty')}</p>
                              ) : (
                                <LearningCurveChart
                                  points={detail.value.curve}
                                  from={detail.value.curve_from}
                                  to={detail.value.curve_to}
                                />
                              )}
                            </div>
                          </section>{' '}
                          <div className="grid gap-y-8 py-8 lg:grid-cols-2 lg:gap-x-12">
                            <section data-testid="stats-due">
                              <div className="flex items-center gap-1">
                                <h2 className="text-sm font-semibold text-foreground">
                                  {t.value('stats.due.heading')}
                                </h2>
                                <HelpTip
                                  testId="stats-due-help"
                                  label={t.value('stats.due.heading')}
                                  text={t.value('help.stats.due')}
                                />
                              </div>
                              <ul className="mt-4 space-y-3">
                                {View.items([
                                  { key: 'stats.due.today', value: detail.value.due.today },
                                  { key: 'stats.due.tomorrow', value: detail.value.due.tomorrow },
                                  { key: 'stats.due.within7', value: detail.value.due.within_7_days },
                                  { key: 'stats.due.within30', value: detail.value.due.within_30_days },
                                  { key: 'stats.due.later', value: detail.value.due.later },
                                  { key: 'stats.due.new', value: detail.value.due.new },
                                ]).map((row, __index) => (
                                  <View.Fragment key={View.keyFor(__index)}>
                                    {
                                      <li>
                                        <div className="flex items-center justify-between text-[13px]">
                                          <span className="text-muted-foreground">{t.value(row.key)}</span>
                                          <span className="font-medium tabular-nums text-foreground">
                                            {t.value('stats.due.value', {
                                              count: formatNumber(row.value, localeStore.value),
                                            })}
                                          </span>
                                        </div>
                                        {barWidth(row.value, dueMax.value) > 0 ? (
                                          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                                            <div
                                              className="h-full rounded-full bg-brand"
                                              style={{
                                                ...View.style(
                                                  ['width: ', barWidth(row.value, dueMax.value), '%'].join(''),
                                                ),
                                              }}
                                            />
                                          </div>
                                        ) : null}
                                      </li>
                                    }
                                  </View.Fragment>
                                ))}
                              </ul>
                            </section>
                            <section data-testid="stats-retention">
                              <div className="flex items-center gap-1">
                                <h2 className="text-sm font-semibold text-foreground">
                                  {t.value('stats.retention.heading')}
                                </h2>
                                <HelpTip
                                  testId="stats-retention-help"
                                  label={t.value('stats.retention.heading')}
                                  text={t.value('help.retention')}
                                />
                              </div>
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                {t.value('stats.retention.intro')}{' '}
                                <HelpTip
                                  testId="stats-retention-buckets-help"
                                  label={t.value('help.stats.retention_buckets_label')}
                                  text={t.value('help.stats.retention_buckets')}
                                />
                              </p>
                              <ul className="mt-4 space-y-3">
                                <li data-testid="stats-retention-overall">
                                  <div className="flex items-center justify-between text-[13px]">
                                    <span className="font-medium text-foreground">
                                      {t.value('stats.retention.overall')}
                                    </span>
                                    <span className="font-medium tabular-nums text-foreground">
                                      {t.value('stats.retention.rate', {
                                        rate: formatPercent(detail.value.retention.rate, localeStore.value),
                                        passed: detail.value.retention.passed,
                                        total: detail.value.retention.total,
                                      })}
                                    </span>
                                  </div>
                                  {percentWidth(detail.value.retention.rate) > 0 ? (
                                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                                      <div
                                        className="h-full rounded-full bg-brand"
                                        style={{
                                          ...View.style(
                                            ['width: ', percentWidth(detail.value.retention.rate), '%'].join(''),
                                          ),
                                        }}
                                      />
                                    </div>
                                  ) : null}
                                </li>
                                {View.items(detail.value.retention.buckets).map((bucket, __index) => (
                                  <View.Fragment key={View.keyFor(__index)}>
                                    {
                                      <li>
                                        <div className="flex items-center justify-between text-[13px]">
                                          <span className="text-muted-foreground">
                                            {t.value(retentionBucketKey(bucket.label))}
                                          </span>
                                          <span className="tabular-nums text-foreground">
                                            {t.value('stats.retention.rate', {
                                              rate: formatPercent(bucket.rate, localeStore.value),
                                              passed: bucket.passed,
                                              total: bucket.total,
                                            })}
                                          </span>
                                        </div>
                                        {percentWidth(bucket.rate) > 0 ? (
                                          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                                            <div
                                              className="h-full rounded-full bg-brand"
                                              style={{
                                                ...View.style(['width: ', percentWidth(bucket.rate), '%'].join('')),
                                              }}
                                            />
                                          </div>
                                        ) : null}
                                      </li>
                                    }
                                  </View.Fragment>
                                ))}
                              </ul>
                            </section>
                          </div>{' '}
                          <div className="grid gap-y-8 py-8 lg:grid-cols-2 lg:gap-x-12">
                            <section data-testid="stats-time">
                              <div className="flex items-center gap-1">
                                <h2 className="text-sm font-semibold text-foreground">
                                  {t.value('stats.time.heading')}
                                </h2>
                                <HelpTip
                                  testId="stats-time-help"
                                  label={t.value('stats.time.heading')}
                                  text={t.value('help.stats.time')}
                                />
                              </div>
                              <dl className="mt-4 space-y-2.5">
                                {View.items([
                                  {
                                    key: 'stats.time.total_label',
                                    value: formatDuration(detail.value.time_spent.total_ms),
                                  },
                                  {
                                    key: 'stats.time.avg_label',
                                    value: formatDuration(Math.trunc(detail.value.time_spent.avg_ms)),
                                  },
                                  {
                                    key: 'stats.time.median_label',
                                    value: formatDuration(detail.value.time_spent.median_ms),
                                  },
                                  {
                                    key: 'stats.time.count_label',
                                    value: t.value('stats.time.count', {
                                      count: formatNumber(detail.value.time_spent.count, localeStore.value),
                                    }),
                                  },
                                ]).map((row, __index) => (
                                  <View.Fragment key={View.keyFor(__index)}>
                                    {
                                      <div className="flex items-center justify-between text-[13px]">
                                        <dt className="text-muted-foreground">{t.value(row.key)}</dt>
                                        <dd className="font-medium tabular-nums text-foreground">{row.value}</dd>
                                      </div>
                                    }
                                  </View.Fragment>
                                ))}
                              </dl>
                            </section>
                            <section data-testid="stats-grade">
                              <div className="flex items-center gap-1">
                                <h2 className="text-sm font-semibold text-foreground">
                                  {t.value('stats.grade.heading')}
                                </h2>
                                <HelpTip
                                  testId="stats-grade-help"
                                  label={t.value('stats.grade.heading')}
                                  text={t.value('help.stats.grade')}
                                />
                              </div>
                              <ul className="mt-4 space-y-3">
                                {View.items(detail.value.grades).map((grade, __index) => (
                                  <View.Fragment key={View.keyFor(__index)}>
                                    {
                                      <li>
                                        <div className="flex items-center justify-between text-[13px]">
                                          <span className="text-muted-foreground">
                                            {t.value(gradeSourceKey(grade.source))}
                                          </span>
                                          <span className="font-medium tabular-nums text-foreground">
                                            {t.value('stats.grade.value', {
                                              count: formatNumber(grade.count, localeStore.value),
                                            })}
                                          </span>
                                        </div>
                                        {barWidth(grade.count, gradeMax.value) > 0 ? (
                                          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                                            <div
                                              className="h-full rounded-full bg-brand"
                                              style={{
                                                ...View.style(
                                                  ['width: ', barWidth(grade.count, gradeMax.value), '%'].join(''),
                                                ),
                                              }}
                                            />
                                          </div>
                                        ) : null}
                                      </li>
                                    }
                                  </View.Fragment>
                                ))}
                              </ul>
                            </section>
                          </div>{' '}
                          <div className="grid gap-y-8 pt-8 lg:grid-cols-2 lg:gap-x-12">
                            <section data-testid="stats-deck">
                              <h2 className="text-sm font-semibold text-foreground">{t.value('stats.deck.heading')}</h2>
                              {detail.value.decks.length === 0 ? (
                                <p className="mt-4 text-xs text-muted-foreground">{t.value('stats.deck.empty')}</p>
                              ) : (
                                <div className="mt-4 overflow-x-auto rounded-lg border border-border">
                                  <table className="w-full text-left text-[13px]">
                                    <thead className="border-b border-border bg-surface text-xs text-muted-foreground">
                                      <tr>
                                        <th className="px-4 py-2.5 font-medium">{t.value('stats.deck.col.name')}</th>
                                        {View.items([
                                          {
                                            key: 'stats.deck.col.review',
                                            help: 'help.stats.deck.review',
                                            id: 'review',
                                          },
                                          { key: 'stats.deck.col.new', help: 'help.stats.deck.new', id: 'new' },
                                          {
                                            key: 'stats.deck.col.reviews',
                                            help: 'help.stats.deck.reviews',
                                            id: 'reviews',
                                          },
                                          {
                                            key: 'stats.deck.col.retention',
                                            help: 'help.stats.deck.retention',
                                            id: 'retention',
                                          },
                                          {
                                            key: 'stats.deck.col.elapsed',
                                            help: 'help.stats.deck.elapsed',
                                            id: 'elapsed',
                                          },
                                        ]).map((col, __index) => (
                                          <View.Fragment key={View.keyFor(__index)}>
                                            {
                                              <th className="px-4 py-2.5 text-right font-medium">
                                                <span className="inline-flex items-center gap-0.5 whitespace-nowrap">
                                                  {t.value(col.key)}{' '}
                                                  <HelpTip
                                                    testId={['stats-deck-', col.id, '-help'].join('')}
                                                    label={t.value(col.key)}
                                                    text={t.value(col.help)}
                                                  />
                                                </span>
                                              </th>
                                            }
                                          </View.Fragment>
                                        ))}
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border">
                                      {View.items(detail.value.decks).map((deck, __index) => (
                                        <View.Fragment key={View.keyFor(__index)}>
                                          {
                                            <tr>
                                              <td className="px-4 py-2.5 font-medium text-foreground">{deck.name}</td>
                                              <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">
                                                {t.value('stats.due.value', {
                                                  count: formatNumber(deck.review, localeStore.value),
                                                })}
                                              </td>
                                              <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">
                                                {t.value('stats.due.value', {
                                                  count: formatNumber(deck.new, localeStore.value),
                                                })}
                                              </td>
                                              <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">
                                                {t.value('stats.volume.value', {
                                                  count: formatNumber(deck.reviews, localeStore.value),
                                                })}
                                              </td>
                                              <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">
                                                {rowRetention(deck.retention, deck.retention_total)}
                                              </td>
                                              <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">
                                                {formatDuration(deck.elapsed_ms)}
                                              </td>
                                            </tr>
                                          }
                                        </View.Fragment>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </section>
                            <section data-testid="stats-tag">
                              <div className="flex items-center gap-1">
                                <h2 className="text-sm font-semibold text-foreground">
                                  {t.value('stats.tag.heading')}
                                </h2>
                                <HelpTip
                                  testId="stats-tag-help"
                                  label={t.value('stats.tag.heading')}
                                  text={t.value('help.stats.tag')}
                                />
                              </div>{' '}
                              <p data-testid="stats-tag-scope" className="mt-0.5 text-xs text-muted-foreground">
                                {t.value('stats.tag.scope')}
                              </p>
                              {detail.value.tags.length === 0 ? (
                                <p className="mt-4 text-xs text-muted-foreground">{t.value('stats.tag.empty')}</p>
                              ) : (
                                <div className="mt-4 overflow-x-auto rounded-lg border border-border">
                                  <table className="w-full text-left text-[13px]">
                                    <thead className="border-b border-border bg-surface text-xs text-muted-foreground">
                                      <tr>
                                        <th className="px-4 py-2.5 font-medium">{t.value('stats.tag.col.tag')}</th>
                                        <th className="px-4 py-2.5 text-right font-medium">
                                          {t.value('stats.tag.col.reviews')}
                                        </th>
                                        <th className="px-4 py-2.5 text-right font-medium">
                                          <span className="inline-flex items-center gap-0.5 whitespace-nowrap">
                                            {t.value('stats.tag.col.retention')}{' '}
                                            <HelpTip
                                              testId="stats-tag-retention-help"
                                              label={t.value('stats.tag.col.retention')}
                                              text={t.value('help.stats.tag.retention')}
                                            />
                                          </span>
                                        </th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border">
                                      {View.items(detail.value.tags).map((tag, __index) => (
                                        <View.Fragment key={View.keyFor(__index)}>
                                          {
                                            <tr>
                                              <td className="px-4 py-2.5 font-medium text-foreground">{tag.tag}</td>
                                              <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">
                                                {t.value('stats.volume.value', {
                                                  count: formatNumber(tag.reviews, localeStore.value),
                                                })}
                                              </td>
                                              <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">
                                                {rowRetention(tag.retention, tag.retention_total)}
                                              </td>
                                            </tr>
                                          }
                                        </View.Fragment>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </section>
                          </div>
                        </div>
                      ) : null}
                    </>
                  )}
                </>
              )}
            </>
          )}
        </>
      )}
    />
  );
});
export default StatsView;
