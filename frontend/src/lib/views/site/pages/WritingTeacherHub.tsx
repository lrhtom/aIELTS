import * as View from '../../../react/view';
import './WritingTeacherHub.css';
import { ArrowLeft, BarChart3, FileCheck2, History, PenLine } from 'lucide-react';
import { siteText as s } from '../../../i18n/site';
type ViewProps = {};
const WritingTeacherHub = View.component<ViewProps>(function WritingTeacherHub(__input) {
  return () => (
    <section className={View.classes('site-page', 'view-writingteacherhub')}>
      <div className={View.classes('site-head', 'view-writingteacherhub')}>
        <div className="view-writingteacherhub">
          <a
            href="/writing"
            className={View.classes('site-btn sm', 'view-writingteacherhub')}
            style={View.style('margin-bottom:8px;')}
          >
            <ArrowLeft size={14} />
            {s.value.writing}
          </a>
          <h1 className="view-writingteacherhub">{s.value.writingTeachersTitle}</h1>
          <p className="view-writingteacherhub">{s.value.lessonScopeNote}</p>
        </div>
      </div>
      <div className={View.classes('site-grid-2', 'view-writingteacherhub')}>
        <a href="/writing/correction?from=teachers" className={View.classes('entry-card', 'view-writingteacherhub')}>
          <FileCheck2 size={20} className="blue-ic" />
          <strong className="view-writingteacherhub">{s.value.writingCorrection}</strong>
          <small className="view-writingteacherhub">{s.value.correctionSubtitle}</small>
        </a>
        <a href="/writing/task1-ai-teacher" className={View.classes('entry-card', 'view-writingteacherhub')}>
          <BarChart3 size={20} className="blue-ic" />
          <strong className="view-writingteacherhub">{s.value.task1Teacher}</strong>
          <small className="view-writingteacherhub">{s.value.task1LessonHint}</small>
        </a>
        <a href="/writing/ai-teacher" className={View.classes('entry-card', 'view-writingteacherhub')}>
          <PenLine size={20} className="blue-ic" />
          <strong className="view-writingteacherhub">{s.value.task2Teacher}</strong>
          <small className="view-writingteacherhub">{s.value.task2LessonHint}</small>
        </a>
        <a href="/writing/ai-teachers/records" className={View.classes('entry-card', 'view-writingteacherhub')}>
          <History size={20} className="blue-ic" />
          <strong className="view-writingteacherhub">{s.value.writingRecordsTitle}</strong>
          <small className="view-writingteacherhub">{s.value.viewRecords}</small>
        </a>
      </div>
    </section>
  );
});
export default WritingTeacherHub;
