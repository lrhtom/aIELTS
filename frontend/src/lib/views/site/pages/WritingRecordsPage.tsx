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
  skill: string;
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
  const failed = View.state(false);
  const retry = View.state(0);
  View.watch(() => {
    const account = authStore.value.user?.id;
    void retry.value;
    history.value = [];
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
    return () => controller.abort();
  });
  const actions=historyActions('practice')
 function toggleFavorite(item:{favorite?:boolean;favoritedAt?:number}){
 item.favorite=!item.favorite
 item.favoritedAt=item.favorite?Date.now():undefined
 }
 function starOrder(a:{favorite?:boolean;favoritedAt?:number},b:{favorite?:boolean;favoritedAt?:number}){
 return (b.favorite?b.favoritedAt??1:0)-(a.favorite?a.favoritedAt??1:0)
 }
 const practice = View.computed(() => history.value.filter((record) =>
    recordKind.value !== 'task1' && (service.value === 'all' || service.value === record.service_type)
    && !actions.hidden(record) &&(!recordFavOnly.value || actions.starred(record)) && record.title.toLowerCase().includes(term.value),
  ).sort(actions.sort));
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
  const corrections = View.computed(() =>
    ext.value.writingDrafts.filter((draft) => {
      const category = serviceFor(draft.taskKind);
      if (category === 'lesson' || (category === 'correction' && !draft.feedback && !draft.submittedAt)) return false;
      if (recordFavOnly.value && !draft.favorite) return false;
      if (service.value !== 'all' && service.value !== category) return false;
      if (!(draft.prompt + ' ' + draft.topic).toLowerCase().includes(term.value)) return false;
      const kind = ['task1', 'full_t1'].includes(draft.taskKind) ? 'task1' : 'task2';
      return recordKind.value === 'all' || kind === recordKind.value;
    }).sort((a,b)=>starOrder(a,b)||b.updatedAt-a.updatedAt),
  );
  const filteredLessons = View.computed(() =>
    ext.value.writingLessons.filter((l) => {
      if ((service.value !== 'all' && service.value !== 'lesson') || !l.title.toLowerCase().includes(term.value)) return false;
      if (recordFavOnly.value && !l.favorite) return false;
      if (recordKind.value !== 'all' && l.kind !== recordKind.value) return false;
      return true;
    }).sort((a,b)=>starOrder(a,b)||b.createdAt-a.createdAt),
  );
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
          <div className={View.classes('site-list', 'view-writingrecordspage')}>
            {View.items(corrections.value).map((draft, __index) => (
              <View.Fragment key={View.keyFor(draft.id)}>
                {
                  <div className={View.classes('site-list-row', 'view-writingrecordspage')}>
                    <a
                      href={url(draft)}
                      className="view-writingrecordspage"
                    >
                      <strong className="view-writingrecordspage">{(draft.prompt || draft.topic).slice(0, 100)}</strong>{' '}
                      <span className={View.classes('site-pill blue', 'view-writingrecordspage')}>
                        {badge(draft)}
                      </span>
                      <span className="site-note"> · {new Date(draft.updatedAt).toLocaleDateString()}</span>
                    </a>
                    <button
                      aria-label={s.value.favorite}
                      aria-pressed={!!draft.favorite}
                      onClick={() => toggleFavorite(draft)}
                      className={View.classes('site-btn sm', 'view-writingrecordspage')}
                    >
                      <Star size={13} fill={draft.favorite ? '#d97706' : 'none'} />
                    </button>
 <button className="site-btn sm" aria-label={s.value.delete} onClick={()=>{
 if(!confirm(s.value.confirmDelete))return
 ext.value.writingDrafts=ext.value.writingDrafts.filter(entry=>entry.id!==draft.id)
 delete ext.value.bankFavorites['wr:'+draft.id]
 if(ext.value.bankTemplates.writing==='wr:'+draft.id)delete ext.value.bankTemplates.writing
 }}><Trash2 size={13}/></button>

                  </div>
                }
              </View.Fragment>
            ))}
            {failed.value && <div role="alert" className="site-alert error">{s.value.loadFailed}
              <button className="site-btn sm" onClick={() => retry.value++}>{s.value.retry}</button>
            </div>}
            {practice.value.map((record) => (
              <a key={record.id} className="site-list-row" href={'/practice/ai/bank?skill=writing&history=' + encodeURIComponent(record.id)}>
                <strong>{record.title}</strong>
                <span className="site-pill blue">{record.service_type === 'opinion_drill' ? f.value.drill : f.value.chat}</span>
                <span className="site-note">{record.created_at.slice(0, 10)}</span>
              </a>
            ))}
            {View.items(filteredLessons.value).map((lesson, __index) => (
              <View.Fragment key={View.keyFor(lesson.id)}>
                {
                  <div className={View.classes('site-list-row', 'view-writingrecordspage')}>
                    <a
                      href={
                        (lesson.kind === 'task1' ? '/writing/task1-ai-teacher/lesson' : '/writing/ai-teacher/lesson') +
                        '?record=' +
                        encodeURIComponent(lesson.id)
                      }
                      className="view-writingrecordspage"
                    >
                      <strong className="view-writingrecordspage">{lesson.title}</strong>{' '}
                      <span className={View.classes('site-pill blue', 'view-writingrecordspage')}>{lesson.kind}</span>
                    </a>
                    <div className={View.classes('site-row', 'view-writingrecordspage')}>
                      <button
                        aria-label={s.value.favorite}
                        onClick={() => toggleFavorite(lesson)}
                        className={View.classes('site-btn sm', 'view-writingrecordspage')}
                      >
                        <Star
                          size={13}
                          fill={lesson.favorite ? '#d97706' : 'none'}
                          color={lesson.favorite ? '#d97706' : 'currentColor'}
                        />
                      </button>
                      <button
                        aria-label={s.value.delete}
                        onClick={() => {
                          if (!confirm(s.value.confirmDelete)) return;
                          ext.value.writingLessons = ext.value.writingLessons.filter((item) => item.id !== lesson.id);
                        }}
                        className={View.classes('site-btn sm', 'view-writingrecordspage')}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                }
              </View.Fragment>
            ))}
          </div>
        </>
      ) : null}
      <LegacyWriting
        service={service.value}
        term={term.value}
        kind={recordKind.value}
        favorites={recordFavOnly.value}
        hasLocal={!!(corrections.value.length || filteredLessons.value.length || practice.value.length)}
      />
    </section>
  );
});
export default WritingRecordsPage;
