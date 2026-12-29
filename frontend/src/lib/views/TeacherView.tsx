import * as View from '../react/view';
import { teacherText as t } from '../i18n/teacher';
import { createTutorSession } from './teacher/tutorSession';
import './teacher/teacher.css';
import { ThreadSidebar } from './teacher/ThreadSidebar';
import { TutorHeader } from './teacher/TutorHeader';
import { TutorComposer } from './teacher/TutorComposer';
import { TutorToolsPanel } from './teacher/TutorToolsPanel';
import { QuickStudy } from './teacher/QuickStudy';
import { TurnProgress } from './teacher/TurnProgress';
import { Conversation } from './teacher/Conversation';

const TeacherView = View.component(function TeacherView() {
  const session = createTutorSession();
  const { picker, mode, drawer, search, query, collapsed, notice } = session;
  return () => (
    <>
      <title>{t.value.teacher + ' · ' + t.value.brand}</title>
      <View.Listener
        target="window"
        event="keydown"
        handler={(event) => {
          if (event.key === 'Escape') {
            picker.value = mode.value = drawer.value = search.value = false;
            query.value = '';
          }
        }}
      />
      <View.Listener
        target="window"
        event="click"
        handler={(event) => {
          const target = event.target as Element | null;
          if (target && !target.isConnected) return;
          if (!target?.closest('.composer')) picker.value = mode.value = false;
        }}
      />
      <div className={View.classes('teacher-app', collapsed.value && 'collapsed', drawer.value && 'drawer')}>
        {drawer.value ? (
          <button aria-label={t.value.close} onClick={() => (drawer.value = false)} className="shade" />
        ) : null}

        <ThreadSidebar session={session} />
        <main className="desk">
          <TutorHeader session={session} />
          <div className="feed" ref={session.bindFeed}>
            <div className="chat-column">
              <Conversation session={session} />
              <TutorToolsPanel session={session} />
              <QuickStudy session={session} />
              <TurnProgress session={session} />
            </div>
          </div>
          <TutorComposer session={session} />
          {notice.value ? (
            <div role="status" className="notice">
              {notice.value}
            </div>
          ) : null}
        </main>
      </div>
    </>
  );
});
export default TeacherView;
