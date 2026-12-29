import { useSignals } from '@preact/signals-react/runtime';
import { examText as m } from '../../../i18n/SpeakingMock';
import { teacherText as t } from '../../../i18n/teacher';
import { clockText } from '../../teacher/exams';

export default function MockCountdown({ remaining }: { remaining: number | null }) {
  useSignals();
  if (remaining === null) return <strong className="mock-countdown">{t.value.unlimited}</strong>;
  return (
    <strong className="mock-countdown" data-warning={remaining <= 5 * 60_000} title={m.value.autoSubmit}>
      {clockText(remaining)}
    </strong>
  );
}
