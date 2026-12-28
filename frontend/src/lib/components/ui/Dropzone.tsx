import * as View from '../../react/view';
import { Upload, FileText, X } from 'lucide-react';
import { t, localeStore } from '../../i18n';
import { formatBytes } from '../../format';
import { cn } from './utils';

/**
 * File picker area: icon + dashed border + drop highlight, replacing the browser's native file control.
 *
 * The native input[type=file] button text and styling are decided by the browser and system language ("Choose file / No file chosen"),
 * following neither the app language nor the light/dark theme. Here the real input is hidden as sr-only to keep keyboard and screen reader access,
 * and the whole appearance is drawn by this component; data-testid sits on the real input, so tests can still set files on it directly.
 *
 * Two usages: bind:file to get the selected file (used later on form submit); or pass onfile to handle it the moment it is selected (e.g. upload immediately).
 */
interface Props {
  file?: File | null;
  accept?: string;
  /** One line of explanation below the drop area (supported formats, size limit). */
  hint?: string;
  disabled?: boolean;
  /** data-testid of the real input. */
  testId?: string;
  name?: string;
  /** Handed to the caller immediately on selection; in that case the component keeps no selected file and the drop area resets. */
  onfile?: (file: File) => void;
  class?: string;
}
type ViewProps = Props;
const Dropzone = View.component<ViewProps>(function Dropzone(__input) {
  const file = View.prop(__input, 'file', () => null);
  const accept = View.prop(__input, 'accept');
  const hint = View.prop(__input, 'hint');
  const disabled = View.prop(__input, 'disabled', () => false);
  const testId = View.prop(__input, 'testId');
  const name = View.prop(__input, 'name');
  const onfile = View.prop(__input, 'onfile');
  const klass = View.prop(__input, 'class', () => '' as const);

  const input = View.state<HTMLInputElement | null>(null);
  const dragging = View.state(false);

  // dragenter/dragleave fire in pairs between child elements, so a counter decides whether the pointer really left the drop area.
  let dragDepth = 0;

  function accepts(candidate: File): boolean {
    if (!accept.value) return true;
    const rules = accept.value
      .split(',')
      .map((r) => r.trim().toLowerCase())
      .filter(Boolean);
    const lower = candidate.name.toLowerCase();
    const type = candidate.type.toLowerCase();
    return rules.some((rule) => {
      if (rule.startsWith('.')) return lower.endsWith(rule);
      if (rule.endsWith('/*')) return type.startsWith(rule.slice(0, -1));
      return type === rule;
    });
  }

  function take(candidate: File | null | undefined): void {
    if (!candidate) return;
    if (onfile.value) {
      onfile.value(candidate);
      if (input.value) input.value.value = '';
      return;
    }
    file.value = candidate;
  }

  function handleChange(event: React.ChangeEvent<HTMLInputElement>): void {
    take(event.currentTarget.files?.[0]);
  }

  function handleDragEnter(event: React.DragEvent): void {
    if (disabled.value) return;
    event.preventDefault();
    dragDepth += 1;
    dragging.value = true;
  }

  function handleDragOver(event: React.DragEvent): void {
    if (disabled.value) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  }

  function handleDragLeave(): void {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dragging.value = false;
  }

  function handleDrop(event: React.DragEvent): void {
    if (disabled.value) return;
    event.preventDefault();
    dragDepth = 0;
    dragging.value = false;
    const dropped = event.dataTransfer?.files?.[0];
    // Dropped files bypass the input's accept filter, so the same check is applied here; anything that does not match is ignored.
    if (dropped && accepts(dropped)) take(dropped);
  }

  function clear(): void {
    file.value = null;
    if (input.value) input.value.value = '';
  }
  return () => (
    <div className={cn('space-y-2', klass.value)}>
      <label
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        data-dragging={dragging.value || undefined}
        className={cn(
          'group relative flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-4 py-7 text-center transition-colors duration-150',
          dragging.value
            ? 'border-brand bg-brand-soft'
            : 'border-input bg-surface hover:border-foreground/25 hover:bg-muted/60',
          disabled.value && 'pointer-events-none opacity-50',
          'has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-ring',
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'inline-flex size-10 items-center justify-center rounded-full border bg-background text-muted-foreground transition-transform duration-150',
            dragging.value ? 'scale-110 border-brand/40 text-brand' : 'border-border group-hover:text-foreground',
          )}
        >
          <Upload className="size-4.5" />
        </span>
        <span className="text-sm text-foreground">
          {dragging.value ? (
            <>{t.value('dropzone.release')}</>
          ) : (
            <>
              {t.value('dropzone.prompt')}{' '}
              <span className="font-medium text-brand underline-offset-2 group-hover:underline">
                {t.value('dropzone.browse')}
              </span>
            </>
          )}
        </span>
        {hint.value ? <span className="text-xs text-muted-foreground">{hint.value}</span> : null}
        <input
          type="file"
          accept={accept.value}
          name={name.value}
          disabled={disabled.value}
          data-testid={testId.value}
          onChange={handleChange}
          className="sr-only"
          ref={View.refFor(__input, 'input', (__node) => {
            input.value = __node;
          })}
        />
      </label>
      {file.value && !onfile.value ? (
        <div
          data-testid={testId.value ? `${testId.value}-selected` : undefined}
          className="flex items-center gap-3 rounded-lg border border-border px-3 py-2 animate-in fade-in-0 slide-in-from-top-1 duration-150"
        >
          <FileText aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate text-sm text-foreground">{file.value.name}</span>
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
            {formatBytes(file.value.size, localeStore.value)}
          </span>
          <button
            type="button"
            onClick={clear}
            aria-label={t.value('dropzone.remove')}
            title={t.value('dropzone.remove')}
            className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground cursor-pointer"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>
      ) : null}
    </div>
  );
});
export default Dropzone;
