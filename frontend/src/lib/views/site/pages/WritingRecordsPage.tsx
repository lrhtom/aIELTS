import { lessonText as labels } from '../../../i18n/lessonHistory';
import { lessonUrl, orderRecords, toggleRecord } from '../../../site/lessonHistory';
import {historyActions} from './historyActions'
import * as View from '../../../react/view';
import './WritingRecordsPage.css';
import { ArrowLeft, Star, Trash2 } from 'lucide-react';
import { siteText as s } from '../../../i18n/site';
import { routeStore } from '../../../router';
import { writingText as w } from '../../../i18n/writing';
import LegacyWriting from './LegacyWriting';
import { authStore } from '../../../auth';
import { siteRequest } from '../../../site/backend';
import { writingPath } from '../../../site/bank';
import { serviceFor, submissionPath, type WritingService } from '../../../site/writingFlow';
import { writingFlow as f } from '../../../i18n/writingFlow';
import type { WritingTaskDraft } from '../../../site/types';

type PracticeRecord = {
  id: number;
  service_type?: string;
  skill?: string;
  task?: string;
  favorite?: boolean;
  title: string;
  created_at: string;
  favorited_at?: string;
};
import type { ExtendedSiteState } from '../../../site/types';
type ViewProps = { ext: ExtendedSiteState };
const WritingRecordsPage = View.component<ViewProps>(function WritingRecordsPage(__input) {
  const ext = View.prop(__input, 'ext');
  const recordFavOnly = View.state(false);
  const recordKind = View.state<'all' | 'task1' | 'task2'>('all');
  const service = View.state<WritingService>('all');
  const search = View.state('');
  const term = View.computed(() => search.value.trim().toLowerCase());
  const detail = View.computed(() => routeStore.value.query.legacy !== undefined);
  const history = View.state<PracticeRecord[]>([]);
  const archive = View.state<PracticeRecord[]>([]);
  const showHidden = View.state(false);
  const failed = View.state(false);
  const retry = View.state(0);
  View.watch(() => {
    const account = authStore.value.user?.id;
    void retry.value;
    history.value = [];
    archive.value = [];
    failed.value = false;
    if (!account || detail.value) return;
    const controller = new AbortController();
    const signal = controller.signal;
    siteRequest<{ records: PracticeRecord[] }>('practice/history', undefined, 'GET', signal)
      .then(({ records }) => {
        if (signal.aborted || account !== authStore.value.user?.id) return;
        history.value = records.filter((record) => record.skill === 'writing'
          && (record.service_type === 'opinion_drill' || record.service_type === 'typing_chat'));
      })
      .catch(() => { if (!signal.aborted) failed.value = true; });
    siteRequest<{ records: PracticeRecord[] }>('writing/history', undefined, 'GET', signal)
      .then(({ records }) => {
        if (!signal.aborted && account === authStore.value.user?.id) archive.value = records;
      })
      .catch(() => { if (!signal.aborted) failed.value = true; });
    return () => controller.abort();
  });
  const practice = historyActions('practice');
  const writing = historyActions('writing');
  type Row = {
    id: string; title: string; href: string; badge: string; date: number; star: number;
    toggle: () => void; remove: () => void; legacy?: boolean; hidden?: boolean;
  };
  function include(type: WritingService, kind: string, title: string) {
    return (service.value === 'all' || service.value === type)
      && (recordKind.value === 'all' || recordKind.value === kind)
      && title.toLowerCase().includes(term.value);
  }
  const rows = View.computed(() => {
    const out: Row[] = [];
    for (const draft of ext.value.writingDrafts) {
      const category = serviceFor(draft.taskKind);
      if (category === 'lesson' || (category === 'correction' && !draft.feedback && !draft.submittedAt)) continue;
      const kind = ['task1', 'full_t1'].includes(draft.taskKind) ? 'task1' : 'task2';
      if (!include(category, kind, draft.prompt + ' ' + draft.topic)) continue;
      out.push({
        id: 'draft:' + draft.id, title: draft.prompt || draft.topic, href: url(draft), badge: badge(draft),
        date: draft.updatedAt, star: draft.favorite ? draft.favoritedAt || 1 : 0,
        toggle: () => toggleRecord(draft),
        remove: () => {
          if (confirm(s.value.confirmDelete)) ext.value.writingDrafts = ext.value.writingDrafts.filter((item) => item.id !== draft.id);
        },
      });
    }
    for (const lesson of ext.value.writingLessons) {
      if (!include('lesson', lesson.kind, lesson.title)) continue;
      out.push({
        id: 'lesson:' + lesson.id, title: lesson.title,
        href: lessonUrl(lesson), badge: lesson.incomplete ? labels.value.resume : s.value.tabLessons + ' · ' + lesson.kind,
        date: lesson.createdAt, star: lesson.favorite ? lesson.favoritedAt || 1 : 0,
        toggle: () => toggleRecord(lesson),
        remove: () => {
          if (confirm(s.value.confirmDelete)) ext.value.writingLessons = ext.value.writingLessons.filter((item) => item.id !== lesson.id);
        },
      });
    }
    for (const group of ['practice', 'writing'] as const) {
      const actions = group === 'practice' ? practice : writing;
      for (const item of group === 'practice' ? history.value : archive.value) {
        const kind = item.task || 'task2';
        const category = serviceFor(item.service_type || 'correction');
        if (!include(category, kind, item.title)) continue;
        const hidden = actions.hidden(item);
        if (hidden && !showHidden.value) continue;
        const star = actions.starred(item);
        out.push({
          id: group + ':' + item.id, title: item.title, date: Date.parse(item.created_at) || 0,
          legacy: true, hidden, star,
          href: group === 'practice' ? '/practice/ai/bank?skill=writing&history=' + item.id : '/writing/ai-teachers/records?legacy=' + item.id,
          badge: category === 'opinion_drill' ? f.value.drill : category === 'typing_chat' ? f.value.chat
            : category === 'lesson' ? s.value.tabLessons : s.value.writingCorrection,
          toggle: () => actions.modify(item, { starred: star ? 0 : Date.now() }),
          remove: () => actions.modify(item, { hidden: !hidden }),
        });
      }
    }
    return out.filter((entry) => !recordFavOnly.value || !!entry.star).sort(orderRecords);
  });
  const oldCount = View.computed(() => rows.value.filter((item) => item.legacy).length);
  function url(draft: WritingTaskDraft) {
    const address = draft.submittedAt && !draft.feedback && serviceFor(draft.taskKind) === 'correction'
      ? submissionPath(draft) : writingPath(draft, false, false);
    return address + '&from=records';
  }
  function badge(draft: WritingTaskDraft) {
    if (draft.taskKind === 'opinion_drill') return f.value.drill;
    if (draft.taskKind === 'chat') return f.value.chat;
    return draft.feedback ? s.value.writingCorrection : s.value.pendingGrade;
  }
  return () => (
    <section className={View.classes('site-page', 'view-writingrecordspage')}>
      {!detail.value ? (
        <>
          <div className={View.classes('site-head', 'view-writingrecordspage')}>
            <div className="view-writingrecordspage">
              <a
                href="/writing/ai-teachers"
                className={View.classes('site-btn sm', 'view-writingrecordspage')}
                style={View.style('margin-bottom:8px;')}
              >
                <ArrowLeft size={14} />
                {s.value.writingTeachersTitle}
              </a>
              <h1 className="view-writingrecordspage">{s.value.writingRecordsTitle}</h1>
            </div>
            <div className={View.classes('site-row', 'view-writingrecordspage')}>
              <button
                onClick={() => (recordFavOnly.value = false)}
                className={View.classes('site-btn sm', !recordFavOnly.value && 'primary', 'view-writingrecordspage')}
              >
                {s.value.filterAll}
              </button>
              <button
                onClick={() => (recordFavOnly.value = true)}
                className={View.classes('site-btn sm', recordFavOnly.value && 'primary', 'view-writingrecordspage')}
              >
                {s.value.filterFavorites}
              </button>
              <input
                type="search"
                placeholder={w.value.search}
                aria-label={w.value.search}
                className="view-writingrecordspage"
                value={search.value ?? ''}
                onInput={(__event) => {
                  search.value = View.inputValue(__event.currentTarget, search.value);
                }}
              />
              <select
                aria-label={w.value.service}
                className="view-writingrecordspage"
                value={service.value ?? ''}
                onChange={(__event) => {
                  service.value = View.inputValue(__event.currentTarget, service.value);
                }}
              >
                <option value="all" className="view-writingrecordspage">
                  {w.value.service}
                </option>
                <option value="lesson" className="view-writingrecordspage">
                  {s.value.tabLessons}
                </option>
                <option value="correction" className="view-writingrecordspage">
                  {s.value.writingCorrection}
                </option>
                <option value="opinion_drill">{f.value.drill}</option>
                <option value="typing_chat">{f.value.chat}</option>
              </select>
              <select
                aria-label={s.value.essayType}
                className="view-writingrecordspage"
                style={View.style('padding:5px 8px;border:1px solid #d9dce2;border-radius:8px;font-size:12.5px;')}
                value={recordKind.value ?? ''}
                onChange={(__event) => {
                  recordKind.value = View.inputValue(__event.currentTarget, recordKind.value);
                }}
              >
                <option value="all" className="view-writingrecordspage">
                  {s.value.filterAll}
                </option>
                <option value="task1" className="view-writingrecordspage">
                  {'Task 1'}
                </option>
                <option value="task2" className="view-writingrecordspage">
                  {'Task 2'}
                </option>
              </select>
            </div>
          </div>
          <div className="site-row">
            <span className="site-note">{labels.value.recent} · {rows.value.length - oldCount.value}</span>
            <span className="site-note">{labels.value.archive} · {oldCount.value}</span>
            <label><input type="checkbox" checked={showHidden.value}
              onChange={(event) => showHidden.value = event.currentTarget.checked} /> {labels.value.show}</label>
          </div>
          {failed.value && <div role="alert" className="site-alert error">{s.value.historyFailed}
            <button className="site-btn sm" onClick={() => retry.value++}>{s.value.retry}</button>
          </div>}
          <div className="site-list view-writingrecordspage">
            {!rows.value.length && <div className="site-empty">{s.value.noData}</div>}
            {rows.value.map((row) => (
              <div key={row.id} className="site-list-row view-writingrecordspage">
                <a href={row.href} style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                  <strong>{row.title.slice(0, 100)}</strong>{' '}
                  <span className="site-pill blue">{row.badge}</span>
                  <span className="site-note"> · {new Date(row.date).toLocaleDateString()}{row.legacy && ' · ' + labels.value.archive}</span>
                </a>
                <button aria-label={s.value.favorite} aria-pressed={!!row.star} onClick={row.toggle} className="site-btn sm">
                  <Star size={13} fill={row.star ? '#d97706' : 'none'} />
                </button>
                <button className="site-btn sm" onClick={row.remove}
                  aria-label={row.legacy ? (row.hidden ? labels.value.restore : labels.value.hide) : s.value.delete}>
                  {row.legacy ? row.hidden ? labels.value.restore : labels.value.hide : <Trash2 size={13} />}
                </button>
              </div>
            ))}
          </div>
        </>
      ) : (
        <LegacyWriting service={service.value} term={term.value} kind={recordKind.value}
          favorites={recordFavOnly.value} hasLocal={!!rows.value.length} />
      )}
    </section>
  );
});
export default WritingRecordsPage;
