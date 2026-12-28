import * as View from '../../react/view';

type ViewProps = {};
const Mark = View.component<ViewProps>(function Mark(__input) {
  return () => (
    <svg viewBox="0 0 36 36" fill="none" width="31" height="31" aria-hidden="true">
      <rect width="36" height="36" rx="11" fill="#2563eb" />
      <path d="M6.8 26 15.6 9.3c1-1.9 3.8-1.9 4.8 0L29.2 26h-4.9L18 13.4 11.7 26Z" fill="white" />
      <path d="M12 25.5c3.8-3.5 8.2-4.2 12-2.4" stroke="#bddbff" strokeWidth="3" strokeLinecap="round" />
      <path d="m26.5 5.5.8 2.7 2.7.8-2.7.8-.8 2.7-.8-2.7L23 9l2.7-.8Z" fill="white" />
    </svg>
  );
});
export default Mark;
