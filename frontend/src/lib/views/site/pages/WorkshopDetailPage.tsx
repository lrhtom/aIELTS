import WorkshopRevision from './WorkshopRevision';
import * as View from '../../../react/view';
import './WorkshopDetailPage.css';
import { ArrowLeft, Code2, Eye, Star } from 'lucide-react';
import { localeStore } from '../../../i18n';
import { siteText as s } from '../../../i18n/site';
import { navigate, routeStore } from '../../../router';
import { links } from '../../../site/navigation';
import SandboxPreview from '../../../components/site/SandboxPreview';
import type { ExtendedSiteState } from '../../../site/types';
type ViewProps = {
  mode?: 'preview' | 'edit';
  ext: ExtendedSiteState;
};
const WorkshopDetailPage = View.component<ViewProps>(function WorkshopDetailPage(__input) {
  const mode = View.prop(__input, 'mode', () => 'preview' as const);
  const ext = View.prop(__input, 'ext');

  const isZh = View.computed(() => localeStore.value.startsWith('zh'));
  const targetId = View.computed(() => routeStore.value.params.id ?? '');
  const project = View.computed(
    () => ext.value.workshopProjects.find((p) => p.id === targetId.value) ?? null,
  );
  return () => {
    const visibleProject = project.value;
    return (
      <section className={View.classes('site-page', 'view-workshopdetailpage')}>
        <div className={View.classes('site-head', 'view-workshopdetailpage')}>
          <div className="view-workshopdetailpage">
            <button
              onClick={() => navigate(links.workshop)}
              className={View.classes('site-btn sm', 'view-workshopdetailpage')}
              style={View.style('margin-bottom:8px;')}
            >
              <ArrowLeft size={14} />
              {s.value.workshop}
            </button>
            <h1 className="view-workshopdetailpage">
              {visibleProject ? visibleProject.title : s.value.workshop}
              {' · '}
              {mode.value === 'edit' ? s.value.edit : s.value.preview}
            </h1>
            <p className="view-workshopdetailpage">{s.value.sandboxNotice}</p>
          </div>
          {visibleProject ? (
            <div className={View.classes('site-row', 'view-workshopdetailpage')}>
              <button
                onClick={() => (visibleProject.favorite = !visibleProject.favorite)}
                className={View.classes('site-btn sm', 'view-workshopdetailpage')}
              >
                <Star
                  size={13}
                  fill={visibleProject.favorite ? '#d97706' : 'none'}
                  color={visibleProject.favorite ? '#d97706' : 'currentColor'}
                />
              </button>
              <button
                onClick={() => {
                  if (!confirm(s.value.confirmDelete)) return;
                  ext.value.workshopProjects = ext.value.workshopProjects.filter((p) => p.id !== visibleProject.id);
                  navigate(links.workshop);
                }}
                className={View.classes('site-btn danger sm', 'view-workshopdetailpage')}
              >
                {s.value.delete}
              </button>
              {mode.value === 'preview' ? (
                <button
                  onClick={() => navigate(`/creative-workshop/edit/${visibleProject.id}`)}
                  className={View.classes('site-btn primary sm', 'view-workshopdetailpage')}
                >
                  <Code2 size={14} />
                  {s.value.edit}
                </button>
              ) : (
                <button
                  onClick={() => navigate(`/creative-workshop/pages/${visibleProject.id}`)}
                  className={View.classes('site-btn primary sm', 'view-workshopdetailpage')}
                >
                  <Eye size={14} />
                  {s.value.preview}
                </button>
              )}
            </div>
          ) : null}
        </div>
        {visibleProject ? (
          <>
            {mode.value === 'preview' ? (
              <SandboxPreview html={visibleProject.html} title={visibleProject.title} />
            ) : (
              <div
                className={View.classes('site-grid-2', 'view-workshopdetailpage')}
                style={View.style('align-items:start;')}
              >
                <div className="view-workshopdetailpage" style={View.style('display:grid;gap:10px;')}>
                  <input
                    onInput={(__event) => {
                      visibleProject.title = View.inputValue(__event.currentTarget, visibleProject.title);
                      (() => (visibleProject.updatedAt = Date.now()))?.();
                    }}
                    className={View.classes('inp', 'view-workshopdetailpage')}
                    value={visibleProject.title ?? ''}
                  />
                  <WorkshopRevision key={visibleProject.id} project={visibleProject} zh={isZh.value}/>
<textarea
                    rows={16}
                    onInput={(__event) => {
                      visibleProject.html = View.inputValue(__event.currentTarget, visibleProject.html);
                      (() => (visibleProject.updatedAt = Date.now()))?.();
                    }}
                    className={View.classes('inp', 'view-workshopdetailpage')}
                    style={View.style('font-family:ui-monospace,monospace;font-size:12.5px;')}
                    value={visibleProject.html ?? ''}
                  />
                </div>
                <SandboxPreview html={visibleProject.html} title={visibleProject.title} />
              </div>
            )}
          </>
        ) : (
          <div className={View.classes('site-empty', 'view-workshopdetailpage')}>
            {isZh.value ? '未找到对应创意工坊项目。' : 'Workshop project not found.'}
          </div>
        )}
      </section>
    );
  };
});
export default WorkshopDetailPage;
