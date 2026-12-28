import * as View from '../../../react/view';
import './WritingRecordsPage.css';
import { ArrowLeft, Star, Trash2 } from 'lucide-react';
import { siteText as s } from '../../../i18n/site';
import { routeStore } from '../../../router';
import { writingText as w } from '../../../i18n/writing';
import LegacyWriting from './LegacyWriting';
import type { ExtendedSiteState } from '../../../site/types';
type ViewProps = { ext: ExtendedSiteState };
const WritingRecordsPage = View.component<ViewProps>(function WritingRecordsPage(__input) {
  const ext = View.prop(__input, 'ext');
  const recordFavOnly = View.state(false);
  const recordKind = View.state<'all' | 'task1' | 'task2'>('all');
  const service = View.state<'all' | 'lesson' | 'correction'>('all');
  const search = View.state('');
  const term = View.computed(() => search.value.trim().toLowerCase());
  const detail = View.computed(() => routeStore.value.query.legacy !== undefined);
  const corrections = View.computed(() =>
    ext.value.writingDrafts.filter((draft) => {
      if (!draft.feedback || (recordFavOnly.value && !draft.favorite)) return false;
      if (service.value === 'lesson' || !(draft.prompt || draft.topic).toLowerCase().includes(term.value)) return false;
      const kind = ['task1', 'full_t1'].includes(draft.taskKind) ? 'task1' : 'task2';
      return recordKind.value === 'all' || kind === recordKind.value;
    }),
  );
  const filteredLessons = View.computed(() =>
    ext.value.writingLessons.filter((l) => {
      if (service.value === 'correction' || !l.title.toLowerCase().includes(term.value)) return false;
      if (recordFavOnly.value && !l.favorite) return false;
      if (recordKind.value !== 'all' && l.kind !== recordKind.value) return false;
      return true;
    }),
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
                      href={'/writing/correction?id=' + encodeURIComponent(draft.id) + '&from=records'}
                      className="view-writingrecordspage"
                    >
                      <strong className="view-writingrecordspage">{(draft.prompt || draft.topic).slice(0, 100)}</strong>{' '}
                      <span className={View.classes('site-pill blue', 'view-writingrecordspage')}>
                        {s.value.writingCorrection}
                      </span>
                    </a>
                    <button
                      aria-label={s.value.favorite}
                      aria-pressed={!!draft.favorite}
                      onClick={() => (draft.favorite = !draft.favorite)}
                      className={View.classes('site-btn sm', 'view-writingrecordspage')}
                    >
                      <Star size={13} fill={draft.favorite ? '#d97706' : 'none'} />
                    </button>
                  </div>
                }
              </View.Fragment>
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
                        onClick={() => (lesson.favorite = !lesson.favorite)}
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
        hasLocal={!!(corrections.value.length || filteredLessons.value.length)}
      />
    </section>
  );
});
export default WritingRecordsPage;
