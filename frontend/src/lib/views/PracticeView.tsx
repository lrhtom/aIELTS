import * as View from '../react/view';
import { routeStore } from '../router';
import { authStore } from '../auth';
import VocabSystemPage from './site/VocabSystemPage';
import { teacherText as t } from '../i18n/teacher';
import { siteText as s } from '../i18n/site';
import { sitePage } from '../site/navigation';
import { studentData } from '../site/student';
import '../components/site/site.css';
import '../components/site/practice.css';
import ReadingModule from './site/ReadingModule';
import ListeningModule from './site/ListeningModule';
import SpeakingModule from './site/SpeakingModule';
import MockExamPage from './site/MockExamPage';
import ResultReviewPage from './site/pages/ResultReviewPage';
import WritingPortalFlow from './site/pages/WritingPortalFlow';
import QuestionBankPage from './site/QuestionBankPage';
import WritingLessonPage from './site/pages/WritingLessonPage';
import WritingRecordsPage from './site/pages/WritingRecordsPage';
import WritingCorrectionPage from './site/pages/WritingCorrectionPage';
import WritingFullHubPage from './site/pages/WritingFullHubPage';
import SpeakingSummaryPage from './site/pages/SpeakingSummaryPage';
type ViewProps = {};
const PracticeView = View.component<ViewProps>(function PracticeView(__input) {
  const data = studentData();
  const { save } = data;
  const page = View.computed(() => sitePage(routeStore.value.path));
  return () => (
    <>
      {
        <title>
          {View.text(
            <>
              {s.value[page.value]}
              {' · '}
              {t.value.brand}
            </>,
          )}
        </title>
      }
      <main data-page={page.value} data-route={routeStore.value.path} className="practice-screen">
        {data.storageError ? (
          <p role="alert" className="site-alert error">
            {t.value.storageError}
          </p>
        ) : null}
        {routeStore.value.path.startsWith('/vocabulary/') ? (
          <VocabSystemPage
            initialTab="plans"
            ext={data.ext}
            study={data.study}
            authenticated={authStore.value.authenticated}
          />
        ) : (
          <>
            {page.value === 'mock' ? (
              <MockExamPage
                ext={data.ext}
                id={routeStore.value.params.id}
                save={save}
                exams={data.study.exams}
                bind_exams={(__next) => {
                  data.study.exams = __next;
                }}
              />
            ) : (
              <>
                {page.value === 'reading' ? (
                  <ReadingModule ext={data.ext} initialTab="practice" />
                ) : (
                  <>
                    {page.value === 'listening' ? (
                      <ListeningModule ext={data.ext} initialTab="practice" />
                    ) : (
                      <>
                        {page.value === 'collection' ? (
                          <QuestionBankPage study={data.study} ext={data.ext} />
                        ) : (
                          <>
                            {routeStore.value.path === '/writing/ai-teachers/records' ? (
                              <WritingRecordsPage ext={data.ext} />
                            ) : (
                              <>
                                {routeStore.value.path === '/writing/task1-ai-teacher/lesson' ||
                                routeStore.value.path === '/writing/ai-teacher/lesson' ? (
                                  <WritingLessonPage ext={data.ext} />
                                ) : (
                                  <>
                                    {page.value === 'writing' ? (
                                      <WritingPortalFlow ext={data.ext} />
                                    ) : (
                                      <>
                                        {page.value === 'speaking' ? (
                                          <SpeakingModule ext={data.ext} viewMode="chat" />
                                        ) : (
                                          <>
                                            {page.value === 'readingResult' ? (
                                              <ResultReviewPage skill="reading" study={data.study} ext={data.ext} />
                                            ) : (
                                              <>
                                                {page.value === 'listeningResult' ? (
                                                  <ResultReviewPage
                                                    skill="listening"
                                                    study={data.study}
                                                    ext={data.ext}
                                                  />
                                                ) : (
                                                  <>
                                                    {page.value === 'writingCorrection' ? (
                                                      <WritingCorrectionPage ext={data.ext} />
                                                    ) : (
                                                      <>
                                                        {page.value === 'writingFullHub' ? (
                                                          <WritingFullHubPage ext={data.ext} />
                                                        ) : (
                                                          <>
                                                            {page.value === 'speakingSummary' ? (
                                                              <SpeakingSummaryPage ext={data.ext} />
                                                            ) : null}
                                                          </>
                                                        )}
                                                      </>
                                                    )}
                                                  </>
                                                )}
                                              </>
                                            )}
                                          </>
                                        )}
                                      </>
                                    )}
                                  </>
                                )}
                              </>
                            )}
                          </>
                        )}
                      </>
                    )}
                  </>
                )}
              </>
            )}
          </>
        )}
      </main>
    </>
  );
});
export default PracticeView;
