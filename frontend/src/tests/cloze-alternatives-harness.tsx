import * as View from '../lib/react/view';
import ClozeAlternativesEditor from '../lib/components/ClozeAlternativesEditor';
type ViewProps = {
  textFieldValue?: string;
  metaValue?: string;
  onchange?: (next: string) => void;
};
const ClozeAlternativesHarness = View.component<ViewProps>(function ClozeAlternativesHarness(__input) {
  const textFieldValue = View.prop(__input, 'textFieldValue', () => '{{c1::Paris}}' as const);
  const metaValue = View.prop(__input, 'metaValue', () => '' as const);
  const onchange = View.prop(__input, 'onchange', () => () => {});

  const text = View.state(textFieldValue.value);

  const meta = View.state(metaValue.value);
  return () => (
    <>
      <input
        data-testid="harness-text"
        value={text.value}
        onInput={(event) => (text.value = event.currentTarget.value)}
      />
      <ClozeAlternativesEditor textFieldValue={text.value} metaValue={meta.value} onchange={onchange.value} />
      <button type="button" data-testid="harness-change-text" onClick={() => (text.value = '{{c1::Rome}}')}>
        {'\n  Change text\n'}
      </button>
    </>
  );
});
export default ClozeAlternativesHarness;
