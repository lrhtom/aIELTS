import * as View from '../react/view';
import {
  BookMarked,
  BookOpen,
  ChartNoAxesColumn,
  ChevronRight,
  CirclePlay,
  Coins,
  FileCode2,
  GraduationCap,
  Headphones,
  House,
  Languages,
  Layers,
  LibraryBig,
  ListChecks,
  MessageSquarePlus,
  Mic,
  NotebookPen,
  PanelLeft,
  PenLine,
  Settings,
  Sparkles,
  Store,
  Timer,
  UserRound,
} from 'lucide-react';
import { authStore, logout } from '../auth';
import { entry } from '../i18n/entry';
import { LogOut } from 'lucide-react';
import { toast } from '../components/ui/toast';
import { ensureCatalog, localeStore, setLocale, t as translate } from '../i18n';
import { setLanguageInURL } from '../i18n/url';
import { teacherText as t } from '../i18n/teacher';
import { siteText as s } from '../i18n/site';
import { navigate, routeStore } from '../router';
import ModeSwitch from '../components/shell/ModeSwitch';
import SidebarAccountBar from '../components/shell/SidebarAccountBar';
import { links, sitePage, type SitePage } from '../site/navigation';
import { studentData } from '../site/student';
import Mark from './teacher/Mark';
import Library from './teacher/Library';
import DashboardPage from './site/DashboardPage';
import PracticeHubPage from './site/PracticeHubPage';
import ReadingModule from './site/ReadingModule';
import ListeningModule from './site/ListeningModule';
import SpeakingModule from './site/SpeakingModule';
import MockExamPage from './site/MockExamPage';
import WritingTeacherHub from './site/pages/WritingTeacherHub';
import WritingTeacherSetupPage from './site/pages/WritingTeacherSetupPage';
import WritingRecordsPage from './site/pages/WritingRecordsPage';
import WritingPortalFlow from './site/pages/WritingPortalFlow';
import WritingFullHubPage from './site/pages/WritingFullHubPage';
import WritingCorrectionPage from './site/pages/WritingCorrectionPage';
import QuestionBankPage from './site/QuestionBankPage';
import VocabSystemPage from './site/VocabSystemPage';
import CommunityWorkshopPage from './site/CommunityWorkshopPage';
import AssetsStorePage from './site/AssetsStorePage';
import PlatformToolsPage from './site/PlatformToolsPage';
import WorkshopDetailPage from './site/pages/WorkshopDetailPage';
import CustomDeckResultPage from './site/pages/CustomDeckResultPage';
import StudentClassPage from './site/StudentClassPage';
import '../components/site/site.css';
import './teacher/teacher.css';
type ViewProps = {};
const WebsiteView = View.component<ViewProps>(function WebsiteView(__input) {
  const icons: Record<SitePage, typeof House> = {
    dashboard: House,
    hub: Sparkles,
    collection: LibraryBig,
    mock: Timer,
    listening: Headphones,
    reading: BookOpen,
    writing: PenLine,
    speaking: Mic,
    words: BookMarked,
    books: Layers,
    plans: CirclePlay,
    customCards: Layers,
    insights: ChartNoAxesColumn,
    notes: NotebookPen,
    tasks: ListChecks,
    workshop: FileCode2,
    prompts: Sparkles,
    assets: Coins,
    store: Store,
    profile: UserRound,
    models: Settings,
    feedback: MessageSquarePlus,
    readingResult: BookOpen,
    listeningResult: Headphones,
    writingCorrection: PenLine,
    writingFullHub: Layers,
    speakingSummary: Mic,
    customCardsResult: Layers,
    workshopPreview: FileCode2,
    workshopEdit: FileCode2,
    classroom: GraduationCap,
  };

  const navGroups: { title: (labels: typeof s.value) => string; items: SitePage[] }[] = [
    { title: (l) => l.groupOverview, items: ['dashboard', 'insights', 'tasks'] },
    {
      title: (l) => l.groupPractice,
      items: ['hub', 'listening', 'reading', 'writing', 'speaking', 'mock', 'collection'],
    },
    { title: (l) => l.groupVocab, items: ['plans', 'words', 'books', 'customCards'] },
    { title: (l) => l.groupTools, items: ['notes', 'workshop', 'prompts', 'assets', 'store'] },
    { title: (l) => l.groupPlatform, items: ['profile', 'models', 'feedback', 'classroom'] },
  ];

  const page = View.computed(() => sitePage(routeStore.value.path));
  const data = studentData();
  const { study, ext, save } = data;
  const storageError = View.computed(() => data.storageError);
  const collapsed = View.state(false);
  const drawer = View.state(false);
  const feedEl = View.state<HTMLDivElement | null>(null);

  // Reset only the main content pane scroll on navigation; keep the sidebar rail scroll untouched.
  View.watch(() => {
    void routeStore.value.path;
    feedEl.value?.scrollTo({ top: 0 });
  });

  function goto(destination: SitePage) {
    save();
    if (!storageError.value) navigate(links[destination]);
  }

  async function changeLanguage() {
    const lang = localeStore.value.startsWith('zh') ? 'en' : 'zh-CN';
    await ensureCatalog(lang);
    setLocale(lang);
    if (!authStore.value.authenticated) setLanguageInURL(lang);
  }

  function toggleMenu() {
    if (matchMedia('(max-width: 760px)').matches) drawer.value = !drawer.value;
    else collapsed.value = !collapsed.value;
  }

  function labelFor(item: SitePage): string {
    return s.value[item];
  }
  return () =>
    (() => {
      const navItem = (item: SitePage) =>
        (() => {
          const Icon = icons[item];
          return (
            <a
              href={links[item]}
              aria-current={item === page.value ? 'page' : undefined}
              onClick={() => (drawer.value = false)}
              className={View.classes('rail-item', item === page.value && 'active')}
            >
              <Icon />
              <span>{labelFor(item)}</span>
              {item === 'tasks' && study.tasks.length ? (
                <small>{study.tasks.length}</small>
              ) : (
                <>{item === 'plans' && ext.plans.length ? <small>{ext.plans.length}</small> : null}</>
              )}
            </a>
          );
        })();
      return (
        <>
          {
            <title>
              {View.text(
                <>
                  {labelFor(page.value)}
                  {' · '}
                  {t.value.brand}
                </>,
              )}
            </title>
          }
          <View.Listener
            target="window"
            event="keydown"
            handler={(event) => {
              if (event.key === 'Escape') drawer.value = false;
            }}
          />
          <div className={View.classes('teacher-app', collapsed.value && 'collapsed', drawer.value && 'drawer')}>
            {drawer.value ? (
              <button aria-label={t.value.close} onClick={() => (drawer.value = false)} className="shade" />
            ) : null}
            <aside className="rail">
              <div className="rail-top">
                <a href="/" title={t.value.back}>
                  <Mark />
                  <b>{t.value.brand}</b>
                </a>
                <button aria-label={t.value.menu} onClick={toggleMenu} className="icon">
                  <PanelLeft />
                </button>
              </div>
              <nav aria-label={t.value.website} className="rail-scroll">
                {View.items(navGroups).map((group, gi) => (
                  <View.Fragment key={View.keyFor(gi)}>
                    {
                      <>
                        {gi > 0 ? <h3>{group.title(s.value)}</h3> : null}
                        {View.items(group.items).map((item, __index) => (
                          <View.Fragment key={View.keyFor(__index)}>{<>{navItem(item)}</>}</View.Fragment>
                        ))}
                      </>
                    }
                  </View.Fragment>
                ))}
                {authStore.value.authenticated ? (
                  <>
                    <h3>{s.value.engramCards}</h3>
                    <a href="/today" className="rail-item">
                      <House />
                      <span>{translate.value('nav.today')}</span>
                    </a>
                    <a href="/review" className="rail-item">
                      <CirclePlay />
                      <span>{translate.value('nav.review')}</span>
                    </a>
                    <a href="/decks" className="rail-item">
                      <Layers />
                      <span>{translate.value('nav.decks')}</span>
                    </a>
                    <a href="/stats" className="rail-item">
                      <ChartNoAxesColumn />
                      <span>{translate.value('nav.stats')}</span>
                    </a>
                  </>
                ) : null}
              </nav>
              <SidebarAccountBar
                role={authStore.value.user?.role === 'admin' ? 'admin' : 'student'}
                displayName={ext.goals.displayName}
                balance={ext.atBalance}
              />
              <ModeSwitch />
            </aside>
            <main
              className="desk"
              style={{
                ...View.style(
                  ext.goals.backgroundStyle === 'warm'
                    ? 'background:#fdfbf7;'
                    : ext.goals.backgroundStyle === 'slate'
                      ? 'background:#f6f8fb;'
                      : '',
                ),
              }}
            >
              <header className="desk-top">
                <button aria-label={t.value.menu} onClick={toggleMenu} className="icon open-menu">
                  <PanelLeft />
                </button>
                <a href="/" className="teacher-name">
                  {t.value.website}
                </a>
                <ChevronRight className="divider" />
                <span className="topic">{labelFor(page.value)}</span>
                {!authStore.value.authenticated ? <small className="example-tag">{s.value.localBadge}</small> : null}
                <div className="top-actions">
                  <button
                    aria-label={t.value.language}
                    title={t.value.language}
                    onClick={changeLanguage}
                    className="icon"
                  >
                    <Languages />
                  </button>
                  {authStore.value.authenticated ? (
                    <>
                      <a
                        href="/settings"
                        aria-label={translate.value('nav.settings')}
                        title={translate.value('nav.settings')}
                        className="icon"
                      >
                        <Settings />
                      </a>
                      <button
                        disabled={authStore.value.loading}
                        title={entry.value.signOut}
                        aria-label={entry.value.signOut}
                        onClick={async () => {
                          try {
                            await logout();
                            window.location.replace('/login');
                          } catch {
                            toast.error(translate.value('error.unknown'));
                          }
                        }}
                        className="icon"
                      >
                        <LogOut />
                      </button>
                    </>
                  ) : (
                    <>
                      {!authStore.value.error ? (
                        <a href="/login" className="text-sm whitespace-nowrap font-medium text-blue-700">
                          {entry.value.signIn}
                        </a>
                      ) : null}
                    </>
                  )}
                </div>
              </header>
              {storageError.value ? (
                <p role="alert" className="warning">
                  {t.value.storageError}
                </p>
              ) : null}
              <div
                className="feed"
                ref={View.refFor(__input, 'feedEl', (__node) => {
                  feedEl.value = __node;
                })}
              >
                {page.value === 'dashboard' ? (
                  <DashboardPage study={study} ext={ext} goto={goto} authenticated={authStore.value.authenticated} />
                ) : (
                  <>
                    {page.value === 'hub' ? (
                      <PracticeHubPage study={study} goto={goto} />
                    ) : (
                      <>
                        {page.value === 'collection' ? (
                          <QuestionBankPage study={study} ext={ext} />
                        ) : (
                          <>
                            {page.value === 'mock' ? (
                              <MockExamPage
                                ext={ext}
                                save={save}
                                exams={study.exams}
                                bind_exams={(__next) => {
                                  study.exams = __next;
                                }}
                              />
                            ) : (
                              <>
                                {page.value === 'reading' ? (
                                  <ReadingModule ext={ext} />
                                ) : (
                                  <>
                                    {page.value === 'listening' ? (
                                      <ListeningModule ext={ext} />
                                    ) : (
                                      <>
                                        {page.value === 'speaking' ? (
                                          <SpeakingModule ext={ext} />
                                        ) : (
                                          <>
                                            {page.value === 'writingFullHub' ? (
                                              <WritingFullHubPage ext={ext} />
                                            ) : (
                                              <>
                                                {page.value === 'writingCorrection' ? (
                                                  <WritingCorrectionPage ext={ext} />
                                                ) : (
                                                  <>
                                                    {routeStore.value.path === '/writing/ai-teachers' ? (
                                                      <WritingTeacherHub />
                                                    ) : (
                                                      <>
                                                        {routeStore.value.path === '/writing/ai-teachers/records' ? (
                                                          <WritingRecordsPage ext={ext} />
                                                        ) : (
                                                          <>
                                                            {routeStore.value.path === '/writing/task1-ai-teacher' ||
                                                            routeStore.value.path === '/writing/ai-teacher' ? (
                                                              <View.Fragment key={View.keyFor(routeStore.value.path)}>
                                                                {<WritingTeacherSetupPage ext={ext} />}
                                                              </View.Fragment>
                                                            ) : (
                                                              <>
                                                                {page.value === 'writing' ? (
                                                                  <WritingPortalFlow ext={ext} />
                                                                ) : (
                                                                  <>
                                                                    {page.value === 'books' ||
                                                                    page.value === 'plans' ||
                                                                    page.value === 'words' ||
                                                                    page.value === 'customCards' ? (
                                                                      <VocabSystemPage
                                                                        initialTab={
                                                                          page.value === 'words'
                                                                            ? 'notebooks'
                                                                            : page.value === 'customCards'
                                                                              ? 'decks'
                                                                              : page.value
                                                                        }
                                                                        study={study}
                                                                        ext={ext}
                                                                        authenticated={authStore.value.authenticated}
                                                                      />
                                                                    ) : (
                                                                      <>
                                                                        {page.value === 'tasks' ? (
                                                                          <Library study={study} tool="tasks" />
                                                                        ) : (
                                                                          <>
                                                                            {page.value === 'prompts' ||
                                                                            page.value === 'workshop' ||
                                                                            page.value === 'notes' ? (
                                                                              <CommunityWorkshopPage
                                                                                initialTab={page.value}
                                                                                ext={ext}
                                                                              />
                                                                            ) : (
                                                                              <>
                                                                                {page.value === 'assets' ||
                                                                                page.value === 'store' ? (
                                                                                  <AssetsStorePage
                                                                                    initialTab={page.value}
                                                                                    ext={ext}
                                                                                  />
                                                                                ) : (
                                                                                  <>
                                                                                    {page.value === 'insights' ||
                                                                                    page.value === 'profile' ||
                                                                                    page.value === 'models' ||
                                                                                    page.value === 'feedback' ? (
                                                                                      <PlatformToolsPage
                                                                                        initialTab={page.value}
                                                                                        study={study}
                                                                                        ext={ext}
                                                                                      />
                                                                                    ) : (
                                                                                      <>
                                                                                        {page.value ===
                                                                                        'customCardsResult' ? (
                                                                                          <CustomDeckResultPage
                                                                                            ext={ext}
                                                                                          />
                                                                                        ) : (
                                                                                          <>
                                                                                            {page.value ===
                                                                                            'workshopPreview' ? (
                                                                                              <WorkshopDetailPage
                                                                                                mode="preview"
                                                                                                ext={ext}
                                                                                              />
                                                                                            ) : (
                                                                                              <>
                                                                                                {page.value ===
                                                                                                'workshopEdit' ? (
                                                                                                  <WorkshopDetailPage
                                                                                                    mode="edit"
                                                                                                    ext={ext}
                                                                                                  />
                                                                                                ) : (
                                                                                                  <>
                                                                                                    {page.value ===
                                                                                                    'classroom' ? (
                                                                                                      <StudentClassPage
                                                                                                        ext={ext}
                                                                                                      />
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
              </div>
            </main>
          </div>
        </>
      );
    })();
});
export default WebsiteView;
