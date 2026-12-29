import * as View from '../../react/view';
import { siteText as s } from '../../i18n/site';
import { examText as e } from '../../i18n/exam';
import { paperOptionsText as t } from '../../i18n/paperOptions';
import { todayIsoDate } from '../../site/storage';
import type { LearningPlan } from '../../site/types';
import { hasWordLimit, missingVocabulary, planVocabulary, setWordLimit, usesVocabulary, type PaperConfig } from '../../site/paperOptions';

type Props = { config: PaperConfig; plans: LearningPlan[] };
const ExamVocabularyConfig = View.component<Props>(function ExamVocabularyConfig(input) {
  const config = View.prop(input, 'config');
  const plans = View.prop(input, 'plans');
  const sorted = View.computed(() => [...plans.value].sort((a, b) =>
    Number(b.favorite) - Number(a.favorite) || (b.favoritedAt ?? 0) - (a.favoritedAt ?? 0),
  ));
  const selected = View.state('');
  const message = View.state('');

  function importWords() {
    const plan = sorted.value.find((item) => item.id === selected.value) ?? sorted.value[0];
    if (!plan) return;
    const { lines, skipped } = planVocabulary(plan, todayIsoDate());
    if (!lines.length) {
      message.value = e.value.noPlan;
      return;
    }
    config.value.customVocab = lines.join('\n');
    message.value = t.value.imported.replace('{n}', String(lines.length)).replace('{m}', String(skipped));
  }

  return () => {
    const c = config.value;
    const allowed = 'questionType' in c ? 4 : 3;
    const range = c.wordCountMin === c.wordCountMax ? t.value.exact : t.value.range;
    return (
      <>
        {hasWordLimit(c) && (
          <div className="paper-limits">
            <div className="site-row">
              <strong>{s.value.wordLimit}</strong>
              <span aria-live="polite" className="site-note">
                {range.replace('{n}', String(c.wordCountMin)).replace('{m}', String(c.wordCountMax))}
              </span>
            </div>
            {(['wordCountMin', 'wordCountMax'] as const).map((key) => (
              <label key={key}>
                {key === 'wordCountMin' ? e.value.min : e.value.max}
                <input type="range" min={1} max={allowed} step={1} value={c[key]}
                  onChange={(event) => setWordLimit(c, key, event.currentTarget.valueAsNumber)} />
                <output>{c[key]}</output>
              </label>
            ))}
          </div>
        )}
        <label className="paper-switch">
          <span>{t.value.fun}<small>{t.value.funHint}</small></span>
          <input role="switch" type="checkbox" checked={c.absurdMode}
            onChange={(event) => { c.absurdMode = event.currentTarget.checked; }} />
        </label>
        {c.mode === 'single' && (
          <>
            <label className="paper-switch">
              <span>{t.value.vocab}<small>{t.value.vocabHint}</small></span>
              <input type="checkbox" role="switch" checked={usesVocabulary(c)}
                onChange={(event) => { c.useCustomVocab = event.currentTarget.checked; }} />
            </label>
            {usesVocabulary(c) && (
              <div className="site-field">
                {sorted.value.length > 0 && (
                  <div className="paper-import">
                    <select aria-label={s.value.importPlanVocab} value={selected.value || sorted.value[0]?.id}
                      onChange={(event) => { selected.value = event.currentTarget.value; message.value = ''; }}>
                      {sorted.value.map((plan) => <option key={plan.id} value={plan.id}>{plan.name}</option>)}
                    </select>
                    <button className="site-btn" type="button" onClick={importWords}>{t.value.import}</button>
                  </div>
                )}
                <textarea aria-label={t.value.vocab} rows={4} value={c.customVocab}
                  onChange={(event) => { c.customVocab = event.currentTarget.value; message.value = ''; }} />
                {message.value && <span className="site-note" role="status">{message.value}</span>}
                {missingVocabulary(c) && <span className="site-note">{t.value.noVocab}</span>}
              </div>
            )}
          </>
        )}
      </>
    );
  };
});
export default ExamVocabularyConfig;
