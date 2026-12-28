import * as View from '../lib/react/view';
import CardFrame from '../lib/components/CardFrame';
type ViewProps = { html?: string };
const CardFrameHarness = View.component<ViewProps>(function CardFrameHarness(__input) {
  const html = View.prop(__input, 'html', () => '<p>one</p>' as const);

  const current = View.state(html.value);
  const faceCss = '#qa{font-size:1rem}';
  const shown = View.state(false);
  return () => (
    <>
      <CardFrame
        html={current.value}
        css={faceCss}
        bodyClass="card"
        side="question"
        mediaBase="/fm/token/"
        title="Card face"
        shown={shown.value}
        bind_shown={(__next) => {
          shown.value = __next;
        }}
      />
      <span data-testid="harness-shown">{String(shown.value)}</span>
      <button type="button" data-testid="harness-next" onClick={() => (current.value = '<p>two</p>')}>
        {'next'}
      </button>
    </>
  );
});
export default CardFrameHarness;
