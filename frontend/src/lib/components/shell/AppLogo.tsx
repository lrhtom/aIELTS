import * as View from '../../react/view';
import { teacherText } from '../../i18n/teacher';
import Mark from '../../views/teacher/Mark';

interface Props {
  /** Show only the icon (collapsed sidebar, narrow-screen top bar). */
  iconOnly?: boolean;
}
type ViewProps = Props;
const AppLogo = View.component<ViewProps>(function AppLogo(__input) {
  const iconOnly = View.prop(__input, 'iconOnly', () => false);
  return () => (
    <a href="/" className="inline-flex items-center gap-2 text-[15px] font-semibold tracking-tight text-foreground">
      <Mark />
      <span className={iconOnly.value ? 'sr-only' : 'text-lg font-bold'}>{teacherText.value.brand}</span>
    </a>
  );
});
export default AppLogo;
