import * as View from '../../react/view';
import './DashboardPage.css';
import { SyncMessage } from '../../components/site/PracticeInsights';
import { practiceResults, accountDate } from '../../site/platformStats';
import { authStore } from '../../auth';
import { updateWallet } from '../../site/backend';
import { localeStore } from '../../i18n';
import {
  ArrowRight,
  BookOpen,
  CalendarCheck2,
  Check,
  Clock3,
  GraduationCap,
  Headphones,
  Mic,
  PenLine,
  Plus,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react';
import { siteText as s } from '../../i18n/site';
import type { SitePage } from '../../site/navigation';
import {
  claimIdempotencyKey,
  computeCheckinBonus,
  computeStreak,
  daysUntilDate,
  todayIsoDate,
} from '../../site/storage';
import { isDueToday } from '../../site/fsrs';
import { skills, bankEntries, type Study } from '../teacher/study';
import type { ExtendedSiteState } from '../../site/types';
type ViewProps = {
  study: Study;
  ext: ExtendedSiteState;
  goto: (page: SitePage) => void;
  authenticated?: boolean;
};
const DashboardPage = View.component<ViewProps>(function DashboardPage(__input) {
  const failed = View.state(false);
  const study = View.prop(__input, 'study');
  const ext = View.prop(__input, 'ext');
  const goto = View.prop(__input, 'goto');
  const authenticated = View.prop(__input, 'authenticated', () => false);

  const shortcutLabel = View.state('');
  const shortcutHref = View.state('');
  const shortcutErr = View.state('');
  const checkinMsg = View.state('');

  const today = accountDate(new Date(), authStore.value.user?.timezone);
  const checkedSet = View.computed(() => new Set(ext.value.checkins.map((c) => c.date)));
  const alreadyCheckedIn = View.computed(() => checkedSet.value.has(today));
  const streak = View.computed(() => computeStreak(checkedSet.value, today));
  const countdown = View.computed(() => daysUntilDate(ext.value.goals.examDate));

  const dueCount = View.computed(() => {
    const planDue = ext.value.plans.reduce((sum, p) => sum + p.words.filter((w) => isDueToday(w.fsrs)).length, 0);
    const deckDue = ext.value.customDecks.reduce((sum, d) => sum + d.cards.filter((c) => isDueToday(c.fsrs)).length, 0);
    return planDue + deckDue;
  });

  const entries = View.computed(() => bankEntries(study.value));
  const completedCount = View.computed(() => practiceResults(study.value, ext.value).filter((e) => e.done).length);
  const activeDraftCount = View.computed(
    () =>
      entries.value.filter((e) => !e.attempt.feedback && Boolean(e.attempt.response.trim())).length +
      ext.value.writingDrafts.filter((d) => !d.feedback && Boolean(d.response.trim())).length,
  );

  const calendarDays = View.computed(() => {
    const list: {
      date: string;
      label: string;
      checked: boolean;
      makeup: boolean;
      secs: number;
    }[] = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const iso = todayIsoDate(d);
      const rec = ext.value.checkins.find((c) => c.date === iso);
      list.push({
        date: iso,
        label: `${d.getMonth() + 1}/${d.getDate()}`,
        checked: Boolean(rec),
        makeup: Boolean(rec?.makeup),
        secs: ext.value.dailyStudySeconds[iso] ?? 0,
      });
    }
    return list;
  });

  const skillMeta = [
    {
      key: 'listening' as const,
      icon: Headphones,
      target: () => ext.value.goals.targetListening,
    },
    {
      key: 'reading' as const,
      icon: BookOpen,
      target: () => ext.value.goals.targetReading,
    },
    {
      key: 'writing' as const,
      icon: PenLine,
      target: () => ext.value.goals.targetWriting,
    },
    {
      key: 'speaking' as const,
      icon: Mic,
      target: () => ext.value.goals.targetSpeaking,
    },
  ];

  async function doCheckin() {
    if (alreadyCheckedIn.value) return;
    if (authenticated.value) {
      failed.value = false;
      try {
        const difference = await updateWallet(ext.value, {
          action: 'checkin',
          date: today,
        });
        if (difference !== null) checkinMsg.value = '+' + difference.toLocaleString() + ' AT';
      } catch {
        failed.value = true;
      }
      return;
    }
    const key = `checkin:${today}`;
    if (!claimIdempotencyKey(ext.value, key)) return;
    const nextStreak = streak.value + 1;
    const bonus = computeCheckinBonus(nextStreak);
    ext.value.checkins.push({ date: today, makeup: false, bonus });
    if (nextStreak % 30 === 0) {
      const item = ext.value.backpack.find((b) => b.itemType === 'MAKEUP_CARD');
      if (item) item.count += 1;
      else ext.value.backpack.push({ itemType: 'MAKEUP_CARD', count: 1 });
    }
    ext.value.atBalance += bonus;
    ext.value.transactions.unshift({
      id: crypto.randomUUID(),
      createdAt: Date.now(),
      delta: bonus,
      currency: 'AT_COIN',
      reason: `Daily check-in (streak ${nextStreak})`,
      idempotencyKey: key,
      source: 'checkin',
    });
    checkinMsg.value = `+${bonus.toLocaleString()} AT`;
  }

  function addShortcut() {
    const label = shortcutLabel.value.trim();
    const href = shortcutHref.value.trim();
    if (!label || !/^\/(?![\/\\])/.test(href) || /[\u0000-\u001f]/.test(href)) {
      shortcutErr.value = s.value.invalidShortcut;
      return;
    }
    shortcutErr.value = '';
    ext.value.shortcuts.push({ id: crypto.randomUUID(), label, href });
    shortcutLabel.value = '';
    shortcutHref.value = '';
  }

  function targetLabel(skill: (typeof skills)[number]): string {
    return s.value[skill];
  }
  return () => (
    <section className={View.classes('site-page', 'view-dashboardpage')}>
      <div className={View.classes('site-head', 'view-dashboardpage')}>
        <div className="view-dashboardpage">
          <h1 className="view-dashboardpage">{s.value.dashboard}</h1>
          <p className="view-dashboardpage">
            <SyncMessage />
          </p>
        </div>
        <div className={View.classes('site-row', 'view-dashboardpage')}>
          <button
            disabled={alreadyCheckedIn.value}
            onClick={doCheckin}
            className={View.classes('site-btn primary', 'view-dashboardpage')}
          >
            {alreadyCheckedIn.value ? (
              <>
                <Check size={16} />
                {s.value.checkedIn}
              </>
            ) : (
              <>
                <CalendarCheck2 size={16} />
                {s.value.checkinNow}
              </>
            )}
          </button>
          <a href="/teacher" className={View.classes('site-btn', 'view-dashboardpage')}>
            <GraduationCap size={16} />
            {s.value.goTutor}
          </a>
        </div>
      </div>
      {failed.value ? (
        <div role="alert" className={View.classes('site-alert error', 'view-dashboardpage')}>
          {localeStore.value.startsWith('zh')
            ? '签到未确认，请刷新后重试。'
            : 'Check-in unconfirmed. Refresh and retry.'}
        </div>
      ) : null}
      {checkinMsg.value ? (
        <div role="status" className={View.classes('site-alert info', 'view-dashboardpage')}>
          {s.value.checkedIn}
          {' · '}
          {checkinMsg.value}
        </div>
      ) : null}
      <div className={View.classes('site-stat-bar', 'view-dashboardpage')}>
        <div className={View.classes('site-stat', 'view-dashboardpage')}>
          <span className="view-dashboardpage">{s.value.examCountdown}</span>
          <strong className="view-dashboardpage">
            {countdown.value === null ? (
              <>{' — '}</>
            ) : (
              <>
                {countdown.value < 0 ? (
                  <>{s.value.examPassed}</>
                ) : (
                  <>
                    {countdown.value}
                    {s.value.daysUnit}
                  </>
                )}
              </>
            )}
          </strong>
          <span className={View.classes('sub-hint', 'view-dashboardpage')}>
            {ext.value.goals.examDate || s.value.examNotSet}
          </span>
        </div>
        <div className={View.classes('site-stat', 'view-dashboardpage')}>
          <span className="view-dashboardpage">{s.value.targetOverall}</span>
          <strong className="view-dashboardpage">{ext.value.goals.targetOverall.toFixed(1)}</strong>
          <span className={View.classes('sub-hint', 'view-dashboardpage')}>
            {ext.value.goals.dailyMinutes}
            {' min / day'}
          </span>
        </div>
        <div className={View.classes('site-stat', 'view-dashboardpage')}>
          <span className="view-dashboardpage">{s.value.dueWords}</span>
          <strong className="view-dashboardpage">{dueCount.value}</strong>
          <span className={View.classes('sub-hint', 'view-dashboardpage')}>
            {s.value.streakDays} {streak.value}
            {s.value.daysUnit}
          </span>
        </div>
        <div className={View.classes('site-stat', 'view-dashboardpage')}>
          <span className="view-dashboardpage">
            {s.value.activeDrafts}
            {' / '}
            {s.value.completedCount}
          </span>
          <strong className="view-dashboardpage">
            {activeDraftCount.value}
            {' / '}
            {completedCount.value}
          </strong>
          <span className={View.classes('sub-hint', 'view-dashboardpage')}>{s.value.localBadge}</span>
        </div>
      </div>
      <div className={View.classes('site-section', 'view-dashboardpage')}>
        <div
          className={View.classes('site-row', 'view-dashboardpage')}
          style={View.style('justify-content: space-between; margin-bottom: 12px;')}
        >
          <h2 className="view-dashboardpage" style={View.style('margin: 0;')}>
            {s.value.groupPractice}
          </h2>
          <button onClick={() => goto.value('profile')} className={View.classes('site-btn sm', 'view-dashboardpage')}>
            <Target size={14} />
            {s.value.goConfigureGoals}
          </button>
        </div>
        <div className={View.classes('site-grid-4', 'view-dashboardpage')}>
          {View.items(skillMeta).map((item, __index) => (
            <View.Fragment key={View.keyFor(__index)}>
              {(() => {
                const Icon = item.icon;
                return (
                  <button
                    onClick={() => goto.value(item.key)}
                    className={View.classes('skill-link', 'view-dashboardpage')}
                  >
                    <div
                      className={View.classes('site-row', 'view-dashboardpage')}
                      style={View.style('justify-content: space-between; width: 100%;')}
                    >
                      <Icon size={18} className="blue-ic" />
                      <span className={View.classes('site-pill blue', 'view-dashboardpage')}>
                        {item.target().toFixed(1)}
                      </span>
                    </div>
                    <strong className="view-dashboardpage">{targetLabel(item.key)}</strong>
                    <small className="view-dashboardpage">
                      {study.value.practice[item.key].response ? s.value.resumeAttempt : s.value.open}
                    </small>
                  </button>
                );
              })()}
            </View.Fragment>
          ))}
        </div>
      </div>
      <div className={View.classes('site-section site-grid-2', 'view-dashboardpage')}>
        <div className="view-dashboardpage">
          <h2 className="view-dashboardpage">{s.value.todayTasks}</h2>
          <div className={View.classes('site-list', 'view-dashboardpage')}>
            {View.items(study.value.tasks.slice(0, 6)).length ? (
              View.items(study.value.tasks.slice(0, 6)).map((task, idx) => (
                <View.Fragment key={View.keyFor(idx)}>
                  {
                    <div className={View.classes('site-list-row', 'view-dashboardpage')}>
                      <label className={View.classes('task-check', task.done && 'done', 'view-dashboardpage')}>
                        <input
                          type="checkbox"
                          checked={task.done}
                          onChange={() => (study.value.tasks[idx]!.done = !task.done)}
                          className="view-dashboardpage"
                        />
                        <span className="view-dashboardpage">{task.text}</span>
                      </label>
                    </div>
                  }
                </View.Fragment>
              ))
            ) : (
              <div className={View.classes('site-empty', 'view-dashboardpage')}>{s.value.noTodayTask}</div>
            )}
          </div>
          <div className={View.classes('site-row', 'view-dashboardpage')} style={View.style('margin-top: 10px;')}>
            <button onClick={() => goto.value('tasks')} className={View.classes('site-btn sm', 'view-dashboardpage')}>
              {s.value.tasks}
              <ArrowRight size={14} />
            </button>
            <button onClick={() => goto.value('plans')} className={View.classes('site-btn sm', 'view-dashboardpage')}>
              {s.value.plans}
              <ArrowRight size={14} />
            </button>
          </div>
        </div>
        <div className="view-dashboardpage">
          <h2 className="view-dashboardpage">{s.value.studyCalendar}</h2>
          <div className={View.classes('cal-grid', 'view-dashboardpage')}>
            {View.items(calendarDays.value).map((day, __index) => (
              <View.Fragment key={View.keyFor(__index)}>
                {
                  <div
                    title={`${day.date} · ${Math.round(day.secs / 60)}m`}
                    className={View.classes(
                      'cal-cell',
                      day.checked && 'checked',
                      day.makeup && 'makeup',
                      'view-dashboardpage',
                    )}
                  >
                    <span className="view-dashboardpage">{day.label}</span>
                  </div>
                }
              </View.Fragment>
            ))}
          </div>
          <p className={View.classes('site-note', 'view-dashboardpage')} style={View.style('margin-top: 8px;')}>
            {s.value.checkinRewardHint}
          </p>
          <div className={View.classes('site-row', 'view-dashboardpage')} style={View.style('margin-top: 10px;')}>
            <button onClick={() => goto.value('assets')} className={View.classes('site-btn sm', 'view-dashboardpage')}>
              {s.value.assets}
              <ArrowRight size={14} />
            </button>
            <button
              onClick={() => goto.value('insights')}
              className={View.classes('site-btn sm', 'view-dashboardpage')}
            >
              {s.value.insights}
              <ArrowRight size={14} />
            </button>
          </div>
        </div>
      </div>
      <div className={View.classes('site-section', 'view-dashboardpage')}>
        <h2 className="view-dashboardpage">{s.value.quickLinks}</h2>
        <div className={View.classes('site-row', 'view-dashboardpage')} style={View.style('margin-bottom: 12px;')}>
          {View.items(ext.value.shortcuts).map((sc, __index) => (
            <View.Fragment key={View.keyFor(sc.id)}>
              {
                <div className={View.classes('sc-chip', 'view-dashboardpage')}>
                  {/^https?:\/\//i.test(sc.href) ? (
                    <a href={sc.href} target="_blank" rel="noopener noreferrer" className="view-dashboardpage">
                      <Sparkles size={13} />
                      {sc.label}
                    </a>
                  ) : (
                    <>
                      {/^\/(?![\/\\])/.test(sc.href) && !/[\u0000-\u001f]/.test(sc.href) ? (
                        <a href={sc.href} className="view-dashboardpage">
                          <Sparkles size={13} />
                          {sc.label}
                        </a>
                      ) : null}
                    </>
                  )}
                  <button
                    aria-label={s.value.delete}
                    onClick={() => (ext.value.shortcuts = ext.value.shortcuts.filter((x) => x.id !== sc.id))}
                    className="view-dashboardpage"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              }
            </View.Fragment>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            addShortcut();
          }}
          className={View.classes('site-row', 'view-dashboardpage')}
        >
          <input
            placeholder={s.value.shortcutLabel}
            maxLength={32}
            className="view-dashboardpage"
            style={View.style(
              'border:1px solid #d9dce2;border-radius:8px;padding:7px 10px;font-size:13px;width:160px;',
            )}
            value={shortcutLabel.value ?? ''}
            onInput={(__event) => {
              shortcutLabel.value = View.inputValue(__event.currentTarget, shortcutLabel.value);
            }}
          />
          <input
            placeholder={s.value.shortcutHref}
            maxLength={80}
            className="view-dashboardpage"
            style={View.style(
              'border:1px solid #d9dce2;border-radius:8px;padding:7px 10px;font-size:13px;width:210px;',
            )}
            value={shortcutHref.value ?? ''}
            onInput={(__event) => {
              shortcutHref.value = View.inputValue(__event.currentTarget, shortcutHref.value);
            }}
          />
          <button type="submit" className={View.classes('site-btn sm', 'view-dashboardpage')}>
            <Plus size={14} />
            {s.value.addShortcut}
          </button>
        </form>
        {shortcutErr.value ? (
          <p
            className={View.classes('site-note', 'view-dashboardpage')}
            style={View.style('color:#b42318;margin-top:6px;')}
          >
            {shortcutErr.value}
          </p>
        ) : null}
      </div>
      <div className={View.classes('site-section', 'view-dashboardpage')}>
        <h2 className="view-dashboardpage">{s.value.recentActivity}</h2>
        <div className={View.classes('site-list', 'view-dashboardpage')}>
          {View.items(entries.value.slice(0, 4)).map((entry, __index) => (
            <View.Fragment key={View.keyFor(entry.attempt.id)}>
              {
                <button
                  onClick={() => goto.value(entry.skill)}
                  className={View.classes('site-list-row recent-btn', 'view-dashboardpage')}
                >
                  <span className={View.classes('site-row', 'view-dashboardpage')}>
                    <Clock3 size={15} className="sub-ic" />
                    <span className={View.classes('site-pill', 'view-dashboardpage')}>{s.value[entry.skill]}</span>
                    <span className={View.classes('recent-text', 'view-dashboardpage')}>
                      {entry.attempt.exercise.prompt}
                    </span>
                  </span>
                  <span
                    className={View.classes(
                      'site-pill',
                      Boolean(entry.attempt.feedback) && 'green',
                      'view-dashboardpage',
                    )}
                  >
                    {entry.attempt.feedback
                      ? s.value.done
                      : entry.attempt.response
                        ? s.value.resumeAttempt
                        : s.value.pending}
                  </span>
                </button>
              }
            </View.Fragment>
          ))}
        </div>
      </div>
    </section>
  );
});
export default DashboardPage;
