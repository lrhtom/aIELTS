import { TutorProgress } from '../../components/site/TutorProgress';
import { localeStore } from '../../i18n';
import { teacherText as t } from '../../i18n/teacher';
import Mark from './Mark';
import TutorMarkdown from './TutorMarkdown';

import { useSignals } from '@preact/signals-react/runtime';
import type { TutorSession } from './tutorSession';

export function TurnProgress({ session }: { session: TutorSession }) {
  useSignals();
  const { status, blocked, pending, steps, send, live } = session;

  if (!pending.value) {
    if (!status.value) return null;
    return (
      <>
        <TutorProgress steps={steps.value} />
        <div role="alert" className="warning">
        {status.value} <button disabled={blocked.value} onClick={() => send(true)}>{t.value.retry}</button>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="signature">
        <Mark />
        {t.value.teacher}
      </div>
      <TutorProgress steps={steps.value} />
      {live.value && <TutorMarkdown zh={localeStore.value.startsWith('zh')} content={live.value} streaming />}
    </>
  );
}
