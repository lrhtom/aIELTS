import * as View from '../../react/view';
import './RoleSelector.css';
import { roles, type Portal } from '../../auth/portal';
import { entry } from '../../i18n/entry';
type ViewProps = { role: Portal; disabled?: boolean };
const RoleSelector = View.component<ViewProps>(function RoleSelector(__input) {
  const role = View.prop(__input, 'role');
  const disabled = View.prop(__input, 'disabled', () => false);
  return () => (
    <div role="group" aria-label={entry.value.chooseRole} className={View.classes('roles', 'view-roleselector')}>
      {View.items(roles).map((value, __index) => (
        <View.Fragment key={View.keyFor(__index)}>
          {
            <button
              type="button"
              aria-pressed={role.value === value}
              data-testid={'role-' + value}
              disabled={disabled.value}
              onClick={() => (role.value = value)}
              className="view-roleselector"
            >
              {entry.value[value]}
            </button>
          }
        </View.Fragment>
      ))}
    </div>
  );
});
export default RoleSelector;
