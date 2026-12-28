import * as View from '../lib/react/view';
import MediaPicker from '../lib/components/MediaPicker';
import type { MediaItem } from '../lib/api';
type ViewProps = {};
const MediaPickerHarness = View.component<ViewProps>(function MediaPickerHarness(__input) {
  // Test harness: the picker's open state belongs to its parent, so closing is only observable from a parent that binds it.
  const open = View.state(true);
  const chosen = View.state('');

  function onchoose(item: MediaItem): Promise<void> {
    chosen.value = item.sha256;
    return Promise.resolve();
  }
  return () => (
    <>
      <div data-testid="harness-open">{open.value ? 'open' : 'closed'}</div>
      <div data-testid="harness-chosen">{chosen.value}</div>
      <MediaPicker
        deckId="deck-1"
        onchoose={onchoose}
        testId="picker"
        open={open.value}
        bind_open={(__next) => {
          open.value = __next;
        }}
      />
    </>
  );
});
export default MediaPickerHarness;
