import * as View from '../../react/view';
import './ExamMarkedText.css';
type ViewProps = { text: string; highlights: string[] };
const ExamMarkedText = View.component<ViewProps>(function ExamMarkedText(__input) {
  const text = View.prop(__input, 'text');
  const highlights = View.prop(__input, 'highlights');

  // Match literal spans only. Both the source and the selected text can come from a Workflow.
  const spans = View.computed(() => {
    const needles = highlights.value.map((item) => item.trim().toLowerCase()).filter(Boolean);
    if (!needles.length) return [{ text: text.value, marked: false }];
    const source = text.value.toLowerCase();
    let start = 0;
    const pieces = [];
    while (start < text.value.length) {
      const next = needles
        .map((needle) => ({ index: source.indexOf(needle, start), length: needle.length }))
        .filter(({ index }) => index >= 0)
        .sort((a, b) => a.index - b.index || b.length - a.length)[0];
      if (!next) {
        pieces.push({ text: text.value.slice(start), marked: false });
        break;
      }
      if (next.index > start) pieces.push({ text: text.value.slice(start, next.index), marked: false });
      start = next.index + next.length;
      pieces.push({ text: text.value.slice(next.index, start), marked: true });
    }
    return pieces;
  });
  return () => (
    <>
      {View.items(spans.value).map((span, __index) => (
        <View.Fragment key={View.keyFor(__index)}>
          {<>{span.marked ? <mark className="view-exammarkedtext">{span.text}</mark> : <>{span.text}</>}</>}
        </View.Fragment>
      ))}
    </>
  );
});
export default ExamMarkedText;
