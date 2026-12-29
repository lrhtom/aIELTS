import * as View from '../../react/view';
import { Check, X, ArrowUpRight, Sparkles } from 'lucide-react';
import { navigate } from '../../router';
import { localeStore } from '../../i18n';
import { teacherText as t } from '../../i18n/teacher';
import { links } from './navigation';

import { useSignals } from '@preact/signals-react/runtime';
import type { TutorSession } from './tutorSession';

export function QuickStudy({ session }: { session: TutorSession }) {
  useSignals();
  const { study, extSnapshot, showStatsCard, showTodoPanel, quickTodo, addQuickTodo } = session;

  return (
    <>
      {' '}
      {showTodoPanel.value ? (
        <div role="region" aria-label={t.value.task} className="example-box">
          <div className="box-head">
            <Check />
            {localeStore.value.startsWith('zh')
              ? '快捷待办（与学生端同步）'
              : 'Quick Todos (synced with Home)'}{' '}
            <button onClick={() => (showTodoPanel.value = false)}>
              <X />
            </button>
          </div>
          <div style={View.style('padding:12px 16px;display:grid;gap:8px;')}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                addQuickTodo();
              }}
              style={View.style('display:flex;gap:8px;')}
            >
              <input
                placeholder={t.value.task}
                style={View.style(
                  'flex:1;border:1px solid #d9dce2;border-radius:8px;padding:6px 10px;font-size:13.5px;',
                )}
                value={quickTodo.value ?? ''}
                onInput={(event) => {
                  quickTodo.value = View.inputValue(event.currentTarget, quickTodo.value);
                }}
              />
              <button type="submit" disabled={!quickTodo.value.trim()} className="solid">
                {t.value.create}
              </button>
            </form>
            {View.items(study.tasks.slice(0, 6)).length ? (
              View.items(study.tasks.slice(0, 6)).map((item, idx) => (
                <View.Fragment key={idx}>
                  <label
                    style={View.style(
                      'display:flex;align-items:center;gap:8px;font-size:14px;cursor:pointer;',
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={item.done}
                      onChange={() => (study.tasks[idx]!.done = !item.done)}
                    />
                    <span
                      style={{
                        ...View.style(item.done ? 'text-decoration:line-through;color:#667085;' : ''),
                      }}
                    >
                      {item.text}
                    </span>
                  </label>
                </View.Fragment>
              ))
            ) : (
              <p className="muted">{t.value.nothing}</p>
            )}
          </div>
        </div>
      ) : null}
      {showStatsCard.value ? (
        <div role="status" aria-label={t.value.snapshotTitle} className="example-box">
          <div className="box-head">
            <Sparkles />
            {localeStore.value.startsWith('zh')
              ? '本地学习快照（只读）'
              : 'Local Study Snapshot (read-only)'}{' '}
            <button onClick={() => (showStatsCard.value = false)}>
              <X />
            </button>
          </div>
          <p style={View.style('font-size:14px;')}>
            {localeStore.value.startsWith('zh')
              ? `待办 ${study.tasks.filter((x) => !x.done).length} 项 · 生词 ${study.words.length} 个 · 学习计划 ${extSnapshot.plans.length} 个 · 写作草稿 ${extSnapshot.writingDrafts.length} 篇 · AT 余额 ${extSnapshot.atBalance.toLocaleString()}`
              : `Tasks: ${study.tasks.filter((x) => !x.done).length} · Words: ${study.words.length} · Plans: ${extSnapshot.plans.length} · Writing drafts: ${extSnapshot.writingDrafts.length} · AT: ${extSnapshot.atBalance.toLocaleString()}`}
          </p>
          <div className="next-actions" style={View.style('padding:0 19px 14px;margin:0;')}>
            <button onClick={() => navigate(links.words)} className="stroke">
              {t.value.words}
              <ArrowUpRight />
            </button>
            <button onClick={() => navigate(links.tasks)} className="stroke">
              {t.value.tasks}
              <ArrowUpRight />
            </button>
            <button onClick={() => navigate(links.mock)} className="stroke">
              {t.value.mock}
              <ArrowUpRight />
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
