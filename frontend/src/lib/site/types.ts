import type { ReadingMark } from './readingMarks';
export const SKILLS = ['listening', 'speaking', 'reading', 'writing'] as const;
export type Skill = typeof SKILLS[number];

export type StudyModeId =
  | 'flashcard'
  | 'simple_flashcard'
  | 'read_aloud'
  | 'choice'
  | 'spelling'
  | 'copy'
  | 'gaze';

export type ReadingQuestionType =
  | 'multiple_choice'
  | 'true_false'
  | 'yes_no'
  | 'matching_headings'
  | 'matching_info'
  | 'matching_features'
  | 'matching_sentence'
  | 'sentence_completion'
  | 'summary_completion'
  | 'note_completion'
  | 'short_answer';

export type ListeningQuestionType =
  | 'article'
  | 'sentence'
  | 'form'
  | 'table'
  | 'flowchart'
  | 'multiple_choice'
  | 'matching'
  | 'map'
  | 'short_answer';

export type WritingTask1Type =
  | 'random'
  | 'line'
  | 'bar'
  | 'pie'
  | 'horizontal'
  | 'table'
  | 'mixed'
  | 'map'
  | 'flowchart';

export type WritingTask2Type =
  | 'opinion'
  | 'opinion_agree'
  | 'opinion_discuss'
  | 'opinion_advantages'
  | 'report'
  | 'mixed'
  | 'random'
  | 'innovation';

export type SpeakingMode = 'chat' | 'exam' | 'scenario';
export type SpeakingPart = 'part1' | 'part2' | 'part3' | 'full';
export type DifficultyBand = '6.0' | '6.5' | '7.0' | '7.5' | '8.0' | '8.5';

export type WorkflowStageId =
  | 'validate'
  | 'prepare'
  | 'invoke'
  | 'parse'
  | 'schema'
  | 'retry'
  | 'process'
  | 'persist';

export type WorkflowStageStatus = 'idle' | 'running' | 'done' | 'skipped' | 'error';

export interface WorkflowStage {
  id: WorkflowStageId;
  status: WorkflowStageStatus;
  detail?: string;
}

export interface WorkflowRunMeta {
  workflowId: string;
  endpoint: string;
  startedAt: number;
  finishedAt?: number;
  attempts: number;
  stages: WorkflowStage[];
  error?: string;
}

// ---------- User, Goals, Check-in, Assets & Store ----------

export interface UserGoals {
  examDate: string; // YYYY-MM-DD or ''
  targetOverall: number;
  targetListening: number;
  targetReading: number;
  targetWriting: number;
  targetSpeaking: number;
  dailyMinutes: number;
  displayName: string;
  avatar?: string;
  background?: string;
  blur?: number;
  backgroundStyle: string;
}

export interface CheckinRecord {
  date: string; // YYYY-MM-DD
  makeup: boolean;
  bonus: number;
}

export interface AssetTransaction {
  balanceAfter?: number;
  id: string;
  createdAt: number;
  delta: number;
  currency: 'AT_COIN';
  reason: string;
  idempotencyKey: string;
  source: 'checkin' | 'makeup' | 'store' | 'workflow' | 'admin' | 'seed' | 'legacy';
}

export interface StoreProduct {
  id: string;
  nameZh: string;
  nameEn: string;
  descZh: string;
  descEn: string;
  priceAmount: number;
  priceCurrency: 'AT_COIN' | 'CNY';
  rewardType: 'AT_COIN' | 'MAKEUP_CARD' | 'VIP';
  rewardAmount: number;
}

export interface CartItem {
  productId: string;
  quantity: number;
}

export interface BackpackItem {
  itemType: 'MAKEUP_CARD';
  count: number;
}

// ---------- Vocabulary, Notebooks, Learning Plans & Custom Decks ----------

export interface VocabBookWord {
  word: string;
  phonetic: string;
  pos: string;
  meaningZh: string;
  meaningEn: string;
  example: string;
}

export interface VocabBook {
  id: string;
  titleZh: string;
  titleEn: string;
  level: string;
  descZh: string;
  descEn: string;
  words: VocabBookWord[];
}

export interface NotebookEntry {
  grammar?: string;
  example?: string;
  id: string;
  word: string;
  phonetic: string;
  customMeaning: string;
  notes: string;
  tags: string[];
  masteryLevel: 0 | 1 | 2 | 3 | 4 | 5;
  addedAt: number;
  lastReviewed: number | null;
}

export interface VocabNotebook {
  id: string;
  title: string;
  description: string;
  color: 'blue' | 'teal' | 'slate' | 'amber' | 'rose' | 'indigo';
  isPublic: boolean;
  createdAt: number;
  entries: NotebookEntry[];
}

export interface FSRSCardState {
  cardId: string;
  reps: number;
  lapses: number;
  stability: number; // days
  difficulty: number; // 1..10
  state: 0 | 1 | 2 | 3; // 0=New, 1=Learning, 2=Review, 3=Relearning
  dueAt: number; // epoch ms
  lastReviewAt: number | null;
  version: number;
}

export interface PlanWord {
  progress?: { day: string; mode: StudyModeId; correct: number; missed: boolean; order: number };
  id: string;
  word: string;
  meaning: string;
  phonetic: string;
  example: string;
  fsrs: FSRSCardState;
}

export interface LearningPlan {
  masteryTarget?: number;
  copyRepetitions?: number;
  copyReviewDays?: number;
  favoritedAt?: number;
  articleDay?: string;
  storyDay?: string;
  practiceHistory?: {
    day: string;
    activity: 'article' | 'story';
    title: string;
    text: string;
    translation: string;
    targets: string[];
    seconds: number;
    draft: string;
    clicked: string[];
    stage: number;
    done: boolean;
  }[];
  articleText?: string;
  articleTitle?: string;
  articleTranslation?: string;
  articleTargets?: string[];
  articleReviewDays?: number;
  articleSeconds?: number;
  storyText?: string;
  storyTitle?: string;
  storyTranslation?: string;
  storyClicked?: string[];
  storyTargets?: string[];
  storySeconds?: number;
  favoriteWordIds?: string[];
  studyMode?: StudyModeId;
  id: string;
  name: string;
  dailyCount: number;
  lockedDay: string | null; // YYYY-MM-DD when study started today
  studiedTodayIds: string[];
  favorite: boolean;
  createdAt: number;
  words: PlanWord[];
  articleCopyDraft: string;
  articleCopyDone: boolean;
  storyModeStage: number;
  storyModeDone: boolean;
}

export interface CustomCard {
  id: string;
  front: string;
  back: string;
  hint: string;
  fsrs: FSRSCardState;
}

export interface CustomDeck {
  favoritedAt?: number;
  id: string;
  title: string;
  description: string;
  dailyCount: number;
  favorite: boolean;
  createdAt: number;
  cards: CustomCard[];
}

export interface ReviewUndoSnapshot {
  progress?: PlanWord['progress'];
  day?: string;
  scope: 'plan' | 'deck';
  ownerId: string;
  itemId: string;
  previous: FSRSCardState;
}

// ---------- Practice Modules ----------

export interface ReadingSubQuestion {
  number?: number;
  instructions?: string;
  id: string;
  type: ReadingQuestionType;
  prompt: string;
  options?: string[];
  answer?: string;
  explanation?: string;
  evidence?: string;
}

interface PracticeRecord {
  customDescription?: string;
  targetVocab?: string;
  customName?: string;
  elapsedSeconds?: number;
  paperId?: string;
  submitted?: boolean;
  createdAt?: number;
  source?: 'local' | 'workflow';
  copyOf?: string;
}

export interface ReadingPassageData extends PracticeRecord {
  id: string;
  label: string;
  title: string;
  paragraphs: { key: string; text: string }[];
  questions: ReadingSubQuestion[];
}

export interface ReadingConfig {
  useCustomVocab?: boolean;
  customDescription?: string;
  customName?: string;
  questionTypes?: ReadingQuestionType[];
  mode: 'single' | 'full';
  difficulty: DifficultyBand;
  questionType: ReadingQuestionType;
  judgementMode: 'normal' | 'easy';
  topic: string;
  wordCountMin: number;
  wordCountMax: number;
  absurdMode: boolean;
  fullScope: 'all' | 'single';
  passageNum: 1 | 2 | 3;
  customVocab: string;
  customPrompt: string;
}

export interface ListeningQuestion {
  number?: number;
  instructions?: string;
  id: string;
  type: ListeningQuestionType;
  prompt: string;
  options?: string[];
  answer?: string;
  explanation?: string;
}

export interface ListeningSectionData extends PracticeRecord {
  hasMap?: boolean;
  id?: string;
  number: 1 | 2 | 3 | 4;
  scenario: string;
  title: string;
  transcript: string;
  formRows?: { label: string; value: string }[];
  mapFeatures?: { label: string; x: number; y: number }[];
  mapLabels?: { key: string; label: string; x: number; y: number }[];
  questions: ListeningQuestion[];
}

export interface ListeningConfig {
  useCustomVocab?: boolean;
  customDescription?: string;
  customName?: string;
  fullScope?: 'all' | 'single';
  sectionNum?: 1 | 2 | 3 | 4;
  mode: 'single' | 'full';
  difficulty: DifficultyBand;
  practiceType: ListeningQuestionType;
  scenario: string;
  scenarioS1: string;
  scenarioS2: string;
  scenarioS3: string;
  scenarioS4: string;
  wordCountMin: number;
  wordCountMax: number;
  absurdMode: boolean;
  customVocab: string;
  customPrompt: string;
}

export interface WritingChartSeries {
  label: string;
  values: number[];
}

export interface WritingTaskDraft {
  topicCategory?: string;
 favoritedAt?:number;
  setConfig?: {
    type1: WritingTask1Type;
    type2: WritingTask2Type;
    topic: string;
    instructions: string;
    sample: boolean;
    failed?: 'task1' | 'task2';
  };
  assessmentHistory?: { at: number; response: string; feedback: string }[];
  setName?: string;
  customDescription?: string;
  imageBase64?: string;
  drillFeedback?: string;
  drillInput?: string;
  drillQuestions?: string[];
  chatSummary?: string;
  chatVocabulary?: string[];
  chatTurns?: { role: 'tutor' | 'user'; text: string; imageBase64?: string }[];
  favorite?: boolean;
  copyOf?: string;
  drillAnswers?: { prompt: string; answer: string; feedback?: string }[];
  id: string;
  taskKind: 'task1' | 'task2' | 'full_t1' | 'full_t2' | 'opinion_drill' | 'chat' | 'ai_teacher';
  subType: string;
  topic: string;
  prompt: string;
  table?: string[][];
  chartLabels?: string[];
  chartSeries?: WritingChartSeries[];
  mapSvgNote?: string;
  flowchartSteps?: string[];
  response: string;
  updatedAt: number;
  submittedAt: number | null;
  feedback: string;
  source: 'local' | 'workflow';
}

export interface WritingLessonRecord {
  lang?: 'zh' | 'en';
 incomplete?:boolean;favoritedAt?:number;
  lessonSections?: string[];
  introduction?: string;
  imageBase64?: string;
  viewpoint?: string;
  customInstructions?: string;
  id: string;
  kind: 'task1' | 'task2';
  title: string;
  subType: string;
  outline: string[];
  keyVocabulary: { term: string; note: string }[];
  sampleParagraph: string;
  favorite: boolean;
  createdAt: number;
  source: 'local' | 'workflow';
}

export interface SpeakingSessionRecord {
 partFeedback?: Partial<Record<'part1' | 'part2' | 'part3', string>>;
  submittedAt?: number;
  speechLanguage?: 'en-GB' | 'en-US';
  continuedPart3?: boolean;
  assessmentHistory?: WritingTaskDraft['assessmentHistory'];
  copyOf?: string;
  id: string;
  mode: SpeakingMode;
  part: SpeakingPart;
  scenario: string;
  modifiers: Record<string, string[]>;
  showSubtitles: boolean;
  voiceOnly: boolean;
  prompts: string[];
  transcriptNotes: string;
  targetWords?: string[];
  turns: {
    role: 'examiner' | 'candidate';
    text: string;
    at: number;
    promptIndex?: number;
    durationMs?: number;
    pronunciation?: {
      accuracy: number;
      pronunciation: number;
      fluency: number;
      completeness: number;
    } | null;
    feedback?: string;
  }[];
  feedback: string;
  createdAt: number;
  source: 'local' | 'workflow';
}

// ---------- Community, Workshop, Notes, Models, Feedback ----------

export interface PromptItem {
  id: string;
  title: string;
  skill: Skill | 'general';
  content: string;
  author: string;
  likes: number;
  liked: boolean;
  favorited: boolean;
  createdAt: number;
}

export interface WorkshopProject {
  id: string;
  title: string;
  description: string;
  html: string;
  favorite: boolean;
  createdAt: number;
  updatedAt: number;
  source: 'local' | 'workflow';
}

export interface MarkdownNoteItem {
  id: string;
  title: string;
  content: string;
  tags: string[];
  updatedAt: number;
}

export interface ShortcutItem {
  id: string;
  label: string;
  href: string;
}

export interface ModelConfigItem {
  id: string;
  name: string;
  provider: 'openai' | 'deepseek' | 'custom';
  baseUrl: string;
  model: string;
  enabled: boolean;
  // Never store API keys in browser localStorage.
  keyConfiguredOnServer: boolean;
  lastTestedAt: number | null;
  lastStatus: 'untested' | 'ok' | 'error';
}

export interface FeedbackItem {
  id: string;
  category: 'bug' | 'feature' | 'content' | 'other';
  content: string;
  status: 'open' | 'reviewing' | 'resolved';
  createdAt: number;
  reply?: string;
}

export interface SurveyItem {
  id: string;
  overall: number;
  ease: number;
  accuracy: number;
  comment: string;
  createdAt: number;
}

// ---------- Admin & Classroom (T01-T06 / S01-S05) ----------

export interface AdminManagedUser {
  id: string;
  username: string;
  role: 'student' | 'teacher' | 'admin';
  banned: boolean;
  atBalance: number;
  lastActiveAt: number;
  studyCount: number;
}

export interface BannedIpEntry {
  id: string;
  ip: string;
  reason: string;
  createdAt: number;
}

export interface ClassroomMember {
  userId: string;
  name: string;
  role: 'teacher' | 'student';
  joinedAt: number;
}

export interface ClassroomResource {
  id: string;
  version: number;
  title: string;
  skill: Skill | 'vocab' | 'mock';
  summary: string;
  answerKeyPrivate: string;
  createdAt: number;
}

export interface AssignmentSubmission {
  id: string;
  assignmentId: string;
  studentId: string;
  studentName: string;
  attemptNo: number;
  submittedAt: number;
  isLate: boolean;
  content: string;
  status: 'submitted' | 'returned' | 'graded';
  scoreDraft: number | null;
  commentDraft: string;
  publishedScore: number | null;
  publishedComment: string;
  publishedAt: number | null;
  aiDraftFeedback: string;
  auditLog: { at: number; actor: string; action: string; detail: string }[];
}

export interface ClassroomAssignment {
  id: string;
  classroomId: string;
  resourceId: string;
  resourceVersion: number;
  title: string;
  skill: Skill | 'vocab' | 'mock';
  instructions: string;
  openAt: number;
  dueAt: number;
  allowLate: boolean;
  maxAttempts: number;
  recipientIds: string[];
  submissions: AssignmentSubmission[];
}

export interface Classroom {
  id: string;
  name: string;
  description: string;
  inviteCode: string;
  inviteExpiresAt: number;
  archived: boolean;
  teacherId: string;
  teacherName: string;
  members: ClassroomMember[];
  resources: ClassroomResource[];
  assignments: ClassroomAssignment[];
}

export interface ExtendedSiteState {
  importedLibrary?: { words: string[]; noteCount: number };
  historyState?:Record<string,{hidden?:boolean;starred?:number}>;
 bankFavorites: Record<string, number>;
  bankTemplates: Partial<Record<Skill, string>>;
  version: number;
  goals: UserGoals;
  checkins: CheckinRecord[];
  dailyStudySeconds: Record<string, number>; // YYYY-MM-DD -> seconds
  atBalance: number;
  transactions: AssetTransaction[];
  backpack: BackpackItem[];
  cart: CartItem[];
  notebooks: VocabNotebook[];
  plans: LearningPlan[];
  customDecks: CustomDeck[];
  lastUndo: ReviewUndoSnapshot | null;
  readingConfig: ReadingConfig;
  readingUnderlines?: Record<string, ReadingMark[]>;
  readingHighlights: Record<string, ReadingMark[]>;
  readingPassages: ReadingPassageData[];
  readingAnswers: Record<string, string>;
  readingSubmitted: boolean;
  listeningConfig: ListeningConfig;
  listeningSections: ListeningSectionData[];
  listeningAnswers: Record<string, string>;
  listeningSubmitted: boolean;
  writingDrafts: WritingTaskDraft[];
 writingSets?: {id:string;setName:string;setConfig:NonNullable<WritingTaskDraft['setConfig']>;errors:('task1'|'task2')[]}[];
  writingLessons: WritingLessonRecord[];
  speakingSessions: SpeakingSessionRecord[];
  prompts: PromptItem[];
  workshopProjects: WorkshopProject[];
  markdownNotes: MarkdownNoteItem[];
  shortcuts: ShortcutItem[];
  modelConfigs: ModelConfigItem[];
  aiRetryLimit: number;
  selectedModelId: string;
  feedbacks: FeedbackItem[];
  surveys: SurveyItem[];
  adminUsers: AdminManagedUser[];
  bannedIps: BannedIpEntry[];
  classrooms: Classroom[];
  activeClassroomId: string;
  rolePreview: 'student' | 'teacher' | 'admin';
  lastSubmittedKeys: string[];
}
