import StudyShortcuts from './StudyShortcuts'
import * as View from '../../react/view';
import './StudentWorkspace.css';
import { onMount, type Snippet } from '../../react/view';
import { localeStore } from '../../i18n';
import { createWorkspace } from '../../site/student';
import { todayIsoDate } from '../../site/storage';
import { isPracticePage } from '../../site/navigation';
import { routeStore } from '../../router';
type ViewProps = { children: Snippet };
const StudentWorkspace = View.component<ViewProps>(function StudentWorkspace(__input) {
  const children = View.prop(__input, 'children');
  const data = createWorkspace();
  const zh = View.computed(() => localeStore.value.startsWith('zh'));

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
  function download() {
    const url = URL.createObjectURL(new Blob([data.snapshot()], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'aielts-local-study.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return () => (
    <>
      {data.ready ? (
        <>{children.value()}{routeStore.value.path!=='/teacher'&&<StudyShortcuts/>}</>
      ) : (
        <>
          {!data.issue ? (
            <p role="status" className={View.classes('sync-status', 'view-studentworkspace')}>
              {zh.value ? '正在加载学习记录…' : 'Loading study records…'}
            </p>
          ) : null}
        </>
      )}
      {data.issue ? (
        <aside role="alert" className={View.classes('sync-status', 'view-studentworkspace')}>
          {data.issue === 'conflict' ? (
            <>
              {zh.value
                ? '云端已有其他修改，已暂停同步并保留本地版本。'
                : 'Cloud changes detected. Sync paused. Local edits retained.'}{' '}
              {data.conflictPath && <code>{data.conflictPath}</code>}
 <button onClick={()=>{if(confirm(zh.value?'导出本地副本并恢复云端记录？':'Download a backup and load the cloud version?')){download();void data.recover().catch(()=>alert(zh.value?'未能恢复，本地版本保留。':'Restore failed. Local copy retained.'))}}}>{zh.value?'备份并恢复云端':'Back up and restore'}</button>
 <button onClick={download} className="view-studentworkspace">
                {zh.value ? '导出本地记录' : 'Export local copy'}
              </button>
            </>
          ) : (
            <>
              {zh.value ? '暂时无法同步学习记录。' : 'Study sync unavailable.'}{' '}
              <button onClick={() => (data.ready ? data.flush() : data.load())} className="view-studentworkspace">
                {zh.value ? '重试' : 'Retry'}
              </button>
            </>
          )}
        </aside>
      ) : null}
    </>
  );
});
export default StudentWorkspace;
