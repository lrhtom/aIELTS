<script lang="ts">
  import { updateWallet } from '../../site/backend';
  import { localeStore } from '../../i18n';
  let failed = $state(false);
  import {
    ArrowRight, BookOpen, CalendarCheck2, Check, CirclePlay, Clock3,
    GraduationCap, Headphones, Mic, PenLine, Plus, Sparkles, Target, Trash2,
  } from '@lucide/svelte';
  import { siteText as s } from '../../i18n/site';
  import type { SitePage } from '../../site/navigation';
  import {
    claimIdempotencyKey, computeCheckinBonus, computeStreak, daysUntilDate, todayIsoDate,
  } from '../../site/storage';
  import { isDueToday } from '../../site/fsrs';
  import { skills, bankEntries, type Study } from '../teacher/study';
  import type { ExtendedSiteState } from '../../site/types';

  let {
    study = $bindable(),
    ext = $bindable(),
    goto,
    authenticated = false,
  }: {
    study: Study;
    ext: ExtendedSiteState;
    goto: (page: SitePage) => void;
    authenticated?: boolean;
  } = $props();

  let shortcutLabel = $state('');
  let shortcutHref = $state('');
  let shortcutErr = $state('');
  let checkinMsg = $state('');

  const today = todayIsoDate();
  const checkedSet = $derived(new Set(ext.checkins.map((c) => c.date)));
  const alreadyCheckedIn = $derived(checkedSet.has(today));
  const streak = $derived(computeStreak(checkedSet, today));
  const countdown = $derived(daysUntilDate(ext.goals.examDate));

  const dueCount = $derived.by(() => {
    const planDue = ext.plans.reduce((sum, p) => sum + p.words.filter((w) => isDueToday(w.fsrs)).length, 0);
    const deckDue = ext.customDecks.reduce((sum, d) => sum + d.cards.filter((c) => isDueToday(c.fsrs)).length, 0);
    return planDue + deckDue;
  });

  const entries = $derived(bankEntries(study));
  const completedCount = $derived(entries.filter((e) => Boolean(e.attempt.feedback)).length);
  const activeDraftCount = $derived(
    entries.filter((e) => !e.attempt.feedback && Boolean(e.attempt.response.trim())).length
    + ext.writingDrafts.filter((d) => !d.feedback && Boolean(d.response.trim())).length,
  );

  const calendarDays = $derived.by(() => {
    const list: { date: string; label: string; checked: boolean; makeup: boolean; secs: number }[] = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const iso = todayIsoDate(d);
      const rec = ext.checkins.find((c) => c.date === iso);
      list.push({
        date: iso,
        label: `${d.getMonth() + 1}/${d.getDate()}`,
        checked: Boolean(rec),
        makeup: Boolean(rec?.makeup),
        secs: ext.dailyStudySeconds[iso] ?? 0,
      });
    }
    return list;
  });

  const skillMeta = [
    { key: 'listening' as const, icon: Headphones, target: () => ext.goals.targetListening },
    { key: 'reading' as const, icon: BookOpen, target: () => ext.goals.targetReading },
    { key: 'writing' as const, icon: PenLine, target: () => ext.goals.targetWriting },
    { key: 'speaking' as const, icon: Mic, target: () => ext.goals.targetSpeaking },
  ];

  async function doCheckin() {
    if (alreadyCheckedIn) return;
    if (authenticated) {
      failed = false;
      try {
        const difference = await updateWallet(ext, { action: 'checkin', date: today });
        if (difference !== null) checkinMsg = '+' + difference.toLocaleString() + ' AT';
      } catch { failed = true; }
      return;
    }
    const key = `checkin:${today}`;
    if (!claimIdempotencyKey(ext, key)) return;
    const nextStreak = streak + 1;
    const bonus = computeCheckinBonus(nextStreak);
    ext.checkins.push({ date: today, makeup: false, bonus });
    if (nextStreak % 30 === 0) {
      const item = ext.backpack.find((b) => b.itemType === 'MAKEUP_CARD');
      if (item) item.count += 1;
      else ext.backpack.push({ itemType: 'MAKEUP_CARD', count: 1 });
    }
    ext.atBalance += bonus;
    ext.transactions.unshift({
      id: crypto.randomUUID(),
      createdAt: Date.now(),
      delta: bonus,
      currency: 'AT_COIN',
      reason: `Daily check-in (streak ${nextStreak})`,
      idempotencyKey: key,
      source: 'checkin',
    });
    checkinMsg = `+${bonus.toLocaleString()} AT`;
  }

  function addShortcut() {
    const label = shortcutLabel.trim();
    const href = shortcutHref.trim();
    if (!label || !href.startsWith('/') || href.startsWith('//')) {
      shortcutErr = $s.invalidShortcut;
      return;
    }
    shortcutErr = '';
    ext.shortcuts.push({ id: crypto.randomUUID(), label, href });
    shortcutLabel = '';
    shortcutHref = '';
  }

  function targetLabel(skill: typeof skills[number]): string {
    return $s[skill];
  }
</script>

<section class="site-page">
  <div class="site-head">
    <div>
      <h1>{$s.dashboard}</h1>
      <p>{$s.dashSubtitle}</p>
    </div>
    <div class="site-row">
      <button class="site-btn primary" disabled={alreadyCheckedIn} onclick={doCheckin}>
        {#if alreadyCheckedIn}<Check size={16} />{$s.checkedIn}{:else}<CalendarCheck2 size={16} />{$s.checkinNow}{/if}
      </button>
      <a class="site-btn" href="/teacher"><GraduationCap size={16} />{$s.goTutor}</a>
    </div>
  </div>

  {#if failed}
    <div class="site-alert error" role="alert">{$localeStore.startsWith('zh') ? '签到未确认，请刷新后重试。' : 'Check-in unconfirmed. Refresh and retry.'}</div>
  {/if}
  {#if checkinMsg}
    <div class="site-alert info" role="status">{$s.checkedIn} · {checkinMsg}</div>
  {/if}

  <div class="site-stat-bar">
    <div class="site-stat">
      <span>{$s.examCountdown}</span>
      <strong>
        {#if countdown === null}
          —
        {:else if countdown < 0}
          {$s.examPassed}
        {:else}
          {countdown}{$s.daysUnit}
        {/if}
      </strong>
      <span class="sub-hint">{ext.goals.examDate || $s.examNotSet}</span>
    </div>
    <div class="site-stat">
      <span>{$s.targetOverall}</span>
      <strong>{ext.goals.targetOverall.toFixed(1)}</strong>
      <span class="sub-hint">{ext.goals.dailyMinutes} min / day</span>
    </div>
    <div class="site-stat">
      <span>{$s.dueWords}</span>
      <strong>{dueCount}</strong>
      <span class="sub-hint">{$s.streakDays} {streak}{$s.daysUnit}</span>
    </div>
    <div class="site-stat">
      <span>{$s.activeDrafts} / {$s.completedCount}</span>
      <strong>{activeDraftCount} / {completedCount}</strong>
      <span class="sub-hint">{$s.localBadge}</span>
    </div>
  </div>

  <div class="site-section">
    <div class="site-row" style="justify-content: space-between; margin-bottom: 12px;">
      <h2 style="margin: 0;">{$s.groupPractice}</h2>
      <button class="site-btn sm" onclick={() => goto('profile')}><Target size={14} />{$s.goConfigureGoals}</button>
    </div>
    <div class="site-grid-4">
      {#each skillMeta as item}
        {@const Icon = item.icon}
        <button class="skill-link" onclick={() => goto(item.key)}>
          <div class="site-row" style="justify-content: space-between; width: 100%;">
            <Icon size={18} class="blue-ic" />
            <span class="site-pill blue">{item.target().toFixed(1)}</span>
          </div>
          <strong>{targetLabel(item.key)}</strong>
          <small>{study.practice[item.key].response ? $s.resumeAttempt : $s.open}</small>
        </button>
      {/each}
    </div>
  </div>

  <div class="site-section site-grid-2">
    <div>
      <h2>{$s.todayTasks}</h2>
      <div class="site-list">
        {#each study.tasks.slice(0, 6) as task, idx}
          <div class="site-list-row">
            <label class="task-check" class:done={task.done}>
              <input type="checkbox" checked={task.done} onchange={() => (study.tasks[idx]!.done = !task.done)} />
              <span>{task.text}</span>
            </label>
          </div>
        {:else}
          <div class="site-empty">{$s.noTodayTask}</div>
        {/each}
      </div>
      <div class="site-row" style="margin-top: 10px;">
        <button class="site-btn sm" onclick={() => goto('tasks')}>{$s.tasks}<ArrowRight size={14} /></button>
        <button class="site-btn sm" onclick={() => goto('plans')}>{$s.plans}<ArrowRight size={14} /></button>
        {#if authenticated}
          <a class="site-btn sm" href="/review"><CirclePlay size={14} />{$s.openEngram}</a>
        {/if}
      </div>
    </div>

    <div>
      <h2>{$s.studyCalendar}</h2>
      <div class="cal-grid">
        {#each calendarDays as day}
          <div class="cal-cell" class:checked={day.checked} class:makeup={day.makeup} title={`${day.date} · ${Math.round(day.secs / 60)}m`}>
            <span>{day.label}</span>
          </div>
        {/each}
      </div>
      <p class="site-note" style="margin-top: 8px;">{$s.checkinRewardHint}</p>
      <div class="site-row" style="margin-top: 10px;">
        <button class="site-btn sm" onclick={() => goto('assets')}>{$s.assets}<ArrowRight size={14} /></button>
        <button class="site-btn sm" onclick={() => goto('insights')}>{$s.insights}<ArrowRight size={14} /></button>
      </div>
    </div>
  </div>

  <div class="site-section">
    <h2>{$s.quickLinks}</h2>
    <div class="site-row" style="margin-bottom: 12px;">
      {#each ext.shortcuts as sc (sc.id)}
        <div class="sc-chip">
          {#if /^https?:\/\//i.test(sc.href)}
            <a href={sc.href} target="_blank" rel="noopener noreferrer"><Sparkles size={13} />{sc.label}</a>
          {:else if /^\/(?![\/\\])/.test(sc.href)}
            <a href={sc.href}><Sparkles size={13} />{sc.label}</a>
          {/if}
          <button aria-label={$s.delete} onclick={() => (ext.shortcuts = ext.shortcuts.filter((x) => x.id !== sc.id))}>
            <Trash2 size={12} />
          </button>
        </div>
      {/each}
    </div>
    <form class="site-row" onsubmit={(e) => { e.preventDefault(); addShortcut(); }}>
      <input style="border:1px solid #d9dce2;border-radius:8px;padding:7px 10px;font-size:13px;width:160px;" placeholder={$s.shortcutLabel} bind:value={shortcutLabel} maxlength="32" />
      <input style="border:1px solid #d9dce2;border-radius:8px;padding:7px 10px;font-size:13px;width:210px;" placeholder={$s.shortcutHref} bind:value={shortcutHref} maxlength="80" />
      <button class="site-btn sm" type="submit"><Plus size={14} />{$s.addShortcut}</button>
    </form>
    {#if shortcutErr}<p class="site-note" style="color:#b42318;margin-top:6px;">{shortcutErr}</p>{/if}
  </div>

  <div class="site-section">
    <h2>{$s.recentActivity}</h2>
    <div class="site-list">
      {#each entries.slice(0, 4) as entry (entry.attempt.id)}
        <button class="site-list-row recent-btn" onclick={() => goto(entry.skill)}>
          <span class="site-row">
            <Clock3 size={15} class="sub-ic" />
            <span class="site-pill">{$s[entry.skill]}</span>
            <span class="recent-text">{entry.attempt.exercise.prompt}</span>
          </span>
          <span class="site-pill" class:green={Boolean(entry.attempt.feedback)}>
            {entry.attempt.feedback ? $s.done : entry.attempt.response ? $s.resumeAttempt : $s.pending}
          </span>
        </button>
      {/each}
    </div>
  </div>
</section>

<style>
  .sub-hint { font-size: 11.5px; color: #667085; margin-top: 2px; }
  .skill-link {
    display: grid;
    gap: 6px;
    text-align: left;
    padding: 14px 15px;
    border: 1px solid #e7e8eb;
    border-radius: 12px;
    background: #fff;
  }
  .skill-link:hover { background: #f7f9fc; border-color: #c9d6ef; }
  .skill-link strong { font-size: 15px; font-weight: 600; color: #18181b; }
  .skill-link small { font-size: 12px; color: #667085; }
  .skill-link :global(.blue-ic) { color: #2563d9; }
  .task-check { display: inline-flex; align-items: center; gap: 8px; cursor: pointer; font-size: 14px; }
  .task-check.done { text-decoration: line-through; color: #667085; }
  .cal-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; }
  .cal-cell {
    display: grid;
    place-items: center;
    height: 36px;
    border-radius: 8px;
    border: 1px solid #e5e7eb;
    background: #f9fafb;
    font-size: 11px;
    color: #667085;
  }
  .cal-cell.checked { background: #e6efff; border-color: #9bbaf4; color: #1d4ed8; font-weight: 600; }
  .cal-cell.makeup { background: #fff7ed; border-color: #fdba74; color: #b54708; }
  .sc-chip {
    display: inline-flex;
    align-items: center;
    border: 1px solid #e4e7ec;
    border-radius: 999px;
    padding: 4px 10px;
    gap: 8px;
    font-size: 13px;
    background: #fafbfc;
  }
  .sc-chip a { display: inline-flex; align-items: center; gap: 5px; color: #344054; }
  .sc-chip a:hover { color: #2563d9; }
  .sc-chip button { color: #98a2b3; }
  .sc-chip button:hover { color: #b42318; }
  .recent-btn { width: 100%; text-align: left; }
  .recent-btn:hover { background: #fafbfc; }
  .recent-text { max-width: 56ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; }
  .recent-btn :global(.sub-ic) { color: #667085; }
</style>
