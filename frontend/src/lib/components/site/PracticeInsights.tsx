import * as View from '../../react/view';
import { siteText as s } from '../../i18n/site';
import { platformText as t } from '../../i18n/platform';
import { localeStore } from '../../i18n';
import { studentData } from '../../site/student';
import { authStore } from '../../auth';
import { skills, type Study } from '../../views/teacher/study';
import { currentPart } from '../../views/teacher/exams';
import { overallBand } from '../../views/site/pages/MockPaper';
import { todayIsoDate } from '../../site/storage';
import type { Result } from '../../site/platformStats';
import type { LearningPlan } from '../../site/types';

export const SyncMessage = View.component(function SyncMessage() {
  const data = studentData();
  return () => (
    <span role="status">
      {data.storageError
        ? t.value.storage
        : !authStore.value.user
          ? s.value.dashSubtitle
          : data.issue
            ? t.value[data.issue]
            : !data.ready || ('pending' in data && data.pending)
              ? t.value.pending
              : t.value.synced}
    </span>
  );
});

export default View.component<{
  results: Result[];
  plans: LearningPlan[];
  exams: Study['exams'];
}>(function PracticeInsights(input) {
  const rows = View.prop(input, 'results'),
    plans = View.prop(input, 'plans'),
    exams = View.prop(input, 'exams');
  const skill = View.state<string>('reading'),
    planID = View.state('');
  const plan = View.computed(() => plans.value.find((p) => p.id === planID.value) ?? plans.value[0]);
  const dates = View.computed(() => {
    const days = new Map<string, LearningPlan['words']>();
    for (const word of plan.value?.words ?? []) {
      const day = todayIsoDate(new Date(word.fsrs.dueAt));
      if (!days.has(day)) days.set(day, []);
      days.get(day)!.push(word);
    }
    return [...days].sort(([a], [b]) => a.localeCompare(b));
  });
  const history = View.computed(() =>
    skill.value === 'mock'
      ? exams.value
          .map((exam) => {
            const done = !currentPart(exam);
            return {
              done,
              at: exam.created,
              href: '/mock/' + encodeURIComponent(exam.id) + (done ? '/result' : ''),
              title: exam.name,
              score: done ? String(overallBand(exam.parts) ?? '') : '',
              graded: false,
            };
          })
          .sort((a, b) => b.at - a.at)
      : rows.value.filter((r) => r.skill === skill.value),
  );
  return () => (
    <section className="site-section">
      <h2>{t.value.history}</h2>
      <p className="site-note">{t.value.scope}</p>
      <div className="site-tabs">
        {[...skills, 'mock', 'groupVocab'].map((key) => (
          <button className="site-tab" key={key} aria-pressed={skill.value === key} onClick={() => (skill.value = key)}>
            {s.value[key as keyof typeof s.value]}
          </button>
        ))}
      </div>
      {skill.value === 'groupVocab' ? (
        plan.value ? (
          <>
            <label className="site-field">
              {s.value.plans}
              <select value={plan.value.id} onChange={(e) => (planID.value = e.currentTarget.value)}>
                {plans.value.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="site-row">
              {t.value.memory.map((text, index) => (
                <span key={index} className="site-pill">
                  {text} · {plan.value!.words.filter((w) => w.fsrs.state === index).length}
                </span>
              ))}
            </div>
            <h3>{s.value.dueWords}</h3>
            {dates.value.map(([day, words]) => (
              <details key={day} className="site-panel">
                <summary>
                  {day} · {words.length}
                </summary>
                {words.map((w) => (
                  <p key={w.id}>
                    <strong>{w.word}</strong> · {w.meaning} · {t.value.memory[w.fsrs.state]}
                  </p>
                ))}
              </details>
            ))}
            <a className="site-btn" href={'/vocabulary/plans/' + encodeURIComponent(plan.value.id)}>
              {s.value.open}
            </a>
          </>
        ) : (
          <a href="/vocabulary/plans">{s.value.plans}</a>
        )
      ) : (
        <div className="site-list">
          {history.value.length ? (
            history.value.map((row) => (
              <a className="site-list-row" href={row.href} key={row.href}>
                <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                  {row.at ? new Date(row.at).toLocaleDateString(localeStore.value) + ' · ' : ''}
                  {row.title.slice(0, 100)}
                </span>
                <strong style={{ whiteSpace: 'nowrap' }}>
                  {!row.done ? t.value.draft : row.score || (row.graded ? t.value.unscored : t.value.ungraded)}
                </strong>
              </a>
            ))
          ) : (
            <p>{s.value.noData}</p>
          )}
        </div>
      )}
    </section>
  );
});
