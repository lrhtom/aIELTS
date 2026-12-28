import * as View from '../../react/view';
import './SandboxPreview.css';
type ViewProps = { html: string; title?: string };
const SandboxPreview = View.component<ViewProps>(function SandboxPreview(__input) {
  const html = View.prop(__input, 'html');
  const title = View.prop(__input, 'title', () => 'Workshop Preview' as const);
  return () => (
    <iframe
      title={title.value}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      srcDoc={html.value}
      className={View.classes('sandbox-frame', 'view-sandboxpreview')}
    />
  );
});
export default SandboxPreview;
