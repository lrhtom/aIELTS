import * as View from '../../../react/view';
import './SpeakingFeedback.css';
import { examText as t } from '../../../i18n/SpeakingMock';
import { dimensions, oralReport } from './SpeakingSession';
type ViewProps = { feedback: string };
const SpeakingFeedback = View.component<ViewProps>(function SpeakingFeedback(__input) {
  const feedback = View.prop(__input, 'feedback');
  const report = View.computed(() => oralReport(feedback.value));
  return () => (
    <>
      {report.value.band !== null ? (
        <>
          <strong className="view-speakingfeedback">
            {t.value.language}
            {' · '}
            {report.value.band.toFixed(1)}
          </strong>
          <div className={View.classes('metrics', 'view-speakingfeedback')}>
            {View.items(dimensions).map((key, i) => (
              <View.Fragment key={View.keyFor(i)}>
                {
                  <div className="view-speakingfeedback">
                    <span className={View.classes('site-note', 'view-speakingfeedback')}>{t.value[key]}</span>
                    <strong className="view-speakingfeedback">{report.value.scores[i]?.toFixed(1)}</strong>
                    <meter
                      min="0"
                      max="9"
                      value={report.value.scores[i]}
                      aria-label={t.value[key]}
                      className="view-speakingfeedback"
                    />
                  </div>
                }
              </View.Fragment>
            ))}
          </div>
        </>
      ) : null}
      {report.value.details.map((line) => <p key={line} className="site-note">{line}</p>)}
      {report.value.advice ? (
        <p className={View.classes('site-alert info', 'view-speakingfeedback')}>{report.value.advice}</p>
      ) : null}
    </>
  );
});
export default SpeakingFeedback;
