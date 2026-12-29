import {historyActions, HistoryActions} from './historyActions'
import * as View from '../../../react/view';
import './PracticeHistory.css';
import { localeStore } from '../../../i18n';
import { siteText as t } from '../../../i18n/site';
import { siteRequest } from '../../../site/backend';
import type { Skill } from '../../../site/types';

type RecordItem = {
  id: number;
  title: string;
  created_at: string;
  answered_at?: string;
  favorited_at?: string;
  skill: Skill | 'mock';
  content?: unknown;
  answer?: unknown;
  feedback?: unknown;
};
type ViewProps = { id?: string; skill: string };
const PracticeHistory = View.component<ViewProps>(function PracticeHistory(__input) {
  const id = View.prop(__input, 'id');
  const skill = View.prop(__input, 'skill');
  const zh = View.computed(() => localeStore.value.startsWith('zh'));
  const list = View.state<RecordItem[]>([]);
  const selected = View.state<RecordItem>();
  const failed = View.state(false);
  const actions=historyActions('practice')
 const showHidden=View.state(false)
 const items=View.computed(()=>list.value.filter(r=>(showHidden.value||!actions.hidden(r))&&(skill.value==='all'||skill.value===r.skill)).sort(actions.sort))
  const bank = View.computed(() => '/practice/ai/bank?skill=' + encodeURIComponent(skill.value));

  View.watch(() => {
    const abort = new AbortController();
    const signal = abort.signal;
    failed.value = false;
    selected.value = undefined;
    const path = 'practice/history';
    const task = id.value
      ? siteRequest<RecordItem>(path + '/' + encodeURIComponent(id.value), undefined, 'GET', signal).then((value) => {
          if (!signal.aborted) selected.value = value;
        })
      : siteRequest<{ records: RecordItem[] }>(path, undefined, 'GET', signal).then((value) => {
          if (!signal.aborted) list.value = value.records;
        });
    task.catch(() => {
      if (!signal.aborted) failed.value = true;
    });
    return () => abort.abort();
  });
  return () =>
    (() => {
      const show = (value: unknown, depth = 0) => (
        <>
          {depth > 12 ? (
            <p className="view-practicehistory">{JSON.stringify(value)}</p>
          ) : (
            <>
              {Array.isArray(value) ? (
                <>
                  {View.items(value).map((entry, __index) => (
                    <View.Fragment key={View.keyFor(__index)}>
                      {<div className={View.classes('part', 'view-practicehistory')}>{show(entry, depth + 1)}</div>}
                    </View.Fragment>
                  ))}
                </>
              ) : (
                <>
                  {value && typeof value === 'object' ? (
                    <>
                      {View.items(Object.entries(value)).map(([name, entry], __index) => (
                        <View.Fragment key={View.keyFor(__index)}>
                          {
                            <>
                              {entry != null && entry !== '' && typeof entry !== 'boolean' ? (
                                <div className="view-practicehistory">
                                  <small className="view-practicehistory">{name.replaceAll('_', ' ')}</small>
                                  {show(entry, depth + 1)}
                                </div>
                              ) : null}
                            </>
                          }
                        </View.Fragment>
                      ))}
                    </>
                  ) : (
                    <p className="view-practicehistory">{String(value ?? '—')}</p>
                  )}
                </>
              )}
            </>
          )}
        </>
      );
      return (
        <>
          {id.value ? (
            <a href={bank.value} className={View.classes('site-btn sm', 'view-practicehistory')}>
              {t.value.backToBank}
            </a>
          ) : null}
          {failed.value ? (
            <p role="alert" className="view-practicehistory">
              {zh.value ? '无法读取历史练习' : 'Cannot load practice history'}
            </p>
          ) : (
            <>
              {selected.value ? (
                <>
                  <header className="view-practicehistory">
                    <h1 className="view-practicehistory">{selected.value.title || t.value[selected.value.skill]}</h1>
                    <span className={View.classes('site-note', 'view-practicehistory')}>
                      {selected.value.created_at}
                      {' · '}
                      {zh.value ? '历史记录 · 只读' : 'History · Read only'}
                    </span>
                  </header>
 <HistoryActions actions={actions} item={selected.value} source={selected.value.content}/>
                  <div className={View.classes('history-body', 'view-practicehistory')}>
                    <article className="view-practicehistory">
                      <h2 className="view-practicehistory">{zh.value ? '原题' : 'Task'}</h2>
                      {show(selected.value.content)}
                    </article>
                    <article className="view-practicehistory">
                      <h2 className="view-practicehistory">{zh.value ? '我的作答' : 'My answer'}</h2>
                      {show(selected.value.answer)}
                      {selected.value.feedback ? (
                        <>
                          <h2 className="view-practicehistory">{zh.value ? '评分与解析' : 'Assessment'}</h2>
                          {show(selected.value.feedback)}
                        </>
                      ) : null}
                    </article>
                  </div>
                </>
              ) : (
                <>
                  {list.value.some(actions.hidden)&&<button className="site-btn sm" aria-pressed={showHidden.value} onClick={()=>showHidden.value=!showHidden.value}>{zh.value?'包含已隐藏记录':'Include hidden'}</button>}
 {items.value.length ? (
                    <details className="view-practicehistory">
                      <summary className="view-practicehistory">
                        {zh.value ? '旧版练习记录' : 'Practice history'}
                        {' · '}
                        {items.value.length}
                      </summary>
                      {View.items(items.value).map((item, __index) => (
                        <View.Fragment key={View.keyFor(__index)}>
                          {
                            <a
                              href={bank.value + '&history=' + item.id}
                              className={View.classes('site-list-row', 'view-practicehistory')}
                            >
                              <span className="view-practicehistory">
                                {actions.starred(item)?'★ ':''}
                                {t.value[item.skill]}
                                {' · '}
                                {item.title || item.id}
                              </span>
                              <span className={View.classes('site-note', 'view-practicehistory')}>
                                {item.created_at.slice(0, 10)}
                              </span>
                            </a>
                          }
                        </View.Fragment>
                      ))}
                    </details>
                  ) : null}
                </>
              )}
            </>
          )}
        </>
      );
    })();
});
export default PracticeHistory;
