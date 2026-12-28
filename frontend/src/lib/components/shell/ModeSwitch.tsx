import * as View from '../../react/view';
import './ModeSwitch.css';
import { GraduationCap, House } from 'lucide-react';
import { teacherText as t } from '../../i18n/teacher';
type ViewProps = { teacher?: boolean; compact?: boolean };
const ModeSwitch = View.component<ViewProps>(function ModeSwitch(__input) {
  const teacher = View.prop(__input, 'teacher', () => false);
  const compact = View.prop(__input, 'compact', () => false);
  return () => (
    <nav
      aria-label={t.value.switchView}
      className={View.classes('mode-switch', compact.value && 'compact', 'view-modeswitch')}
    >
      <a
        href="/"
        aria-current={!teacher.value ? 'page' : undefined}
        title={t.value.website}
        className={View.classes(!teacher.value && 'chosen', 'view-modeswitch')}
      >
        <House size={17} />
        <span className="view-modeswitch">{t.value.website}</span>
      </a>
      <a
        href="/teacher"
        aria-current={teacher.value ? 'page' : undefined}
        title={t.value.teacher}
        className={View.classes(teacher.value && 'chosen', 'view-modeswitch')}
      >
        <GraduationCap size={18} />
        <span className="view-modeswitch">{t.value.teacher}</span>
      </a>
    </nav>
  );
});
export default ModeSwitch;
