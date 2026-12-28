import * as View from '../../react/view';
import './PracticeHubPage.css';
import { ArrowRight, BookOpen, ChevronRight, Headphones, LibraryBig, Mic, PenLine, Timer } from 'lucide-react';
import { siteText as s } from '../../i18n/site';
import { navigate } from '../../router';
import { links, type SitePage } from '../../site/navigation';
import { bankEntries, skills, type Study } from '../teacher/study';
type ViewProps = {
  study: Study;
  goto: (page: SitePage) => void;
};
const PracticeHubPage = View.component<ViewProps>(function PracticeHubPage(__input) {
  const study = View.prop(__input, 'study');
  const goto = View.prop(__input, 'goto');

  const icons = { reading: BookOpen, writing: PenLine, speaking: Mic, listening: Headphones };
  const entries = View.computed(() => bankEntries(study.value));
  return () => (
    <section className={View.classes('site-page', 'view-practicehubpage')}>
      <div className={View.classes('site-head', 'view-practicehubpage')}>
        <div className="view-practicehubpage">
          <h1 className="view-practicehubpage">{s.value.hub}</h1>
          <p className="view-practicehubpage">{s.value.wfNote}</p>
        </div>
        <button onClick={() => goto.value('collection')} className={View.classes('site-btn', 'view-practicehubpage')}>
          <LibraryBig size={15} />
          {s.value.collection}
          {' ('}
          {entries.value.length}
          {')'}
        </button>
      </div>
      <button onClick={() => goto.value('mock')} className={View.classes('mock-banner', 'view-practicehubpage')}>
        <span className={View.classes('emblem', 'view-practicehubpage')}>
          <Timer size={22} />
        </span>
        <span className={View.classes('mock-copy', 'view-practicehubpage')}>
          <strong className="view-practicehubpage">{s.value.mock}</strong>
          <small className="view-practicehubpage">{s.value.mockSubtitle}</small>
        </span>
        <ArrowRight size={18} />
      </button>
      <div className={View.classes('site-section', 'view-practicehubpage')}>
        <h2 className="view-practicehubpage">{s.value.groupPractice}</h2>
        <div className={View.classes('site-grid-2', 'view-practicehubpage')}>
          {View.items(skills).map((skill, __index) => (
            <View.Fragment key={View.keyFor(__index)}>
              {(() => {
                const Icon = icons[skill];
                const item = study.value.practice[skill];
                return (
                  <button
                    onClick={() => goto.value(skill)}
                    className={View.classes('subject-card', 'view-practicehubpage')}
                  >
                    <div
                      className={View.classes('site-row', 'view-practicehubpage')}
                      style={View.style('justify-content: space-between; width: 100%;')}
                    >
                      <span className={View.classes('site-row', 'view-practicehubpage')}>
                        <Icon size={18} className="blue-ic" />
                        <strong className="view-practicehubpage">{s.value[skill]}</strong>
                      </span>
                      <span
                        className={View.classes('site-pill', Boolean(item.feedback) && 'green', 'view-practicehubpage')}
                      >
                        {item.feedback ? s.value.done : item.response ? s.value.resumeAttempt : s.value.open}
                      </span>
                    </div>
                    <p className="view-practicehubpage">{item.exercise.prompt}</p>
                  </button>
                );
              })()}
            </View.Fragment>
          ))}
        </div>
      </div>
      <div className={View.classes('site-section', 'view-practicehubpage')}>
        <div
          className={View.classes('site-row', 'view-practicehubpage')}
          style={View.style('justify-content: space-between; margin-bottom: 10px;')}
        >
          <h2 className="view-practicehubpage" style={View.style('margin: 0;')}>
            {s.value.collection}
          </h2>
          <button
            onClick={() => goto.value('collection')}
            className={View.classes('site-btn sm', 'view-practicehubpage')}
          >
            {s.value.tabAll}
            <ChevronRight size={14} />
          </button>
        </div>
        <div className={View.classes('site-list', 'view-practicehubpage')}>
          {View.items(entries.value.slice(0, 5)).map((entry, __index) => (
            <View.Fragment key={View.keyFor(entry.attempt.id)}>
              {
                <button
                  onClick={() => navigate(links[entry.skill])}
                  className={View.classes('site-list-row row-btn', 'view-practicehubpage')}
                >
                  <span className={View.classes('site-row', 'view-practicehubpage')}>
                    <span className={View.classes('site-pill blue', 'view-practicehubpage')}>
                      {s.value[entry.skill]}
                    </span>
                    <span className={View.classes('prompt-clip', 'view-practicehubpage')}>
                      {entry.attempt.exercise.prompt}
                    </span>
                  </span>
                  <ChevronRight size={15} />
                </button>
              }
            </View.Fragment>
          ))}
        </div>
      </div>
    </section>
  );
});
export default PracticeHubPage;
