import { Flag } from 'lucide-react';
import { useSignals } from '@preact/signals-react/runtime';
import { examText as m } from '../../i18n/SpeakingMock';
import type { MockPractice } from '../../views/site/pages/mockPractice';

type Props = { mock?: MockPractice; id: string; answers: Record<string, string> };

export default function QuestionActions({ mock, id, answers }: Props) {
  useSignals();
  const marked = mock?.part.marked ?? [];
  const flagged = marked.includes(id);
  function toggleMark() {
    if (!mock || mock.part.state !== 'running') return;
    mock.part.marked = flagged ? marked.filter((item) => item !== id) : [...marked, id];
  }
  if (!mock && !answers[id]) return null;
  return (
    <div className="site-row question-actions">
      {answers[id] && <button type="button" className="site-btn sm"
        onClick={() => { answers[id] = ''; }}>{m.value.clear}</button>}
      {mock && <button type="button" aria-pressed={flagged} className="site-btn sm" onClick={toggleMark}>
        <Flag size={13} />{flagged ? m.value.marked : m.value.mark}
      </button>}
    </div>
  );
}
