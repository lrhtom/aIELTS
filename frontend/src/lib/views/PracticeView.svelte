<script lang="ts">
  import { routeStore } from '../router';
  import { authStore } from '../auth';
  import VocabSystemPage from './site/VocabSystemPage.svelte';
  import { teacherText as t } from '../i18n/teacher';
  import { siteText as s } from '../i18n/site';
  import { sitePage } from '../site/navigation';
  import { studentData } from '../site/student.svelte';
  import '../components/site/site.css';
  import '../components/site/practice.css';
  import ReadingModule from './site/ReadingModule.svelte';
  import ListeningModule from './site/ListeningModule.svelte';
  import SpeakingModule from './site/SpeakingModule.svelte';
  import MockExamPage from './site/MockExamPage.svelte';
  import ResultReviewPage from './site/pages/ResultReviewPage.svelte';
  import WritingPortalFlow from './site/pages/WritingPortalFlow.svelte';
  import QuestionBankPage from './site/QuestionBankPage.svelte';
  import WritingLessonPage from './site/pages/WritingLessonPage.svelte';
  import WritingRecordsPage from './site/pages/WritingRecordsPage.svelte';
  import WritingCorrectionPage from './site/pages/WritingCorrectionPage.svelte';
  import WritingFullHubPage from './site/pages/WritingFullHubPage.svelte';
  import SpeakingSummaryPage from './site/pages/SpeakingSummaryPage.svelte';

  const data = studentData();
  const { save } = data;
  const page = $derived(sitePage($routeStore.path));
</script>

<svelte:head><title>{$s[page]} · {$t.brand}</title></svelte:head>

<main class="practice-screen" data-page={page} data-route={$routeStore.path}>
  {#if data.storageError}<p class="site-alert error" role="alert">{$t.storageError}</p>{/if}
  {#if $routeStore.path.startsWith('/vocabulary/')}
    <VocabSystemPage initialTab="plans" ext={data.ext} study={data.study} authenticated={$authStore.authenticated} />
  {:else if page === 'mock'}
    <MockExamPage bind:exams={data.study.exams} ext={data.ext} id={$routeStore.params.id} {save} />
  {:else if page === 'reading'}
    <ReadingModule ext={data.ext} initialTab="practice" />
  {:else if page === 'listening'}
    <ListeningModule ext={data.ext} initialTab="practice" />
  {:else if page === 'collection'}
    <QuestionBankPage study={data.study} ext={data.ext} />
  {:else if $routeStore.path === '/writing/ai-teachers/records'}
    <WritingRecordsPage ext={data.ext} />
  {:else if $routeStore.path === '/writing/task1-ai-teacher/lesson' || $routeStore.path === '/writing/ai-teacher/lesson'}
    <WritingLessonPage ext={data.ext} />
  {:else if page === 'writing'}
    <WritingPortalFlow ext={data.ext} />
  {:else if page === 'speaking'}
    <SpeakingModule ext={data.ext} viewMode="chat" />
  {:else if page === 'readingResult'}
    <ResultReviewPage skill="reading" study={data.study} ext={data.ext} />
  {:else if page === 'listeningResult'}
    <ResultReviewPage skill="listening" study={data.study} ext={data.ext} />
  {:else if page === 'writingCorrection'}
    <WritingCorrectionPage ext={data.ext} />
  {:else if page === 'writingFullHub'}
    <WritingFullHubPage ext={data.ext} />
  {:else if page === 'speakingSummary'}
    <SpeakingSummaryPage ext={data.ext} />
  {/if}
</main>
