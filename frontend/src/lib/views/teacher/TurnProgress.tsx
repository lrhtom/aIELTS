import { ShieldCheck } from 'lucide-react';
import { localeStore } from '../../i18n';
import { teacherText as t } from '../../i18n/teacher';
import Mark from './Mark';
import TutorMarkdown from './TutorMarkdown';

import { useSignals } from '@preact/signals-react/runtime';
import type { TutorSession } from './tutorSession';

export function TurnProgress({ session }: { session: TutorSession }) {
  useSignals();
  const { status, pending, activity, send, live, pendingApproval } = session;

  if (!pending.value) {
    if (!status.value) return null;
    return (
      <div role="alert" className="warning">
        {status.value} <button onClick={() => send(true)}>{t.value.retry}</button>
      </div>
    );
  }

  const confirming = Boolean(pendingApproval.value);
  const phase = activity.value;
  const showStatus = confirming || phase || !live.value;
  const label = confirming ? t.value.activity.confirming : phase ? t.value.activity[phase] : t.value.waiting;
  return (
    <>
      <div className="signature">
        <Mark />
        {t.value.teacher}
      </div>
      {showStatus ? (
        <div className="tutor-activity" role="status" aria-live="polite" aria-atomic="true">
          {confirming ? <ShieldCheck size={15} /> : <span className="activity-ring" aria-hidden="true" />}
          {label}
        </div>
      ) : (
        <TutorMarkdown zh={localeStore.value.startsWith('zh')} content={live.value} streaming />
      )}
    </>
  );
}
