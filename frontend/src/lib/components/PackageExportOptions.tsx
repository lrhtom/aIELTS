import * as View from '../react/view';
import { t } from '../i18n';
import Checkbox from './ui/Checkbox';

/**
 * Package export options: single-deck export and bulk export share this set of checkboxes,
 * so the options and defaults cannot drift apart in the two places.
 * "Review history" appears only when progress is checked: the server rejects an export that has review history but no progress,
 * so unchecking progress also unchecks review history, otherwise checking both and then unchecking progress would submit a request bound to fail.
 */
interface Props {
  includeMedia?: boolean;
  includeProgress?: boolean;
  includeReviews?: boolean;
  includeWeights?: boolean;
  includeEngramMeta?: boolean;
}
type ViewProps = Props;
const PackageExportOptions = View.component<ViewProps>(function PackageExportOptions(__input) {
  const includeMedia = View.prop(__input, 'includeMedia', () => true);
  const includeProgress = View.prop(__input, 'includeProgress', () => false);
  const includeReviews = View.prop(__input, 'includeReviews', () => false);
  const includeWeights = View.prop(__input, 'includeWeights', () => false);
  const includeEngramMeta = View.prop(__input, 'includeEngramMeta', () => true);
  return () => (
    <div className="space-y-3 text-sm text-foreground">
      <label className="flex items-center gap-2 cursor-pointer">
        <Checkbox
          label={t.value('package.export.include_media')}
          testId="export-include-media"
          checked={includeMedia.value}
          bind_checked={(__next) => {
            includeMedia.value = __next;
          }}
        />
        <span>{t.value('package.export.include_media')}</span>
      </label>
      <label className="flex items-center gap-2 cursor-pointer">
        <Checkbox
          label={t.value('package.export.include_progress')}
          testId="export-include-progress"
          onCheckedChange={(checked) => {
            if (!checked) includeReviews.value = false;
          }}
          checked={includeProgress.value}
          bind_checked={(__next) => {
            includeProgress.value = __next;
          }}
        />
        <span>{t.value('package.export.include_progress')}</span>
      </label>
      {includeProgress.value ? (
        <label className="flex items-center gap-2 pl-6 cursor-pointer">
          <Checkbox
            label={t.value('package.export.include_reviews')}
            testId="export-include-reviews"
            checked={includeReviews.value}
            bind_checked={(__next) => {
              includeReviews.value = __next;
            }}
          />
          <span>{t.value('package.export.include_reviews')}</span>
        </label>
      ) : null}
      <label className="flex items-center gap-2 cursor-pointer">
        <Checkbox
          label={t.value('package.export.include_weights')}
          testId="export-include-weights"
          checked={includeWeights.value}
          bind_checked={(__next) => {
            includeWeights.value = __next;
          }}
        />
        <span>{t.value('package.export.include_weights')}</span>
      </label>
      <div className="space-y-1">
        <label className="flex items-center gap-2 cursor-pointer">
          <Checkbox
            label={t.value('package.export.include_engram_meta')}
            testId="export-include-engram-meta"
            checked={includeEngramMeta.value}
            bind_checked={(__next) => {
              includeEngramMeta.value = __next;
            }}
          />
          <span>{t.value('package.export.include_engram_meta')}</span>
        </label>
        <p className="pl-6 text-xs text-muted-foreground">{t.value('package.export.include_engram_meta_hint')}</p>
      </div>
    </div>
  );
});
export default PackageExportOptions;
