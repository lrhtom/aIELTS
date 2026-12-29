import { useRef, useState } from 'react';
import { useSignals } from '@preact/signals-react/runtime';
import { CalendarDays, Check, Gift, LoaderCircle } from 'lucide-react';
import { checkinText } from '../../i18n/checkin';
import { updateWallet } from '../../site/backend';
import type { ExtendedSiteState } from '../../site/types';
import './DailyCheckin.css';

export function nextMilestone(count: number) {
  return [7, 30, 100, 365, 1000].find((day) => day > count && day - count <= 5);
}

type Props = { ext: ExtendedSiteState; today: string; streak: number };
export function DailyCheckin({ ext, today, streak }: Props) {
  useSignals();
  const t = checkinText.value;
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<'earned' | 'error' | ''>('');
  const record = ext.checkins.find((entry) => entry.date === today);
  const total = new Set(ext.checkins.map((entry) => entry.date)).size;
  const milestone = nextMilestone(streak);
  const reward = record?.bonus?.toLocaleString();
  async function checkin() {
    if (record || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setNotice('');
    try {
      const difference = await updateWallet(ext, { action: 'checkin', date: today });
      // Balance changes can include other transactions. Display only the server's check-in record.
      if (difference === null || !ext.checkins.some((entry) => entry.date === today)) setNotice('error');
      else if (difference > 0) setNotice('earned');
    } catch {
      setNotice('error');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="daily-checkin" aria-labelledby="daily-checkin-title">
      <div className="daily-banner">
        <div>
          <h2 id="daily-checkin-title">
            <Gift size={22} aria-hidden />
            {t.title}
          </h2>
          <dl>
            <div>
              <dt>{t.today}</dt>
              <dd>
                {record ? (
                  <Check size={21} />
                ) : busy ? (
                  <LoaderCircle size={21} />
                ) : (
                  <CalendarDays size={21} />
                )}
              </dd>
            </div>
            <div>
              <dt>{t.streak}</dt>
              <dd>{streak}</dd>
            </div>
            <div>
              <dt>{t.total}</dt>
              <dd>{total}</dd>
            </div>
            {reward && (
              <div>
                <dt>{t.reward}</dt>
                <dd className="daily-bonus">+{reward}</dd>
              </div>
            )}
          </dl>
        </div>
        <button type="button" className="site-btn primary" disabled={busy || !!record} onClick={checkin}>
          {record ? <Check size={17} /> : <CalendarDays size={17} />}
          {record ? t.done : busy ? t.busy : t.submit}
        </button>
      </div>
      <div className="daily-detail" role="status">
        {notice === 'error' && !record && <p className="daily-error">{t.error}</p>}
        {notice === 'earned' && reward && (
          <p>
            {t.success.replace('{bonus}', reward)} {streak % 30 === 0 && t.card}
          </p>
        )}
        {!record && milestone && (
          <p>
            {t.milestone.replace('{remain}', String(milestone - streak)).replace('{next}', String(milestone))}
          </p>
        )}
        {(!record || notice === 'earned') && <small>{t.rules}</small>}
      </div>
    </section>
  );
}
