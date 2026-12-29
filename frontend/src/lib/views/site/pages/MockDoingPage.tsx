import * as View from '../../../react/view';
import './MockDoingPage.css';
import { ArrowRight, Check, Clock3, Flag } from 'lucide-react';
import { teacherText as t } from '../../../i18n/teacher';
import { examText as m } from '../../../i18n/SpeakingMock';
import { siteText as s } from '../../../i18n/site';
import type { ExtendedSiteState } from '../../../site/types';
import MockCountdown from './MockCountdown';
import type { ExamPart } from '../../teacher/exams';
import ListeningModule from '../ListeningModule';
import ReadingModule from '../ReadingModule';
import { syncSpeakingAnswers } from './MockPaper';
import { bindMockPractice, mockDraft, shortOralSession, type EndSection } from './mockPractice';
import SpeakingConversation from './SpeakingConversation';
import WritingAnswer from './WritingAnswer';

type ViewProps = {
  ext: ExtendedSiteState;
  examId: string;
  part: ExamPart;
  now: number;
  end: EndSection;
};

const MockDoingPage = View.component<ViewProps>(function MockDoingPage(input) {
  const ext = View.prop(input, 'ext');
  const examId = View.prop(input, 'examId');
  const part = View.prop(input, 'part');
  const now = View.prop(input, 'now');
  const end = View.prop(input, 'end');
  const selected = View.computed(() => part.value.selected ?? 0);
  const remaining = () => part.value.deadline === null ? null : part.value.deadline - now.value;
  const paper = View.computed(() => bindMockPractice(examId.value, part.value, remaining, end.value));

  View.onMount(() => {
    if (part.value.skill === 'speaking' && !part.value.oral && part.value.tasks.length) {
      part.value.oral = shortOralSession(part.value);
    }
  });

  function actions(locked = false) {
    return (
      <>
        <button onClick={() => end.value('forfeit')} className="site-btn view-mockdoingpage">
          <Flag size={14} />{t.value.exitPart}
        </button>
        <button disabled={locked} onClick={() => end.value('submit')} className="site-btn primary view-mockdoingpage">
          {t.value.turnIn}<ArrowRight size={14} />
        </button>
      </>
    );
  }

  function workspace() {
    const current = part.value;
    switch (current.skill) {
      case 'listening':
        return <ListeningModule ext={ext.value} initialTab="practice" mock={paper.value} />;
      case 'reading':
        return <ReadingModule ext={ext.value} initialTab="practice" mock={paper.value} />;
      case 'speaking':
        return current.oral && (
          <SpeakingConversation
            key={current.oral.id}
            session={current.oral}
            onAnswer={() => syncSpeakingAnswers(current)}
            children={actions}
          />
        );
      case 'writing': {
        const index = selected.value;
        const draft = mockDraft(current, index);
        const task = current.tasks[index];
        return (
          <>
            <div className="site-row tabs view-mockdoingpage">
              {current.tasks.map((item, i) => (
                <button key={item.id} aria-pressed={index === i}
                  onClick={() => { current.selected = i; }}
                  className={View.classes('site-btn sm', index === i && 'primary', 'view-mockdoingpage')}>
                  Task {i + 1}{item.response.trim() && <Check size={13} />}
                </button>
              ))}
            </div>
            {task && draft ? (
              <WritingAnswer key={task.id} draft={draft} taskOne={index === 0}
                response={task.response} onChange={(value) => {
                  if (current.state === 'running') task.response = value;
                }} />
            ) : <p className="site-empty">{s.value.noData}</p>}
            <div className="site-row actions view-mockdoingpage">
              <span className="site-note">{m.value.reviewAfter}</span>
              {actions()}
            </div>
          </>
        );
      }
    }
  }

  return () => {
    const current = part.value;
    const isPaper = current.skill === 'reading' || current.skill === 'listening';
    const answered = current.tasks.filter((task) => task.response.trim()).length;
    return (
      <>
        <header className="site-row heading view-mockdoingpage">
          <strong>{t.value[current.skill]}</strong>
          <span className="site-note">{m.value.answered} {answered} / {current.tasks.length}</span>
          {!!current.marked?.length && <span className="site-note">{m.value.marked} {current.marked.length}</span>}
          <span className="site-note">{current.skill === 'writing' ? t.value.shareTime : t.value.localTimer}
            {current.deadline && <> · {t.value.warningTime} · {m.value.autoSubmit}</>}
          </span>
          {!isPaper && (
            <span className="site-row timer view-mockdoingpage">
              <Clock3 size={18} /><MockCountdown remaining={remaining()} />
            </span>
          )}
        </header>
        {workspace()}
      </>
    );
  };
});
export default MockDoingPage;
