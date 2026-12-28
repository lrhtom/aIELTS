<script lang="ts">
  import {
    BookMarked, BookOpen, ChartNoAxesColumn, ChevronRight, CirclePlay, Coins,
    FileCode2, GraduationCap, Headphones, House, Languages, Layers, LibraryBig,
    ListChecks, MessageSquarePlus, Mic, NotebookPen, PanelLeft, PenLine,
    Settings, Sparkles, Store, Timer, UserRound,
  } from '@lucide/svelte';
  import { authStore, logout } from '../auth';
  import { entry } from '../i18n/entry';
  import { LogOut } from '@lucide/svelte';
  import { toast } from '../components/ui/toast';
  import { ensureCatalog, localeStore, setLocale, t as translate } from '../i18n';
  import { setLanguageInURL } from '../i18n/url';
  import { teacherText as t } from '../i18n/teacher';
  import { siteText as s } from '../i18n/site';
  import { navigate, routeStore } from '../router';
  import ModeSwitch from '../components/shell/ModeSwitch.svelte';
  import SidebarAccountBar from '../components/shell/SidebarAccountBar.svelte';
  import { links, sitePage, type SitePage } from '../site/navigation';
  import { studentData } from '../site/student.svelte';
  import Mark from './teacher/Mark.svelte';
  import Library from './teacher/Library.svelte';
  import DashboardPage from './site/DashboardPage.svelte';
  import PracticeHubPage from './site/PracticeHubPage.svelte';
  import ReadingModule from './site/ReadingModule.svelte';
  import ListeningModule from './site/ListeningModule.svelte';
  import SpeakingModule from './site/SpeakingModule.svelte';
  import MockExamPage from './site/MockExamPage.svelte';
  import WritingTeacherHub from './site/pages/WritingTeacherHub.svelte';
  import WritingTeacherSetupPage from './site/pages/WritingTeacherSetupPage.svelte';
  import WritingRecordsPage from './site/pages/WritingRecordsPage.svelte';
  import WritingPortalFlow from './site/pages/WritingPortalFlow.svelte';
  import WritingFullHubPage from './site/pages/WritingFullHubPage.svelte';
  import WritingCorrectionPage from './site/pages/WritingCorrectionPage.svelte';
  import QuestionBankPage from './site/QuestionBankPage.svelte';
  import VocabSystemPage from './site/VocabSystemPage.svelte';
  import CommunityWorkshopPage from './site/CommunityWorkshopPage.svelte';
  import AssetsStorePage from './site/AssetsStorePage.svelte';
  import PlatformToolsPage from './site/PlatformToolsPage.svelte';
  import WorkshopDetailPage from './site/pages/WorkshopDetailPage.svelte';
  import CustomDeckResultPage from './site/pages/CustomDeckResultPage.svelte';
  import StudentClassPage from './site/StudentClassPage.svelte';
  import '../components/site/site.css';
  import './teacher/teacher.css';

  const icons: Record<SitePage, typeof House> = {
    dashboard: House, hub: Sparkles, collection: LibraryBig, mock: Timer,
    listening: Headphones, reading: BookOpen, writing: PenLine, speaking: Mic,
    words: BookMarked, books: Layers, plans: CirclePlay, customCards: Layers,
    insights: ChartNoAxesColumn, notes: NotebookPen, tasks: ListChecks,
    workshop: FileCode2, prompts: Sparkles, assets: Coins, store: Store,
    profile: UserRound, models: Settings, feedback: MessageSquarePlus,
    readingResult: BookOpen, listeningResult: Headphones, writingCorrection: PenLine,
    writingFullHub: Layers, speakingSummary: Mic, customCardsResult: Layers,
    workshopPreview: FileCode2, workshopEdit: FileCode2,
    classroom: GraduationCap,
  };

  const navGroups: { title: (labels: typeof $s) => string; items: SitePage[] }[] = [
    { title: (l) => l.groupOverview, items: ['dashboard', 'insights', 'tasks'] },
    { title: (l) => l.groupPractice, items: ['hub', 'listening', 'reading', 'writing', 'speaking', 'mock', 'collection'] },
    { title: (l) => l.groupVocab, items: ['plans', 'words', 'books', 'customCards'] },
    { title: (l) => l.groupTools, items: ['notes', 'workshop', 'prompts', 'assets', 'store'] },
    { title: (l) => l.groupPlatform, items: ['profile', 'models', 'feedback', 'classroom'] },
  ];

  const page = $derived(sitePage($routeStore.path));
  const data = studentData();
  const { study, ext, save } = data;
  const storageError = $derived(data.storageError);
  let collapsed = $state(false);
  let drawer = $state(false);
  let feedEl = $state<HTMLDivElement | null>(null);

  // Reset only the main content pane scroll on navigation; keep the sidebar rail scroll untouched.
  $effect(() => {
    void $routeStore.path;
    feedEl?.scrollTo({ top: 0 });
  });

  function goto(destination: SitePage) {
    save();
    if (!storageError) navigate(links[destination]);
  }

  async function changeLanguage() {
    const lang = $localeStore.startsWith('zh') ? 'en' : 'zh-CN';
    await ensureCatalog(lang);
    setLocale(lang);
    if (!$authStore.authenticated) setLanguageInURL(lang);
  }

  function toggleMenu() {
    if (matchMedia('(max-width: 760px)').matches) drawer = !drawer;
    else collapsed = !collapsed;
  }

  function labelFor(item: SitePage): string {
    return $s[item];
  }
</script>

<svelte:head><title>{labelFor(page)} · {$t.brand}</title></svelte:head>
<svelte:window onkeydown={(event) => { if (event.key === 'Escape') drawer = false; }} />

{#snippet navItem(item: SitePage)}
  {@const Icon = icons[item]}
  <a
    class="rail-item"
    class:active={item === page}
    href={links[item]}
    aria-current={item === page ? 'page' : undefined}
    onclick={() => (drawer = false)}
  >
    <Icon /><span>{labelFor(item)}</span>
    {#if item === 'tasks' && study.tasks.length}
      <small>{study.tasks.length}</small>
    {:else if item === 'plans' && ext.plans.length}
      <small>{ext.plans.length}</small>
    {/if}
  </a>
{/snippet}

<div class="teacher-app" class:collapsed class:drawer>
  {#if drawer}<button class="shade" aria-label={$t.close} onclick={() => (drawer = false)}></button>{/if}
  <aside class="rail">
    <div class="rail-top">
      <a href="/" title={$t.back}><Mark /><b>{$t.brand}</b></a>
      <button class="icon" aria-label={$t.menu} onclick={toggleMenu}><PanelLeft /></button>
    </div>
    <nav class="rail-scroll" aria-label={$t.website}>
      {#each navGroups as group, gi}
        {#if gi > 0}<h3>{group.title($s)}</h3>{/if}
        {#each group.items as item}{@render navItem(item)}{/each}
      {/each}
      {#if $authStore.authenticated}
        <h3>{$s.engramCards}</h3>
        <a href="/today" class="rail-item"><House /><span>{$translate('nav.today')}</span></a>
        <a href="/review" class="rail-item"><CirclePlay /><span>{$translate('nav.review')}</span></a>
        <a href="/decks" class="rail-item"><Layers /><span>{$translate('nav.decks')}</span></a>
        <a href="/stats" class="rail-item"><ChartNoAxesColumn /><span>{$translate('nav.stats')}</span></a>
      {/if}
    </nav>
    <SidebarAccountBar
      role={$authStore.user?.role === 'admin' ? 'admin' : 'student'}
      displayName={ext.goals.displayName}
      balance={ext.atBalance}
    />
    <ModeSwitch />
  </aside>

  <main class="desk" style={ext.goals.backgroundStyle === 'warm' ? 'background:#fdfbf7;' : ext.goals.backgroundStyle === 'slate' ? 'background:#f6f8fb;' : ''}>
    <header class="desk-top">
      <button class="icon open-menu" aria-label={$t.menu} onclick={toggleMenu}><PanelLeft /></button>
      <a class="teacher-name" href="/">{$t.website}</a>
      <ChevronRight class="divider" /><span class="topic">{labelFor(page)}</span>
      {#if !$authStore.authenticated}<small class="example-tag">{$s.localBadge}</small>{/if}
      <div class="top-actions">
        <button class="icon" aria-label={$t.language} title={$t.language} onclick={changeLanguage}><Languages /></button>
        {#if $authStore.authenticated}
          <a class="icon" href="/settings" aria-label={$translate('nav.settings')} title={$translate('nav.settings')}><Settings /></a>
          <button class="icon" disabled={$authStore.loading} title={$entry.signOut} aria-label={$entry.signOut}
            onclick={async () => {
              try {
                await logout();
                window.location.replace('/login');
              } catch {
                toast.error($translate('error.unknown'));
              }
            }}>
            <LogOut />
          </button>
        {:else if !$authStore.error}
          <a class="text-sm whitespace-nowrap font-medium text-blue-700" href="/login">{$entry.signIn}</a>
        {/if}
      </div>
    </header>
    {#if storageError}<p class="warning" role="alert">{$t.storageError}</p>{/if}
    <div class="feed" bind:this={feedEl}>
      {#if page === 'dashboard'}
        <DashboardPage {study} {ext} {goto} authenticated={$authStore.authenticated} />
      {:else if page === 'hub'}
        <PracticeHubPage {study} {goto} />
      {:else if page === 'collection'}
        <QuestionBankPage {study} {ext} />
      {:else if page === 'mock'}
        <MockExamPage bind:exams={study.exams} {ext} {save} />
      {:else if page === 'reading'}
        <ReadingModule {ext} />
      {:else if page === 'listening'}
        <ListeningModule {ext} />
      {:else if page === 'speaking'}
        <SpeakingModule {ext} />
      {:else if page === 'writingFullHub'}
        <WritingFullHubPage {ext} />
      {:else if page === 'writingCorrection'}
        <WritingCorrectionPage {ext} />
      {:else if $routeStore.path === '/writing/ai-teachers'}
        <WritingTeacherHub />
      {:else if $routeStore.path === '/writing/ai-teachers/records'}
        <WritingRecordsPage {ext} />
      {:else if $routeStore.path === '/writing/task1-ai-teacher' || $routeStore.path === '/writing/ai-teacher'}
        {#key $routeStore.path}<WritingTeacherSetupPage {ext} />{/key}
      {:else if page === 'writing'}
        <WritingPortalFlow {ext} />
      {:else if page === 'books' || page === 'plans' || page === 'words' || page === 'customCards'}
        <VocabSystemPage
          initialTab={page === 'words' ? 'notebooks' : page === 'customCards' ? 'decks' : page}
          {study}
          {ext}
          authenticated={$authStore.authenticated}
        />
      {:else if page === 'tasks'}
        <Library {study} tool="tasks" />
      {:else if page === 'prompts' || page === 'workshop' || page === 'notes'}
        <CommunityWorkshopPage initialTab={page} {ext} />
      {:else if page === 'assets' || page === 'store'}
        <AssetsStorePage initialTab={page} {ext} />
      {:else if page === 'insights' || page === 'profile' || page === 'models' || page === 'feedback'}
        <PlatformToolsPage initialTab={page} {study} {ext} />
      {:else if page === 'customCardsResult'}
        <CustomDeckResultPage {ext} />
      {:else if page === 'workshopPreview'}
        <WorkshopDetailPage mode="preview" {ext} />
      {:else if page === 'workshopEdit'}
        <WorkshopDetailPage mode="edit" {ext} />
      {:else if page === 'classroom'}
        <StudentClassPage {ext} />
      {/if}
    </div>
  </main>
</div>
