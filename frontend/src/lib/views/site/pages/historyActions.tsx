import { useSignals } from '@preact/signals-react/runtime';
import { localeStore } from '../../../i18n';
import { navigate } from '../../../router';
import { studentData } from '../../../site/student';
import { writingPath } from '../../../site/bank';
import type { WritingTaskDraft } from '../../../site/types';
type RecordHeader = { id: number; title: string; favorite?: boolean; favorited_at?: string };

export function historyActions(group: 'writing' | 'practice') {
  const { ext, save } = studentData();
  const index = (item: RecordHeader) => group + ':' + item.id;
  const find = (item: RecordHeader) => ext.historyState?.[index(item)];
  function modify(item: RecordHeader) {
    const entries = (ext.historyState ??= {});
    return (entries[index(item)] ??= {});
  }
  const hidden = (item: RecordHeader) => !!find(item)?.hidden;
  const starred = (item: RecordHeader) =>
    find(item)?.starred ?? (item.favorite ? 1 : Date.parse(item.favorited_at || '') || 0);
  const sort = (a: RecordHeader, b: RecordHeader) => starred(b) - starred(a);
  function copy(item: RecordHeader, source: unknown, essay?: WritingTaskDraft | null) {
    if (essay) {
      const draft = {
        ...essay,
        id: crypto.randomUUID(),
        copyOf: index(item),
        response: '',
        feedback: '',
        submittedAt: null,
        updatedAt: Date.now(),
      };
      ext.writingDrafts.unshift(draft);
      save();
      navigate(writingPath(draft, true, false));
    } else {
      const content = typeof source === 'string' ? source : JSON.stringify(source ?? {}, null, 2);
      // Keep arbitrary legacy payloads as inert text. They cannot create a live exercise.
      ext.markdownNotes.unshift({
        id: crypto.randomUUID(),
        title: item.title || '#' + item.id,
        content: '~~~text\n' + content.replaceAll('~~~', '~ ~ ~') + '\n~~~\n\n',
        tags: ['IELTS'],
        updatedAt: Date.now(),
      });
      save();
      navigate('/notebook');
    }
  }
  return { hidden, starred, sort, copy, modify };
}
export function HistoryActions({
  actions,
  item,
  source,
  essay,
}: {
  actions: ReturnType<typeof historyActions>;
  item: RecordHeader;
  source: unknown;
  essay?: WritingTaskDraft | null;
}) {
  useSignals();
  const zh = localeStore.value.startsWith('zh');
  const star = !!actions.starred(item);
  const hidden = actions.hidden(item);
  return (
    <div className="site-row">
      <button
        className="site-btn sm"
        aria-pressed={star}
        onClick={() => {
          actions.modify(item).starred = star ? 0 : Date.now();
        }}
      >
        {star ? (zh ? '取消收藏' : 'Unstar') : zh ? '收藏' : 'Star'}
      </button>
      <button
        className="site-btn sm"
        onClick={() => {
          actions.modify(item).hidden = !hidden;
        }}
      >
        {hidden ? (zh ? '恢复显示' : 'Restore') : zh ? '从列表隐藏' : 'Hide from list'}
      </button>
      {!!source && (
        <button className="site-btn sm" onClick={() => actions.copy(item, source, essay)}>
          {essay ? (zh ? '复制重写' : 'Rewrite a copy') : zh ? '复制到笔记编辑' : 'Edit a copy in Notes'}
        </button>
      )}
    </div>
  );
}
