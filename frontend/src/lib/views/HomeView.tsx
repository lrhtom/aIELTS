import * as View from '../react/view';
import { onMount } from '../react/view';
import { t, localeStore } from '../i18n';
import { teacherText } from '../i18n/teacher';
import { skills } from './teacher/study';
import { links } from './teacher/navigation';
import { Headphones, Mic, BookOpen, PenLine, ArrowUpRight } from 'lucide-react';
import { formatNumber, formatPercent } from '../format';
import { apiClient, ApiClientError } from '../api';
import type { ApiClient, StatsSummary, Deck, DeckQueueCount } from '../api';
import Skeleton from '../components/ui/Skeleton';
import Button from '../components/ui/Button';
import Badge from '../components/ui/Badge';
import Page from '../components/ui/Page';
import PageHeader from '../components/ui/PageHeader';
import HelpTip from '../components/ui/HelpTip';
import DeckProgressBar from '../components/DeckProgressBar';
import { listClasses } from '../components/ui/variants';
import { cn } from '../components/ui/utils';
import {
  ArrowRight,
  CalendarClock,
  CheckCheck,
  CircleCheck,
  CirclePause,
  Layers,
  Play,
  RefreshCw,
  Target,
} from 'lucide-react';
import EmptyState from '../components/ui/EmptyState';

interface Props {
  client?: ApiClient;
  initialSummary?: StatsSummary | null;
  initialDecks?: Deck[];
  initialLoading?: boolean;
  initialError?: ApiClientError | Error | null;
}
type ViewProps = Props;
const HomeView = View.component<ViewProps>(function HomeView(__input) {
  const practiceIcons = { listening: Headphones, speaking: Mic, reading: BookOpen, writing: PenLine };
  const client = View.prop(__input, 'client', () => apiClient);
  const initialSummary = View.prop(__input, 'initialSummary', () => null);
  const initialDecks = View.prop(__input, 'initialDecks', () => []);
  const initialLoading = View.prop(__input, 'initialLoading', () => true);
  const initialError = View.prop(__input, 'initialError', () => null);

  const loading = View.state(initialLoading.value);

  const error = View.state<ApiClientError | Error | null>(initialError.value);

  const summary = View.state<StatsSummary | null>(initialSummary.value);

  const decks = View.state<Deck[]>(initialDecks.value);

  // How many new cards/reviews each deck can still do today; empty when unavailable, in which case the list only shows names.
  const queueCounts = View.state<Record<string, DeckQueueCount>>({});

  // The home list shows what the default review queue draws on, so the decks the user paused stay on the deck list page only.
  const activeDecks = View.editable(() => decks.value.filter((deck) => !deck.paused));

  // A count above zero is today's work and reads in the foreground colour; a zero fades to grey.
  function countClass(count: number): string {
    return count > 0 ? 'font-medium text-foreground' : 'text-muted-foreground';
  }

  /**
   * Load the data the home page needs: fetch the stats summary and the deck list concurrently
   * API contract and metric definitions (Gap notes):
   * 1. GET /api/v1/decks only provides deck configuration (new_per_day, reviews_per_day); the per-deck count of cards still available today
   *    comes from GET /api/v1/decks/queue-counts (getDeckQueueCounts), which is supplementary and may fail without failing the page;
   * 2. GET /api/v1/stats/summary provides the whole-library aggregates due, new_available, new_today, new_total, reviews_today, reviews_total, retention (plus its denominator
   *    retention_total / numerator retention_passed), decks, notes, cards and the consecutive check-in streak (streak).
   * This view strictly follows the principle of data truthfulness: it only shows the metrics the API actually provides, and never fabricates
   * or invents today's remaining card count or streak on the frontend.
   */
  async function loadHomeData(): Promise<void> {
    loading.value = true;
    error.value = null;
    try {
      const [statsRes, decksRes, countsRes] = await Promise.all([
        client.value.getStatsSummary(),
        client.value.getDecks(),
        // Queue counts are just supplementary numbers on the list; a failure should not make the whole home page error out.
        client.value.getDeckQueueCounts().catch(() => null),
      ]);
      summary.value = statsRes;
      decks.value = decksRes.decks;
      queueCounts.value = Object.fromEntries((countsRes?.decks ?? []).map((count) => [count.deck_id, count]));
    } catch (err) {
      error.value = err instanceof Error ? err : new Error(String(err));
    } finally {
      loading.value = false;
    }
  }

  onMount(() => {
    if (initialSummary.value === null && initialDecks.value.length === 0 && initialError.value === null) {
      loadHomeData();
    }
  });
  return () => {
    const visibleSummary = summary.value;
    return (
      <>
        {
          <title>
            {View.text(
              <>
                {teacherText.value.brand}
                {' · '}
                {t.value('home.title')}
              </>,
            )}
          </title>
        }
        <Page
          children={() => (
            <>
              <nav aria-label={teacherText.value.practice} className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {View.items(skills).map((skill, __index) => (
                  <View.Fragment key={View.keyFor(__index)}>
                    {(() => {
                      const Icon = practiceIcons[skill];
                      return (
                        <a
                          href={links[skill]}
                          className="flex items-center gap-3 rounded-xl border border-border bg-background p-4 transition-colors hover:bg-brand-soft"
                        >
                          <Icon className="size-5 text-brand" />
                          <span className="font-medium">{teacherText.value[skill]}</span>
                          <ArrowUpRight className="ml-auto size-4 text-muted-foreground" />
                        </a>
                      );
                    })()}
                  </View.Fragment>
                ))}
              </nav>
              {loading.value ? (
                <Skeleton testId="home-loading" label={t.value('home.loading')} />
              ) : (
                <>
                  {error.value ? (
                    <div
                      data-testid={
                        error.value instanceof ApiClientError && error.value.isUnauthorized
                          ? 'home-unauthorized'
                          : 'home-failed'
                      }
                      className="py-16 text-center"
                    >
                      <p className="text-base font-medium text-foreground">
                        {error.value instanceof ApiClientError && error.value.isUnauthorized ? (
                          <>{t.value('home.unauthorized')}</>
                        ) : (
                          <>{t.value('home.failed')}</>
                        )}
                      </p>
                      <div className="mt-4">
                        <Button
                          href="/teacher"
                          variant="primary"
                          size="lg"
                          children={() => teacherText.value.teacher}
                        />
                        <Button
                          testId="home-retry"
                          type="button"
                          onclick={loadHomeData}
                          variant="outline"
                          size="lg"
                          children={() => (
                            <>
                              <RefreshCw aria-hidden="true" className="size-4" />
                              <span>{t.value('home.retry')}</span>
                            </>
                          )}
                        />
                      </div>
                    </div>
                  ) : (
                    <>
                      {visibleSummary ? (
                        <div data-testid="home-data">
                          <PageHeader
                            title={t.value('home.title')}
                            actions={() => (
                              <>
                                <Button
                                  href="/teacher"
                                  variant="outline"
                                  size="lg"
                                  children={() => teacherText.value.teacher}
                                />
                                {visibleSummary && visibleSummary.due + visibleSummary.new_available > 0 ? (
                                  <Button
                                    href="/review"
                                    testId="home-start-review"
                                    variant="primary"
                                    size="lg"
                                    children={() => (
                                      <>
                                        <Play aria-hidden="true" className="size-4" />
                                        <span>{t.value('home.start_review')}</span>
                                        <span className="rounded bg-primary-foreground/15 px-1.5 text-xs tabular-nums">
                                          {formatNumber(
                                            visibleSummary.due + visibleSummary.new_available,
                                            localeStore.value,
                                          )}
                                        </span>
                                      </>
                                    )}
                                  />
                                ) : (
                                  <Badge
                                    variant="success"
                                    class="px-2.5 py-1"
                                    children={() => (
                                      <>
                                        <CircleCheck aria-hidden="true" className="size-3.5" />
                                        {t.value('home.all_caught_up')}
                                      </>
                                    )}
                                  />
                                )}
                              </>
                            )}
                          />{' '}
                          <dl
                            data-testid="home-summary"
                            className="grid grid-cols-2 border-y border-border sm:grid-cols-3 lg:grid-cols-6"
                          >
                            <div className="border-border px-4 py-4 text-center max-sm:border-b max-sm:border-r sm:border-r">
                              <dt className="flex items-center justify-center gap-0.5 text-xs text-muted-foreground">
                                {t.value('home.new_available')}{' '}
                                <HelpTip
                                  testId="home-new-available-help"
                                  label={t.value('home.new_available')}
                                  text={t.value('help.home.new_available')}
                                />
                              </dt>
                              <dd
                                data-testid="home-new-available"
                                className="mt-1 text-2xl font-semibold tabular-nums text-foreground"
                              >
                                {formatNumber(visibleSummary.new_available, localeStore.value)}
                              </dd>
                            </div>
                            <div className="border-border px-4 py-4 text-center max-sm:border-b sm:border-r">
                              <dt className="flex items-center justify-center gap-0.5 text-xs text-muted-foreground">
                                {t.value('home.new_today')}{' '}
                                <HelpTip
                                  testId="home-new-today-help"
                                  label={t.value('home.new_today')}
                                  text={t.value('help.home.new_today')}
                                />
                              </dt>
                              <dd
                                data-testid="home-new-today"
                                className="mt-1 text-2xl font-semibold tabular-nums text-foreground"
                              >
                                {formatNumber(visibleSummary.new_today, localeStore.value)}
                              </dd>
                            </div>
                            <div className="border-border px-4 py-4 text-center max-sm:border-b max-sm:border-r sm:border-r">
                              <dt className="flex items-center justify-center gap-0.5 text-xs text-muted-foreground">
                                <CalendarClock aria-hidden="true" className="mr-0.5 size-3.5" />{' '}
                                {t.value('home.due_count')}{' '}
                                <HelpTip
                                  testId="home-due-help"
                                  label={t.value('home.due_count')}
                                  text={t.value('help.home.due')}
                                />
                              </dt>
                              <dd
                                data-testid="home-due-count"
                                className="mt-1 text-2xl font-semibold tabular-nums text-foreground"
                              >
                                {formatNumber(visibleSummary.due, localeStore.value)}
                              </dd>
                            </div>
                            <div className="border-border px-4 py-4 text-center max-sm:border-b sm:border-r">
                              <dt className="flex items-center justify-center gap-0.5 text-xs text-muted-foreground">
                                <CheckCheck aria-hidden="true" className="mr-0.5 size-3.5" />{' '}
                                {t.value('home.reviews_today')}{' '}
                                <HelpTip
                                  testId="home-reviews-today-help"
                                  label={t.value('home.reviews_today')}
                                  text={t.value('help.home.reviews_today')}
                                />
                              </dt>
                              <dd
                                data-testid="home-reviews-today"
                                className="mt-1 text-2xl font-semibold tabular-nums text-foreground"
                              >
                                {formatNumber(visibleSummary.reviews_today, localeStore.value)}
                              </dd>
                            </div>
                            <div className="border-border px-4 py-4 text-center max-sm:border-r sm:border-r">
                              <dt className="flex items-center justify-center gap-0.5 text-xs text-muted-foreground">
                                <Target aria-hidden="true" className="mr-0.5 size-3.5" /> {t.value('home.retention')}{' '}
                                <HelpTip
                                  testId="home-retention-help"
                                  label={t.value('home.retention')}
                                  text={t.value('help.retention')}
                                />
                              </dt>{' '}
                              <dd
                                data-testid="home-retention"
                                className="mt-1 text-2xl font-semibold tabular-nums text-foreground"
                              >
                                {visibleSummary.retention_total > 0
                                  ? formatPercent(visibleSummary.retention, localeStore.value)
                                  : t.value('stats.retention_na')}
                              </dd>
                            </div>
                            <div className="px-4 py-4 text-center">
                              <dt className="flex items-center justify-center gap-0.5 text-xs text-muted-foreground">
                                <Layers aria-hidden="true" className="mr-0.5 size-3.5" />{' '}
                                {t.value('stats.metric_decks')}
                              </dt>
                              <dd
                                data-testid="home-decks-count"
                                className="mt-1 text-2xl font-semibold tabular-nums text-foreground"
                              >
                                {formatNumber(visibleSummary.decks, localeStore.value)}
                              </dd>
                            </div>
                          </dl>
                          <section className="mt-10">
                            <div className="mb-3 flex items-center justify-between">
                              <h2 className="text-base font-semibold text-foreground">{t.value('home.decks_title')}</h2>
                              <a
                                href="/decks"
                                className="inline-flex items-center gap-0.5 text-[13px] text-muted-foreground transition-colors hover:text-foreground"
                              >
                                <span>{t.value('home.view_all_decks')}</span>
                                <ArrowRight aria-hidden="true" className="size-3.5" />
                              </a>
                            </div>
                            {activeDecks.value.length === 0 ? (
                              <EmptyState
                                testId="home-empty-decks"
                                icon={decks.value.length === 0 ? Layers : CirclePause}
                                text={t.value(decks.value.length === 0 ? 'home.no_decks' : 'home.all_paused')}
                                class="py-10"
                              />
                            ) : (
                              <>
                                {' '}
                                <div
                                  data-testid="home-decks-list"
                                  className={cn(
                                    listClasses.root,
                                    'grid grid-cols-[auto_auto_minmax(0,1fr)] sm:grid-cols-[minmax(0,1fr)_auto_auto_auto]',
                                  )}
                                >
                                  <div
                                    className={cn(
                                      listClasses.header,
                                      'hidden sm:col-span-full sm:grid sm:grid-cols-subgrid sm:gap-x-8',
                                    )}
                                  >
                                    <span>{t.value('list.col.name')}</span>
                                    <span className="text-right">{t.value('home.col.new')}</span>
                                    <span className="text-right">{t.value('home.col.review')}</span>
                                    <span title={t.value('decks.progress_hint')}>{t.value('list.col.progress')}</span>
                                  </div>
                                  {View.items(activeDecks.value).map((deck, __index) => (
                                    <View.Fragment key={View.keyFor(deck.id)}>
                                      {(() => {
                                        const counts = queueCounts.value[deck.id];
                                        return (
                                          <a
                                            href={['/review?deck=', encodeURIComponent(deck.id)].join('')}
                                            data-testid={`home-deck-row-${deck.id}`}
                                            className={cn(
                                              listClasses.row,
                                              'col-span-full grid grid-cols-subgrid gap-x-5 gap-y-1.5 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:gap-x-8',
                                            )}
                                          >
                                            <div className="col-span-full flex min-w-0 flex-col sm:col-span-1">
                                              <span className="truncate font-medium text-foreground">{deck.name}</span>
                                              {deck.description_text ? (
                                                <span className="truncate text-[13px] text-muted-foreground">
                                                  {deck.description_text}
                                                </span>
                                              ) : null}
                                            </div>
                                            {counts ? (
                                              <>
                                                {' '}
                                                <div data-testid={`home-deck-stats-${deck.id}`} className="contents">
                                                  <span
                                                    data-testid={`home-deck-new-${deck.id}`}
                                                    className={[
                                                      'text-[13px] tabular-nums sm:text-right ',
                                                      countClass(counts.new_count),
                                                    ].join('')}
                                                  >
                                                    <span className="font-normal text-muted-foreground sm:hidden">
                                                      {t.value('home.col.new')}
                                                    </span>{' '}
                                                    {formatNumber(counts.new_count, localeStore.value)}
                                                  </span>
                                                  <span
                                                    data-testid={`home-deck-review-${deck.id}`}
                                                    className={[
                                                      'text-[13px] tabular-nums sm:text-right ',
                                                      countClass(counts.review_count),
                                                    ].join('')}
                                                  >
                                                    <span className="font-normal text-muted-foreground sm:hidden">
                                                      {t.value('home.col.review')}
                                                    </span>{' '}
                                                    {formatNumber(counts.review_count, localeStore.value)}
                                                  </span>
                                                  <span className="flex items-center gap-2">
                                                    <DeckProgressBar
                                                      studied={counts.studied_count}
                                                      remaining={counts.remaining_count}
                                                      testId={`home-deck-progress-${deck.id}`}
                                                      class="w-20 sm:w-24"
                                                    />
                                                    <span className="text-xs tabular-nums text-muted-foreground sm:hidden">
                                                      {t.value('deck_progress.value', {
                                                        studied: counts.studied_count,
                                                        total: counts.studied_count + counts.remaining_count,
                                                      })}
                                                    </span>
                                                  </span>
                                                </div>
                                              </>
                                            ) : null}
                                          </a>
                                        );
                                      })()}
                                    </View.Fragment>
                                  ))}
                                </div>
                              </>
                            )}
                          </section>
                        </div>
                      ) : null}
                    </>
                  )}
                </>
              )}
            </>
          )}
        />
      </>
    );
  };
});
export default HomeView;
