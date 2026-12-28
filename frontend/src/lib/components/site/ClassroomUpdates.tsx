import * as View from '../../react/view';
import { onMount } from '../../react/view';
import { recheckSession } from '../../auth';
import { localeStore } from '../../i18n';
import type { Classroom } from '../../site/types';
type ViewProps = { rooms: Classroom[]; refresh: () => Promise<boolean> };
const ClassroomUpdates = View.component<ViewProps>(function ClassroomUpdates(__input) {
  const rooms = View.prop(__input, 'rooms');
  const refresh = View.prop(__input, 'refresh');
  const pending = View.state(false);
  const busy = View.state(false);
  const zh = View.computed(() => localeStore.value.startsWith('zh'));

  onMount(() => {
    if (typeof EventSource === 'undefined') return;
    const source = new EventSource('/api/v1/classes/events');
    source.onerror = () => void recheckSession();
    let cursor = 0;
    source.addEventListener('classroom', (event) => {
      const sequence = Number(event.lastEventId);
      if (!Number.isSafeInteger(sequence) || sequence <= cursor) return;
      cursor = sequence;
      const item = JSON.parse(event.data);
      const room = rooms.value.find((r) => r.id === item.classroomId);
      if (!room) return;
      const saved = room.assignments.flatMap((a) => a.submissions).find((s) => s.id === item.submissionId);
      if (
        !saved ||
        (item.action === 'grade' && (!saved.publishedAt || saved.publishedAt < item.publishedAt)) ||
        (item.action === 'return' && saved.status === 'submitted')
      )
        pending.value = true;
    });
    return () => source.close();
  });

  async function reload() {
    busy.value = true;
    try {
      if (await refresh.value()) pending.value = false;
    } finally {
      busy.value = false;
    }
  }
  return () => (
    <>
      {pending.value ? (
        <div role="status" className="site-alert info">
          {zh.value
            ? '班级有新动态，刷新前请先保存正在编辑的评语。'
            : 'Classroom updates available. Save any grading edits before refreshing.'}{' '}
          <button disabled={busy.value} onClick={reload} className="site-btn sm">
            {zh.value ? '刷新' : 'Refresh'}
          </button>
        </div>
      ) : null}
    </>
  );
});
export default ClassroomUpdates;
