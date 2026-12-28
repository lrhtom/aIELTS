import * as View from '../../../react/view';
import './WritingOptions.css';
import { writingText as w } from '../../../i18n/writing';
type ViewProps = {
  sample: boolean;
  instructions: string;
  disabled?: boolean;
};
const WritingOptions = View.component<ViewProps>(function WritingOptions(__input) {
  const sample = View.prop(__input, 'sample');
  const instructions = View.prop(__input, 'instructions');
  const disabled = View.prop(__input, 'disabled', () => false);
  return () => (
    <div className={View.classes('options', 'view-writingoptions')}>
      <div className={View.classes('site-row', 'view-writingoptions')}>
        <button
          disabled={disabled.value}
          aria-pressed={!sample.value}
          onClick={() => (sample.value = false)}
          className={View.classes('site-btn sm', !sample.value && 'primary', 'view-writingoptions')}
        >
          {w.value.generate}
        </button>
        <button
          disabled={disabled.value}
          aria-pressed={sample.value}
          onClick={() => (sample.value = true)}
          className={View.classes('site-btn sm', sample.value && 'primary', 'view-writingoptions')}
        >
          {w.value.sample}
        </button>
      </div>
      {sample.value ? (
        <p className={View.classes('site-note', 'view-writingoptions')}>{w.value.sampleHint}</p>
      ) : (
        <label className={View.classes('site-field', 'view-writingoptions')}>
          <span className="view-writingoptions">{w.value.instructions}</span>
          <textarea
            rows={2}
            maxLength={1500}
            disabled={disabled.value}
            className="view-writingoptions"
            value={instructions.value ?? ''}
            onInput={(__event) => {
              instructions.value = View.inputValue(__event.currentTarget, instructions.value);
            }}
          />
        </label>
      )}
    </div>
  );
});
export default WritingOptions;
