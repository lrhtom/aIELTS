import { useSignals } from '@preact/signals-react/runtime';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Backpack, CalendarDays, Check, Ticket } from 'lucide-react';
import { assetText as t } from '../../../i18n/assetHistory';
import { siteText as s } from '../../../i18n/site';
import { localeStore } from '../../../i18n';
import {
  activityCalendar,
  activityLevel,
  shiftDate,
  type ActivityDay,
  type ActivityArchive,
} from '../../../site/assetHistory';
import type { ExtendedSiteState } from '../../../site/types';

type CalendarProps = {
  history?: ActivityArchive['days'];
  today: string;
  registered?: string;
  ext: ExtendedSiteState;
};

function duration(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  if (hours > 0) return hours + ' ' + t.value.hours + ' ' + minutes + ' ' + t.value.minutes;
  if (minutes > 0) return minutes + ' ' + t.value.minutes;
  return seconds + ' ' + t.value.seconds;
}

function describe(day: ActivityDay) {
  const labels = [day.date, day.seconds > 0 ? duration(day.seconds) : t.value.noStudy];
  if (day.check) {
    labels.push(day.check.makeup ? t.value.madeUp : t.value.checked);
    if (day.check.bonus) labels.push('+' + day.check.bonus.toLocaleString() + ' AT');
  }
  return labels.join(' · ');
}

export function AssetCalendar({ today, registered, ext, history }: CalendarProps) {
  useSignals();
  const [selected, select] = useState('');
  const { months, active, streak } = activityCalendar(today, registered, ext.dailyStudySeconds, ext.checkins);
  const all = months.flatMap(([, days]) => days);
  const totalSeconds = all.reduce((total, day) => total + day.seconds, 0);
  const current = all.find((day) => day.date === selected) ?? all.at(-1);
  const archived = current && history?.[current.date];
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = container.current;
    if (element) element.scrollLeft = element.scrollWidth;
  }, [registered, today]);
  function move(event: KeyboardEvent<HTMLButtonElement>, date: string) {
    const offsets: Record<string, number> = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 };
    const delta = offsets[event.key];
    if (!delta) return;
    event.preventDefault();
    const next = shiftDate(date, delta);
    container.current?.querySelector<HTMLButtonElement>('[data-date="' + next + '"]')?.focus();
  }
  const format = new Intl.DateTimeFormat(localeStore.value, { month: 'short', timeZone: 'UTC' });
  return (
    <section className="site-panel asset-calendar">
      <div className="asset-title">
        <h2>
          <CalendarDays size={18} />
          {t.value.calendar}
        </h2>
        <div className="site-row">
          <span>
            {t.value.history} <strong>{duration(totalSeconds)}</strong>
          </span>
          <span>
            {t.value.current} <strong>{duration(ext.dailyStudySeconds[today] ?? 0)}</strong>
          </span>
          <span>
            {t.value.active} <strong>{active}</strong> {s.value.daysUnit}
          </span>
          <span>
            {t.value.streak} <strong>{streak}</strong> {s.value.daysUnit}
          </span>
        </div>
      </div>
      {archived && (
        <p className="site-note">
          {t.value.archive} · {s.value.listening} {archived.listening_count} · {s.value.speaking}{' '}
          {archived.speaking_count} · {s.value.reading} {archived.reading_count} · {s.value.writing}{' '}
          {archived.writing_count} · {s.value.words} {archived.vocab_count}
        </p>
      )}
      <div className="asset-months" ref={container}>
        {months.map(([key, days]) => (
          <div key={key} className="asset-month">
            <small>{format.format(new Date(key + '-01T00:00:00Z'))}</small>
            <div className="asset-week">
              {days.map((day, i) => (
                <button
                  type="button"
                  key={day.date}
                  data-level={activityLevel(day.seconds)}
                  style={i ? undefined : { gridRowStart: day.weekday + 1 }}
                  aria-pressed={current?.date === day.date}
                  data-date={day.date}
                  tabIndex={current?.date === day.date ? 0 : -1}
                  onKeyDown={(event) => move(event, day.date)}
                  className={day.check?.makeup ? 'restored' : day.check ? 'checked' : ''}
                  title={describe(day)}
                  aria-label={describe(day)}
                  onFocus={() => select(day.date)}
                  onClick={() => select(day.date)}
                  onMouseEnter={() => select(day.date)}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="asset-title">
        <span className="site-note">{current && describe(current)}</span>
        <div className="asset-legend">
          {['0', '<5', '5+', '10+', '30+'].map((caption, i) => (
            <span key={caption}>
              <i data-level={i} />
              {caption}
            </span>
          ))}
          <span>{t.value.minutes}</span>
          <span>
            <i className="checked" />
            {t.value.checked}
          </span>
          <span>
            <i className="restored" />
            {t.value.madeUp}
          </span>
        </div>
      </div>
    </section>
  );
}

type InventoryProps = {
  cards: number;
  missed: string[];
  busy: boolean;
  makeup: (date: string) => void;
};

export function AssetBackpack({ cards, missed, busy, makeup }: InventoryProps) {
  useSignals();
  const [expanded, setExpanded] = useState(false);
  const dateLabel = new Intl.DateTimeFormat(localeStore.value, {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    weekday: 'short',
  });
  return (
    <section className="site-panel asset-pack">
      <div className="asset-title">
        <h2>
          <Backpack size={18} />
          {t.value.backpack}
        </h2>
        <a className="site-btn sm" href="/store">
          {t.value.more}
        </a>
      </div>
      <div className="asset-inventory">
        <div className="asset-icon">
          <Ticket size={27} />
        </div>
        <div>
          <strong>
            {t.value.card} × {cards}
          </strong>
          <p className="site-note">{t.value.desc}</p>
        </div>
        {cards > 0 ? (
          <button
            type="button"
            className="site-btn primary sm"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? t.value.close : t.value.use}
          </button>
        ) : (
          <span className="site-note">{t.value.empty}</span>
        )}
      </div>
      {expanded && cards > 0 && (
        <>
          <p className="site-note">{missed.length ? t.value.oneDay : t.value.noGaps}</p>
          <div className="site-row">
            {missed.map((day) => (
              <button
                type="button"
                key={day}
                className="site-btn sm"
                disabled={busy}
                onClick={() => {
                  if (window.confirm(t.value.confirm + '\n' + day)) makeup(day);
                }}
              >
                <Check size={13} />
                {dateLabel.format(new Date(day + 'T00:00:00Z'))} · {s.value.makeupAction}
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
