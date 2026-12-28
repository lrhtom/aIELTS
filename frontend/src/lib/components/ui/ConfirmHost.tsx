import * as View from '../../react/view';
import { t } from '../../i18n';
import Dialog from './Dialog';
import Button from './Button';
import { confirmRequest } from './confirm';
type ViewProps = {};
const ConfirmHost = View.component<ViewProps>(function ConfirmHost(__input) {
  /** Render side of askConfirm: reads confirmRequest and clears it after the answer. */
  const open = View.state(false);
  const current = View.editable(() => confirmRequest.value);

  View.watch(() => {
    open.value = current.value !== null;
  });

  function answer(ok: boolean): void {
    const request = current.value;
    confirmRequest.set(null);
    request?.resolve(ok);
  }
  return () => (
    <Dialog
      onOpenChange={(next) => {
        if (!next && current.value) answer(false);
      }}
      title={current.value?.title ?? ''}
      description={current.value?.description}
      size="sm"
      testId="confirm-dialog"
      open={open.value}
      bind_open={(__next) => {
        open.value = __next;
      }}
      children={() => (
        <div className="mt-2 flex items-center justify-end gap-2">
          <Button
            variant="outline"
            size="lg"
            testId="confirm-dialog-cancel"
            onclick={() => answer(false)}
            children={() => t.value('common.cancel')}
          />
          <Button
            variant={current.value?.destructive ? 'danger' : 'primary'}
            size="lg"
            testId="confirm-dialog-confirm"
            onclick={() => answer(true)}
            children={() => <>{current.value?.confirmLabel ?? t.value('common.confirm')}</>}
          />
        </div>
      )}
    />
  );
});
export default ConfirmHost;
