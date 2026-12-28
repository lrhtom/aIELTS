import * as View from '../../react/view';
import { siteText as s } from '../../i18n/site';
import { examText as e } from '../../i18n/exam';
import { validWordRange } from '../../site/paperWorkflow';
import type { ReadingConfig, ListeningConfig, LearningPlan } from '../../site/types';
type ViewProps = { config: ReadingConfig | ListeningConfig; plans: LearningPlan[] };
const ExamVocabularyConfig = View.component<ViewProps>(function ExamVocabularyConfig(__input) {
  const config = View.prop(__input, 'config');
  const plans = View.prop(__input, 'plans');
  const max = View.computed(() => ('questionType' in config.value ? 4 : 3));
  const selected = View.state('');
  const message = View.state('');

  function importWords() {
    const plan = plans.value.find((p) => p.id === selected.value) ?? plans.value[0];
    if (!plan?.words.length) {
      message.value = e.value.noPlan;
      return;
    }
    config.value.customVocab = plan.words.map((w) => w.word + ' - ' + w.meaning).join('\n');
    message.value = s.value.importPlanVocab + ' · ' + plan.words.length;
  }
  return () => (
    <>
      <label className="site-field">
        <span>{e.value.customName}</span>
        <input
          maxLength={100}
          value={config.value.customName ?? ''}
          onInput={(__event) => {
            config.value.customName = View.inputValue(__event.currentTarget, config.value.customName);
          }}
        />
      </label>
      <div className="site-grid-2">
        <label className="site-field">
          <span>
            {s.value.wordLimit}
            {' · '}
            {e.value.min}
          </span>
          <input
            type="number"
            min="1"
            max={max.value}
            value={config.value.wordCountMin ?? ''}
            onInput={(__event) => {
              config.value.wordCountMin = View.inputValue(__event.currentTarget, config.value.wordCountMin);
            }}
          />
        </label>
        <label className="site-field">
          <span>
            {s.value.wordLimit}
            {' · '}
            {e.value.max}
          </span>
          <input
            type="number"
            min="1"
            max={max.value}
            value={config.value.wordCountMax ?? ''}
            onInput={(__event) => {
              config.value.wordCountMax = View.inputValue(__event.currentTarget, config.value.wordCountMax);
            }}
          />
        </label>
      </div>
      {!validWordRange(config.value) ? (
        <p role="alert" className="site-alert error">
          {e.value.range.replace('{max}', String(max.value))}
        </p>
      ) : null}
      <div className="site-field">
        <div className="site-row" style={View.style('justify-content:space-between;')}>
          <span>{s.value.customVocab}</span>
          <div className="site-row">
            <select
              aria-label={s.value.importPlanVocab}
              style={View.style('width:auto;max-width:100%;padding:4px 8px;font-size:12px;')}
              value={selected.value ?? ''}
              onChange={(__event) => {
                selected.value = View.inputValue(__event.currentTarget, selected.value);
              }}
            >
              {View.items(plans.value).map((plan, __index) => (
                <View.Fragment key={View.keyFor(__index)}>{<option value={plan.id}>{plan.name}</option>}</View.Fragment>
              ))}
            </select>
            <button type="button" disabled={!plans.value.length} onClick={importWords} className="site-btn sm">
              {s.value.importPlanVocab}
            </button>
          </div>
        </div>
        <textarea
          aria-label={s.value.customVocab}
          rows={3}
          value={config.value.customVocab ?? ''}
          onInput={(__event) => {
            config.value.customVocab = View.inputValue(__event.currentTarget, config.value.customVocab);
          }}
        />
        {message.value ? (
          <p role="status" className="site-note">
            {message.value}
          </p>
        ) : null}
      </div>
    </>
  );
});
export default ExamVocabularyConfig;
