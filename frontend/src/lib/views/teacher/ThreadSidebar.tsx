import { progressText } from '../../i18n/tutorProgress';
import * as View from '../../react/view';
import { MessageSquare, ShieldCheck, PanelLeft, Search, SquarePen, Trash2 } from 'lucide-react';
import { authStore } from '../../auth';
import { teacherText as t } from '../../i18n/teacher';

import ModeSwitch from '../../components/shell/ModeSwitch';
import SidebarAccountBar from '../../components/shell/SidebarAccountBar';
import Mark from './Mark';

import { useSignals } from '@preact/signals-react/runtime';
import type { TutorSession } from './tutorSession';

export function ThreadSidebar({ session }: { session: TutorSession }) {
  useSignals();
  const {
    study,
    extSnapshot,
    renameThread,
    sampleIndex,
    threadId,
    search,
    query,

    searchBox,
    thread,

    results,
    matches,
    select,
    find,
    toggleMenu,
  } = session;

  return (
    <>
      {' '}
      <aside className="rail">
        <div className="rail-top">
          <a href="/" title={t.value.back}>
            <Mark />
            <b>{t.value.brand}</b>
          </a>
          <button aria-label={t.value.menu} onClick={toggleMenu} className="icon">
            <PanelLeft />
          </button>
        </div>
        <div className="rail-scroll">
          <button onClick={() => select()} className="rail-item">
            <SquarePen />
            {t.value.newChat}
          </button>
          <button onClick={find} className="rail-item">
            <Search />
            {t.value.search}
          </button>
          {search.value ? (
            <input
              type="search"
              placeholder={t.value.search}
              aria-label={t.value.search}
              className="find"
              ref={(node) => {
                searchBox.value = node ?? undefined;
              }}
              value={query.value ?? ''}
              onInput={(event) => {
                query.value = View.inputValue(event.currentTarget, query.value);
              }}
            />
          ) : null}
          {results.value.length ? (
            <>
              <h3>{t.value.recent}</h3>
              {View.items(results.value).map((chat) => (
                <View.Fragment key={chat.id}>
                  <div className={View.classes('recent', threadId.value === chat.id && 'active')}>
                    <button onClick={() => select(chat.sample, chat)} className="rail-item">
                      {session.turns.get(chat.id)?.tools.pendingApproval.value ? (
                        <ShieldCheck aria-label={progressText.value.activity.confirming} />
                      ) : session.turns.get(chat.id)?.pending.value ? (
                        <span className="activity-ring" role="status" aria-label={progressText.value.running} />
                      ) : <MessageSquare />}
                      <span>{chat.title ?? chat.messages[0]?.content}</span>
                    </button>
                    <button
                      aria-label={t.value.rename}
                      onClick={() => renameThread(chat)}
                      className="icon delete"
                    >
                      <SquarePen />
                    </button>
                    <button
                      aria-label={t.value.remove}
                      onClick={() => {
                        if (!confirm(t.value.confirm)) return;
                        session.turns.forget(chat.id);
                        if (threadId.value === chat.id) select();
                        study.threads = study.threads.filter((item) => item.id !== chat.id);
                      }}
                      className="icon delete"
                    >
                      <Trash2 />
                    </button>
                  </div>
                </View.Fragment>
              ))}
            </>
          ) : null}
          {matches.value.length ? (
            <>
              <h3>{t.value.examples}</h3>
              {View.items(matches.value).map(({ item, index }) => (
                <View.Fragment key={index}>
                  <button
                    onClick={() => select(index)}
                    className={View.classes(
                      'rail-item example-link',
                      !thread.value && sampleIndex.value === index && 'active',
                    )}
                  >
                    <MessageSquare />
                    <span>{item.title}</span>
                  </button>
                </View.Fragment>
              ))}
            </>
          ) : (
            <>{!results.value.length ? <p className="muted">{t.value.empty}</p> : null}</>
          )}
        </div>
        <SidebarAccountBar
          role={authStore.value.user?.role === 'admin' ? 'admin' : 'student'}
          displayName={extSnapshot.goals.displayName}
          avatar={extSnapshot.goals.avatar}
          balance={extSnapshot.atBalance}
        />
        <ModeSwitch teacher={true} />
      </aside>
    </>
  );
}
