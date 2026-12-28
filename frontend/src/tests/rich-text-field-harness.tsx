import * as View from '../lib/react/view';
import RichTextField from '../lib/components/RichTextField';
type ViewProps = {};
const RichTextFieldHarness = View.component<ViewProps>(function RichTextFieldHarness(__input) {
  // Test harness: the media base arrives after the field mounted, which needs a parent that owns the props.
  const value = View.state('<p>start</p>');
  const mediaBase = View.state('');
  return () => (
    <>
      <RichTextField
        value={value.value}
        label="Front"
        testId="field"
        mediaBase={mediaBase.value}
        onvalue={(next) => (value.value = next)}
      />
      <button type="button" data-testid="harness-base" onClick={() => (mediaBase.value = '/fm/token/')}>
        {'base'}
      </button>
    </>
  );
});
export default RichTextFieldHarness;
