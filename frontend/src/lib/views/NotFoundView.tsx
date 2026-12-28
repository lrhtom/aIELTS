import * as View from '../react/view';
import Page from '../components/ui/Page';
import { t } from '../i18n';
import Button from '../components/ui/Button';
type ViewProps = {};
const NotFoundView = View.component<ViewProps>(function NotFoundView(__input) {
  return () => (
    <Page
      width="narrow"
      class="text-center"
      children={() => (
        <div>
          <div className="text-4xl font-bold text-zinc-400 mb-2">{'404'}</div>
          <h1 className="text-xl font-bold text-foreground mb-4">{t.value('common.not_found')}</h1>
          <Button
            href="/"
            variant="primary"
            size="lg"
            testId="not-found-home"
            children={() => <>{t.value('common.back_home')}</>}
          />
        </div>
      )}
    />
  );
});
export default NotFoundView;
