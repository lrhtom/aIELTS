import * as View from '../react/view';
import { t } from '../i18n';
import Page from '../components/ui/Page';
import PageHeader from '../components/ui/PageHeader';
import PasswordSection from '../components/settings/PasswordSection';
import IdentitySection from '../components/settings/IdentitySection';
import SessionsSection from '../components/settings/SessionsSection';
import SettingsNav from './SettingsNav';
import TOTPView from './TOTPView';
type ViewProps = {};
const SecurityView = View.component<ViewProps>(function SecurityView(__input) {
  return () => (
    <Page
      testId="security-view"
      children={() => (
        <>
          <SettingsNav />
          <PageHeader
            title={t.value('settings.security.heading')}
            testId="security-title"
            description={t.value('settings.security.intro')}
          />
          <PasswordSection />
          <TOTPView />
          <SessionsSection />
          <IdentitySection />
        </>
      )}
    />
  );
});
export default SecurityView;
