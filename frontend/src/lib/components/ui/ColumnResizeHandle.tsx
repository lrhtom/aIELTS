import * as View from '../../react/view';

/**
 * The divider on the left edge of a fixed-width list column, dragged to resize that column.
 *
 * The lists that use it put one flexible column first and right-align the fixed columns after it, so a column's left
 * edge is the divider the user grabs: moving it left by some pixels widens the column by the same amount and the
 * flexible column gives the space up. The divider therefore follows the pointer. Arrow keys move it in 16px steps for
 * keyboard users, and a double click or Home restores the column's default width.
 */
interface Props {
  /** Current width in px. */
  width: number;
  min: number;
  max: number;
  /** Accessible name, naming the column the divider resizes. */
  label: string;
  /** Receives every new width while the divider moves. */
  onresize: (width: number) => void;
  /** Called once when a drag or a key press ends, so the caller can persist the width. */
  oncommit?: () => void;
  /** Restores the default width. */
  onreset: () => void;
  testId?: string;
}
type ViewProps = Props;
const ColumnResizeHandle = View.component<ViewProps>(function ColumnResizeHandle(__input) {
  const width = View.prop(__input, 'width');
  const min = View.prop(__input, 'min');
  const max = View.prop(__input, 'max');
  const label = View.prop(__input, 'label');
  const onresize = View.prop(__input, 'onresize');
  const oncommit = View.prop(__input, 'oncommit');
  const onreset = View.prop(__input, 'onreset');
  const testId = View.prop(__input, 'testId');

  const KEY_STEP = 16;

  let dragStartX = 0;
  let dragStartWidth = 0;
  const dragging = View.state(false);

  function clamp(value: number): number {
    return Math.round(Math.min(max.value, Math.max(min.value, value)));
  }

  function onPointerDown(event: React.PointerEvent): void {
    if (event.button !== 0) return;
    event.preventDefault();
    dragStartX = event.clientX;
    dragStartWidth = width.value;
    dragging.value = true;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: React.PointerEvent): void {
    if (!dragging.value) return;
    onresize.value(clamp(dragStartWidth - (event.clientX - dragStartX)));
  }

  function onPointerUp(event: React.PointerEvent): void {
    if (!dragging.value) return;
    dragging.value = false;
    (event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId);
    oncommit.value?.();
  }

  function onKeydown(event: React.KeyboardEvent): void {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      onresize.value(clamp(width.value + (event.key === 'ArrowLeft' ? KEY_STEP : -KEY_STEP)));
      oncommit.value?.();
    } else if (event.key === 'Home') {
      event.preventDefault();
      onreset.value();
    }
  }
  return () => (
    <>
      {' '}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={label.value}
        aria-valuenow={width.value}
        aria-valuemin={min.value}
        aria-valuemax={max.value}
        tabIndex={0}
        title={label.value}
        data-testid={testId.value}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={onreset.value}
        onKeyDown={onKeydown}
        className="group/resize absolute inset-y-0 -left-3 z-10 flex w-3 cursor-col-resize touch-none select-none justify-center outline-none"
      >
        <span
          aria-hidden="true"
          className={[
            'my-2 w-px bg-border transition-colors group-hover/resize:bg-ring group-focus-visible/resize:bg-ring ',
            dragging.value ? 'bg-ring' : '',
          ].join('')}
        />
      </div>
    </>
  );
});
export default ColumnResizeHandle;
