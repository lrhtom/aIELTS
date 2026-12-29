import { canRepeatPaper, repeatPaper } from '../../../site/legacyPaper';
import { useSignals } from '@preact/signals-react/runtime';
import { localeStore } from '../../../i18n';
import { navigate } from '../../../router';
import { authStore } from '../../../auth';
import { studentData } from '../../../site/student';
import { writingPath } from '../../../site/bank';
import type { WritingTaskDraft } from '../../../site/types';
import { coursePrompt, historicalDraft, lessonSetup, starTime, type HistoryHeader as RecordHeader, type HistoryStar } from '../../../site/lessonHistory';
import { lessonText as labels } from '../../../i18n/lessonHistory';

export function historyActions(group: 'writing' | 'practice') {
  const { ext, save } = studentData();
  const index = (item: RecordHeader) => group + ':' + item.id;
  const find = (item: RecordHeader) => ext.historyState?.[index(item)];
  function modify(item: RecordHeader, patch: HistoryStar) {
    ext.historyState = { ...ext.historyState, [index(item)]: { ...find(item), ...patch } };
    save();
  }
  const hidden = (item: RecordHeader) => !!find(item)?.hidden;
  const starred = (item: RecordHeader) =>
    starTime(item, find(item));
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
      const href = repeatPaper(ext, item.skill, { id: item.id, title: item.title, content: source });
      if (href) {
        save();
        navigate(href);
        return;
      }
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
  const paper = canRepeatPaper(item.skill, { id: item.id, title: item.title, content: source });
  const course = coursePrompt(item, source);
  const practice = essay ? { ...essay } : historicalDraft(item, source);
  if (practice?.taskKind === 'task1' && !practice.imageBase64) practice.customDescription = labels.value.reference;
  const star = !!actions.starred(item);
  const hidden = actions.hidden(item);
  return (
    <div className="site-row">
      <button
        className="site-btn sm"
        aria-pressed={star}
        onClick={() => {
          actions.modify(item, { starred: star ? 0 : Date.now() });
        }}
      >
        {star ? (zh ? '取消收藏' : 'Unstar') : zh ? '收藏' : 'Star'}
      </button>
      <button
        className="site-btn sm"
        onClick={() => {
          actions.modify(item, { hidden: !hidden });
        }}
      >
        {hidden ? (zh ? '恢复显示' : 'Restore') : zh ? '从列表隐藏' : 'Hide from list'}
      </button>
      {course && (
        <button className="site-btn sm" onClick={() => {
          try {
            const key = 'aielts:lesson:copy:' + (authStore.value.user?.id ?? 'guest');
            sessionStorage.setItem(key, JSON.stringify(course));
            navigate(lessonSetup(course.kind) + '?copy=1');
          } catch { actions.copy(item, source); }
        }}>{labels.value.prepare}</button>
      )}
      {!!source && (
        <button className="site-btn sm" onClick={() => actions.copy(item, source, practice)}>
          {practice || paper ? labels.value.copy : labels.value.notes}
        </button>
      )}
    </div>
  );
}
