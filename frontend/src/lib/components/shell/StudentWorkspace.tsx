import StudyShortcuts from './StudyShortcuts'
import * as View from '../../react/view';
import './StudentWorkspace.css';
import { onMount, type Snippet } from '../../react/view';
import { platformText as t } from '../../i18n/platform';
import { createWorkspace } from '../../site/student';
import { todayIsoDate } from '../../site/storage';
import { isPracticePage } from '../../site/navigation';
import { routeStore } from '../../router';
type ViewProps = { children: Snippet };
const StudentWorkspace = View.component<ViewProps>(function StudentWorkspace(__input) {
  const children = View.prop(__input, 'children');
  const data = createWorkspace();

  onMount(() => {
    void data.load();
  });

  onMount(() => {
    let previous = performance.now();
    let activity = previous;
    const touch = () => {
      activity = performance.now();
    };
    const sample = () => {
      const now = performance.now();
      const elapsed = Math.floor((now - previous) / 1000);
      previous = now;
      const { path, query } = routeStore.value;
      if (
        !data.ready ||
        document.hidden ||
        !document.hasFocus() ||
        elapsed < 1 ||
        elapsed > 20 ||
        now - activity > 120000
      )
        return;
      if (path !== '/teacher' && !path.startsWith('/vocabulary') && !isPracticePage(path, query)) return;
      const day = todayIsoDate();
      data.ext.dailyStudySeconds[day] = (data.ext.dailyStudySeconds[day] ?? 0) + elapsed;
    };
    const events = ['pointerdown', 'keydown', 'wheel', 'focus'];
    for (const type of events) window.addEventListener(type, touch, { passive: true });
    const tick = window.setInterval(sample, 15000);
    return () => {
      window.clearInterval(tick);
      for (const type of events) window.removeEventListener(type, touch);
    };
  });
  return () => (
    <>
      {data.ready && (
        <>
          {children.value()}
          {routeStore.value.path !== '/teacher' && <StudyShortcuts />}
        </>
      )}
      {(data.issue || !data.ready) && (
        <aside role="status" className="sync-status view-studentworkspace">
          {data.issue ? t.value[data.issue] : t.value.loadingStudy}
        </aside>
      )}
    </>
  );
});
export default StudentWorkspace;
