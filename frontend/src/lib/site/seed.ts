import { createNewFsrsState } from './fsrs';
import type {
  ExtendedSiteState,
  ListeningSectionData,
  ReadingPassageData,
  StoreProduct,
  VocabBook,
} from './types';

import products from './catalog/products.json';

export const STORE_PRODUCTS = products as StoreProduct[];

export const VOCAB_BOOKS: VocabBook[] = [
  {
    id: 'ielts-core-academic',
    titleZh: '雅思学术核心词（精简体验集）',
    titleEn: 'IELTS Academic Core (Sample)',
    level: 'Band 6.5–7.5',
    descZh: '覆盖环境、教育、科技与城市发展等高频写作与阅读词汇。',
    descEn: 'High-frequency words for environment, education, tech, and urban topics.',
    words: [
      { word: 'mitigate', phonetic: '/ˈmɪtɪɡeɪt/', pos: 'v.', meaningZh: '缓解；减轻', meaningEn: 'to make something less severe or painful', example: 'Expanding public transport can help mitigate urban congestion.' },
      { word: 'ubiquitous', phonetic: '/juːˈbɪkwɪtəs/', pos: 'adj.', meaningZh: '无处不在的', meaningEn: 'present or found everywhere', example: 'Smartphones have become ubiquitous in modern classrooms.' },
      { word: 'incentive', phonetic: '/ɪnˈsentɪv/', pos: 'n.', meaningZh: '激励；诱因', meaningEn: 'something that encourages a person to do something', example: 'Tax reductions provide an incentive for firms to cut emissions.' },
      { word: 'feasible', phonetic: '/ˈfiːzəbl/', pos: 'adj.', meaningZh: '可行的', meaningEn: 'possible and practical to do easily', example: 'Solar microgrids are a feasible option for remote villages.' },
      { word: 'deteriorate', phonetic: '/dɪˈtɪəriəreɪt/', pos: 'v.', meaningZh: '恶化；退化', meaningEn: 'to become progressively worse', example: 'Air quality may deteriorate if industrial standards are relaxed.' },
      { word: 'allocate', phonetic: '/ˈæləkeɪt/', pos: 'v.', meaningZh: '分配；拨给', meaningEn: 'to distribute resources for a particular purpose', example: 'Councils should allocate more funding to community libraries.' },
      { word: 'resilient', phonetic: '/rɪˈzɪliənt/', pos: 'adj.', meaningZh: '有韧性的；恢复力强的', meaningEn: 'able to recover quickly from difficulties', example: 'Coastal cities need resilient infrastructure against flooding.' },
      { word: 'discrepancy', phonetic: '/dɪˈskrepənsi/', pos: 'n.', meaningZh: '差异；不一致', meaningEn: 'a lack of compatibility between two facts', example: 'Researchers investigated the discrepancy between survey and usage data.' },
    ],
  },
  {
    id: 'ielts-listening-scenarios',
    titleZh: '雅思听力高频场景词（精简体验集）',
    titleEn: 'IELTS Listening Scenarios (Sample)',
    level: 'Band 6.0–7.0',
    descZh: '租房、预约、校园导览与学术讲座中常见的拼写与同义替换词。',
    descEn: 'Spelling and paraphrase targets for housing, booking, campus, and lectures.',
    words: [
      { word: 'deposit', phonetic: '/dɪˈpɒzɪt/', pos: 'n.', meaningZh: '押金；定金', meaningEn: 'a sum paid before renting or buying', example: 'A refundable deposit is due before moving in.' },
      { word: 'accommodation', phonetic: '/əˌkɒməˈdeɪʃn/', pos: 'n.', meaningZh: '住宿', meaningEn: 'a place to stay or live', example: 'On-campus accommodation is allocated by lottery.' },
      { word: 'itinerary', phonetic: '/aɪˈtɪnərəri/', pos: 'n.', meaningZh: '行程安排', meaningEn: 'a planned route or journey', example: 'Our itinerary includes two museums and a botanical garden.' },
      { word: 'refurbish', phonetic: '/ˌriːˈfɜːbɪʃ/', pos: 'v.', meaningZh: '翻新；整修', meaningEn: 'to renovate and redecorate', example: 'The east wing will remain closed while builders refurbish the hall.' },
      { word: 'brochure', phonetic: '/ˈbrəʊʃə/', pos: 'n.', meaningZh: '宣传册', meaningEn: 'a small book with pictures and information', example: 'Check the brochure for updated ferry departure times.' },
      { word: 'dissertation', phonetic: '/ˌdɪsəˈteɪʃn/', pos: 'n.', meaningZh: '学位论文', meaningEn: 'a long essay on a particular subject', example: 'Second-year postgraduates submit their dissertation in September.' },
    ],
  },
  {
    id: 'ielts-speaking-idioms',
    titleZh: '雅思口语自然表达（精简体验集）',
    titleEn: 'IELTS Speaking Natural Phrases (Sample)',
    level: 'Band 6.5–8.0',
    descZh: '用于 Part 1/2/3 连接观点、举例与描述生活体验的地道搭配。',
    descEn: 'Natural collocations for connecting ideas and giving concrete examples.',
    words: [
      { word: 'unwind', phonetic: '/ˌʌnˈwaɪnd/', pos: 'v.', meaningZh: '放松；缓解压力', meaningEn: 'to relax after work or tension', example: 'Walking along the river helps me unwind after class.' },
      { word: 'keep track of', phonetic: '/kiːp træk əv/', pos: 'phr.', meaningZh: '跟踪；记录', meaningEn: 'to stay informed about something', example: 'A notebook helps me keep track of new expressions.' },
      { word: 'within walking distance', phonetic: '/wɪˈðɪn ˈwɔːkɪŋ ˈdɪstəns/', pos: 'phr.', meaningZh: '步行可达', meaningEn: 'close enough to walk to', example: 'There is a quiet bakery within walking distance of my flat.' },
      { word: 'shed light on', phonetic: '/ʃed laɪt ɒn/', pos: 'phr.', meaningZh: '阐明；揭示', meaningEn: 'to make something easier to understand', example: 'That documentary shed light on how vertical farms operate.' },
      { word: 'strike a balance', phonetic: '/straɪk ə ˈbæləns/', pos: 'phr.', meaningZh: '取得平衡', meaningEn: 'to find a compromise between two things', example: 'Students need to strike a balance between accuracy and fluency.' },
      { word: 'take sth for granted', phonetic: '/teɪk fə ˈɡrɑːntɪd/', pos: 'phr.', meaningZh: '认为某事理所当然', meaningEn: 'to fail to appreciate something', example: 'People often take reliable public transit for granted.' },
    ],
  },
];

export const SAMPLE_READING_PASSAGES: ReadingPassageData[] = [
  {
    id: 'rd-p1',
    label: 'Passage 1',
    title: 'Urban Tree Canopies and Summer Heat',
    paragraphs: [
      { key: 'A', text: 'Over the past two decades, municipal planners have increasingly examined how street trees affect summer microclimates. Unlike concrete and asphalt, which absorb solar radiation throughout the afternoon and release it slowly at night, leafy canopies reflect a portion of incoming light and cool surrounding air through evapotranspiration.' },
      { key: 'B', text: 'In 2021, researchers installed temperature loggers across two comparable neighbourhoods in Bristol. The eastern district contained mature deciduous trees lining more than forty per cent of its pavements, whereas the western district had undergone extensive car-park expansion with minimal planting. Afternoon street-level readings averaged 2.4°C lower in the shaded district during July heatwaves.' },
      { key: 'C', text: 'However, analysts cautioned against assuming that every species produces equal cooling benefits. Narrow ornamental saplings require several years to establish dense foliage, and some drought-sensitive varieties demand frequent irrigation during dry spells. For this reason, several councils now prioritise mixed native planting paired with permeable pavements that capture storm runoff.' },
      { key: 'D', text: 'Critically, the Bristol study measured ambient air temperature only and did not audit household electricity bills or indoor cooling equipment usage. Whether lower street temperatures translate directly into reduced residential air-conditioning costs remains a topic for longer-term metering.' },
    ],
    questions: [
      {
        id: 'rd-q1',
        type: 'true_false',
        prompt: 'The Bristol researchers recorded lower afternoon street temperatures in the neighbourhood with more mature trees.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'TRUE',
        explanation: 'Paragraph B explicitly states that afternoon street-level readings averaged 2.4°C lower in the shaded eastern district.',
        evidence: 'Afternoon street-level readings averaged 2.4°C lower in the shaded district during July heatwaves.',
      },
      {
        id: 'rd-q2',
        type: 'true_false',
        prompt: 'Households in the eastern district spent noticeably less on electricity during July.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'NOT GIVEN',
        explanation: 'Paragraph D explains that the study did not audit household electricity bills.',
        evidence: 'the Bristol study measured ambient air temperature only and did not audit household electricity bills',
      },
      {
        id: 'rd-q3',
        type: 'matching_info',
        prompt: 'Which paragraph mentions the limitations of young ornamental trees?',
        options: ['A', 'B', 'C', 'D'],
        answer: 'C',
        explanation: 'Paragraph C notes that narrow ornamental saplings take years to form dense foliage.',
        evidence: 'Narrow ornamental saplings require several years to establish dense foliage',
      },
      {
        id: 'rd-q4',
        type: 'sentence_completion',
        prompt: 'Planners pair mixed native planting with permeable pavements in order to capture _______. (NO MORE THAN TWO WORDS)',
        answer: 'storm runoff',
        explanation: 'Paragraph C concludes with "permeable pavements that capture storm runoff."',
        evidence: 'permeable pavements that capture storm runoff.',
      },
      {
        id: 'rd-q5',
        type: 'multiple_choice',
        prompt: 'What is the main purpose of Paragraph A?',
        options: [
          'To criticise concrete suppliers for urban warming',
          'To explain the physical mechanisms by which street trees moderate heat',
          'To present the final findings of the Bristol project',
          'To compare electricity tariffs between neighbourhoods',
        ],
        answer: 'To explain the physical mechanisms by which street trees moderate heat',
        explanation: 'Paragraph A contrasts asphalt heat retention with canopy reflection and evapotranspiration.',
        evidence: 'leafy canopies reflect a portion of incoming light and cool surrounding air through evapotranspiration.',
      },
    ],
  },
  {
    id: 'rd-p2',
    label: 'Passage 2',
    title: 'Modular Timber in Mid-Rise Housing',
    paragraphs: [
      { key: 'A', text: 'Cross-laminated timber (CLT) allows structural panels to be milled off site before arriving at urban plots ready for rapid crane assembly. Contractors report that fewer heavy concrete pours reduce both street closures and dust around neighbouring schools.' },
      { key: 'B', text: 'Dr Helen Park notes that timber frames remain lighter than reinforced concrete, allowing older foundation piles to support additional storeys in selected retrofit projects. Nevertheless, engineer David Okafor stresses that moisture sensors must stay active during transport and installation to prevent early warping.' },
      { key: 'C', text: 'Building insurers remain cautious about repair costs after plumbing leaks in concealed floor cavities. As a result, several housing cooperatives now require removable inspection hatches beneath kitchens and bathrooms before signing construction contracts.' },
    ],
    questions: [
      {
        id: 'rd-p2-q1',
        type: 'matching_headings',
        prompt: 'Choose the best heading for Paragraph A.',
        options: ['Off-site fabrication benefits', 'Insurance barriers to wood', 'History of European forestry'],
        answer: 'Off-site fabrication benefits',
        explanation: 'Paragraph A highlights milling off site, rapid assembly, fewer road closures, and less dust.',
        evidence: 'structural panels to be milled off site before arriving at urban plots',
      },
      {
        id: 'rd-p2-q2',
        type: 'matching_features',
        prompt: 'Who emphasises continuous moisture monitoring during transport and assembly?',
        options: ['Dr Helen Park', 'David Okafor'],
        answer: 'David Okafor',
        explanation: 'Paragraph B explicitly attributes the moisture sensor warning to David Okafor.',
        evidence: 'engineer David Okafor stresses that moisture sensors must stay active',
      },
      {
        id: 'rd-p2-q3',
        type: 'summary_completion',
        prompt: 'Housing cooperatives mandate removable inspection _______ beneath wet rooms. (ONE WORD)',
        answer: 'hatches',
        explanation: 'Paragraph C states "removable inspection hatches beneath kitchens and bathrooms".',
        evidence: 'removable inspection hatches beneath kitchens and bathrooms',
      },
      {
        id: 'rd-p2-q4',
        type: 'note_completion',
        prompt: 'CLT can shorten urban construction noise and reduce street _______. (ONE WORD)',
        answer: 'closures',
        explanation: 'Paragraph A mentions fewer heavy concrete pours reduce street closures.',
        evidence: 'reduce both street closures and dust',
      },
    ],
  },
  {
    id: 'rd-p3',
    label: 'Passage 3',
    title: 'Public Transit Timetables and Rider Trust',
    paragraphs: [
      { key: 'A', text: 'Passengers generally tolerate a modest two-minute delay better than a bus that departs thirty seconds early. Early departures break the unspoken timetable promise and force riders to wait an entire head-way cycle.' },
      { key: 'B', text: 'In the author’s view, operators who advertise ultra-frequent headways without dedicated bus lanes ultimately erode public trust. Publishing realistic running times paired with transparent disruption alerts produces higher rider satisfaction than overly optimistic schedules.' },
      { key: 'C', text: 'Pilot cities that switched from arrival promises to real-time spacing displays observed fewer bunched vehicles during rush hour. Even commuters who rarely download transit apps benefited because drivers received clearer pacing signals.' },
    ],
    questions: [
      {
        id: 'rd-p3-q1',
        type: 'yes_no',
        prompt: 'The author believes realistic schedules build greater trust than overly optimistic ones.',
        options: ['YES', 'NO', 'NOT GIVEN'],
        answer: 'YES',
        explanation: 'Paragraph B explicitly states realistic running times and transparent alerts yield higher satisfaction.',
        evidence: 'Publishing realistic running times paired with transparent disruption alerts produces higher rider satisfaction',
      },
      {
        id: 'rd-p3-q2',
        type: 'matching_sentence',
        prompt: 'Early departures cause passengers to...',
        options: ['abandon transit permanently', 'wait an entire head-way cycle', 'receive automatic fare refunds'],
        answer: 'wait an entire head-way cycle',
        explanation: 'Paragraph A says early departures force riders to wait an entire head-way cycle.',
        evidence: 'force riders to wait an entire head-way cycle.',
      },
      {
        id: 'rd-p3-q3',
        type: 'short_answer',
        prompt: 'Which tool helped drivers pace vehicles better in pilot cities? (THREE WORDS)',
        answer: 'real-time spacing displays',
        explanation: 'Paragraph C notes pilot cities switched to real-time spacing displays.',
        evidence: 'real-time spacing displays observed fewer bunched vehicles',
      },
    ],
  },
];

export const SAMPLE_LISTENING_SECTIONS: ListeningSectionData[] = [
  {
    number: 1,
    scenario: 'library_signup',
    title: 'Section 1 · Community Library Membership',
    transcript: 'Staff: Good morning, Riverside Community Library. How can I help you? Caller: Hi, I moved to Northgate last week and would like to register for a borrowing card. Staff: Certainly. Standard membership is free for local residents, though reserving newly released audiobooks costs £2 per title. Opening hours on weekdays are from 9:00 a.m. to 7:00 p.m., and on Saturdays we close at 5:00 p.m. Please bring a utility bill or tenancy agreement as proof of address. Our temporary entrance is on Cedar Lane while the main steps are being repaired.',
    formRows: [
      { label: 'Library Name', value: 'Riverside Community Library' },
      { label: 'Standard Membership Fee', value: 'Free for residents' },
      { label: 'Audiobook Reservation', value: '[Q1] per title' },
      { label: 'Temporary Entrance', value: '[Q2]' },
    ],
    questions: [
      {
        id: 'ls-q1',
        type: 'form',
        prompt: 'How much does it cost to reserve a newly released audiobook?',
        answer: '£2',
        explanation: 'The staff member says: "reserving newly released audiobooks costs £2 per title."',
      },
      {
        id: 'ls-q2',
        type: 'form',
        prompt: 'Which street is the temporary entrance located on?',
        answer: 'Cedar Lane',
        explanation: 'The speaker notes: "Our temporary entrance is on Cedar Lane."',
      },
      {
        id: 'ls-q3',
        type: 'multiple_choice',
        prompt: 'What time does the library close on Saturdays?',
        options: ['4:00 p.m.', '5:00 p.m.', '7:00 p.m.'],
        answer: '5:00 p.m.',
        explanation: 'Staff states: "on Saturdays we close at 5:00 p.m."',
      },
    ],
  },
  {
    number: 2,
    scenario: 'park_intro',
    title: 'Section 2 · Botanical Garden Map Tour',
    transcript: 'Welcome to Oakwood Botanical Garden. Starting at the South Gate, you will see the Glasshouse directly ahead on the left, behind the Information Desk. Walk east along the lake path and you will reach the Tea Pavilion overlooking the water. Opposite the Tea Pavilion, on the northern ridge, is the Alpine Rockery. The Children’s Discovery Zone sits beside the West Car Park.',
    mapLabels: [
      { key: 'A', label: 'A', x: 112, y: 120 },
      { key: 'B', label: 'B', x: 280, y: 145 },
      { key: 'C', label: 'C', x: 260, y: 60 },
      { key: 'D', label: 'D', x: 92, y: 190 },
    ],
    questions: [
      {
        id: 'ls-q4',
        type: 'map',
        prompt: 'Which letter marks the Tea Pavilion overlooking the lake?',
        options: ['A', 'B', 'C', 'D'],
        answer: 'B',
        explanation: 'Walking east along the lake path leads to the Tea Pavilion (B) overlooking the water.',
      },
      {
        id: 'ls-q5',
        type: 'map',
        prompt: 'Which letter marks the Alpine Rockery on the northern ridge?',
        options: ['A', 'B', 'C', 'D'],
        answer: 'C',
        explanation: 'Opposite the Tea Pavilion on the northern ridge is C.',
      },
    ],
  },
  {
    number: 3,
    scenario: 'group_project',
    title: 'Section 3 · Student Seminar Discussion',
    transcript: 'Maya: Have you finished analysing the interview transcripts for our urban cycling project? Liam: Almost. What surprised me most was that commuters ranked safe parking racks higher than shower facilities. Maya: Really? I expected weather shelters to come first. Let us include a table comparing survey priorities and verify our sample size before Friday.',
    questions: [
      {
        id: 'ls-q6',
        type: 'matching',
        prompt: 'Which factor did commuters rank highest in Liam’s findings?',
        options: ['Safe parking racks', 'Shower facilities', 'Weather shelters'],
        answer: 'Safe parking racks',
        explanation: 'Liam notes commuters ranked safe parking racks higher than shower facilities.',
      },
      {
        id: 'ls-q7',
        type: 'short_answer',
        prompt: 'By which day should the pair verify their sample size? (ONE WORD)',
        answer: 'Friday',
        explanation: 'Maya says: "verify our sample size before Friday."',
      },
    ],
  },
  {
    number: 4,
    scenario: 'science_lecture',
    title: 'Section 4 · Desalination Process Lecture',
    transcript: 'Today we examine reverse osmosis desalination. First, seawater passes through a coarse intake screen to remove shells and debris. Next, fine sand filtration removes suspended particles. Then high-pressure pumps push the water through semi-permeable membranes that retain dissolved salts. Finally, minerals are reintroduced before storage in municipal reservoirs.',
    questions: [
      {
        id: 'ls-q8',
        type: 'flowchart',
        prompt: 'Stage 2 removes suspended particles using fine _______ filtration. (ONE WORD)',
        answer: 'sand',
        explanation: 'The lecturer specifies "fine sand filtration removes suspended particles."',
      },
      {
        id: 'ls-q9',
        type: 'table',
        prompt: 'After the membrane step, what is reintroduced before municipal storage? (ONE WORD)',
        answer: 'minerals',
        explanation: 'The lecture concludes: "minerals are reintroduced before storage".',
      },
      {
        id: 'ls-q10',
        type: 'sentence',
        prompt: 'High-pressure pumps push water through semi-permeable _______. (ONE WORD)',
        answer: 'membranes',
        explanation: 'The speaker notes "semi-permeable membranes that retain dissolved salts."',
      },
    ],
  },
];

export const DEFAULT_WORKSHOP_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  body { font-family: system-ui, sans-serif; margin: 0; padding: 24px; background: #ffffff; color: #1f2328; }
  h1 { font-size: 20px; margin: 0 0 8px; }
  p { color: #59636e; line-height: 1.6; }
  .pill { display: inline-block; padding: 4px 10px; border-radius: 999px; background: #eff4ff; color: #1d4ed8; font-size: 12px; font-weight: 600; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin-top: 16px; }
  .card { border: 1px solid #e5e7eb; border-radius: 10px; padding: 14px; }
</style>
</head>
<body>
  <span class="pill">IELTS Speaking Part 2 Cue Sheet</span>
  <h1>Describe a quiet public place</h1>
  <p>Sandbox preview page rendered inside an isolated iframe with no access to parent cookies or state.</p>
  <div class="grid">
    <div class="card"><strong>Where</strong><p>Riverside reading room near the east bridge.</p></div>
    <div class="card"><strong>How often</strong><p>Twice a week after evening lectures.</p></div>
    <div class="card"><strong>Why</strong><p>Natural light, low noise, easy to focus.</p></div>
  </div>
</body>
</html>`;

export function createInitialExtendedState(now = Date.now()): ExtendedSiteState {
  const defaultWords = VOCAB_BOOKS[0]!.words.slice(0, 4).map((w, idx) => ({
    id: `pw-seed-${idx + 1}`,
    word: w.word,
    meaning: w.meaningZh,
    phonetic: w.phonetic,
    example: w.example,
    fsrs: createNewFsrsState(`pw-seed-${idx + 1}`, now),
  }));

  return {
    version: 1,
    bankFavorites: {},
    bankTemplates: {},
    goals: {
      examDate: '',
      targetOverall: 7.0,
      targetListening: 7.5,
      targetReading: 7.5,
      targetWriting: 6.5,
      targetSpeaking: 6.5,
      dailyMinutes: 60,
      displayName: '',
      backgroundStyle: 'clean',
    },
    checkins: [],
    dailyStudySeconds: {},
    atBalance: 10000,
    transactions: [
      {
        id: 'tx-seed-welcome',
        createdAt: now,
        delta: 10000,
        currency: 'AT_COIN',
        reason: 'Initial local demo balance (not real billing)',
        idempotencyKey: 'seed-welcome-10000',
        source: 'seed',
      },
    ],
    backpack: [{ itemType: 'MAKEUP_CARD', count: 1 }],
    cart: [],
    notebooks: [
      {
        id: 'nb-default',
        title: 'Reading Paraphrases',
        description: 'Collect synonym pairs discovered during reading practice.',
        color: 'blue',
        isPublic: false,
        createdAt: now,
        entries: [
          {
            id: 'nbe-1',
            word: 'reduce',
            phonetic: '/rɪˈdjuːs/',
            customMeaning: 'fall by / decline / cut down',
            notes: 'Watch whether the passage states the amount of decrease or the final value.',
            tags: ['reading', 'synonym'],
            masteryLevel: 2,
            addedAt: now,
            lastReviewed: null,
          },
        ],
      },
    ],
    plans: [
      {
        id: 'plan-core-sample',
        name: 'Academic Core Starter',
        dailyCount: 4,
        lockedDay: null,
        studiedTodayIds: [],
        favorite: true,
        createdAt: now,
        words: defaultWords,
        articleCopyDraft: '',
        articleCopyDone: false,
        storyModeStage: 0,
        storyModeDone: false,
      },
    ],
    customDecks: [
      {
        id: 'deck-connectors',
        title: 'Writing Task 2 Connectors',
        description: 'Custom flashcard deck scheduled locally with independent FSRS previews.',
        dailyCount: 10,
        favorite: false,
        createdAt: now,
        cards: [
          {
            id: 'cc-1',
            front: 'Consequently',
            back: 'Therefore; as a result of what was just mentioned.',
            hint: 'Cause → effect',
            fsrs: createNewFsrsState('cc-1', now),
          },
          {
            id: 'cc-2',
            front: 'Conversely',
            back: 'Introducing a statement that contrasts sharply with the previous one.',
            hint: 'Contrast',
            fsrs: createNewFsrsState('cc-2', now),
          },
        ],
      },
    ],
    lastUndo: null,
    readingConfig: {
      mode: 'single',
      difficulty: '7.0',
      questionType: 'multiple_choice',
      judgementMode: 'normal',
      topic: 'random',
      useCustomVocab: true,
      wordCountMin: 1,
      wordCountMax: 3,
      absurdMode: false,
      fullScope: 'all',
      passageNum: 1,
      customVocab: '',
      customPrompt: '',
    },
    readingHighlights: {},
    readingPassages: structuredClone(SAMPLE_READING_PASSAGES),
    readingAnswers: {},
    readingSubmitted: false,
    listeningConfig: {
      mode: 'single',
      difficulty: '7.0',
      practiceType: 'article',
      useCustomVocab: true,
      scenario: 'random',
      scenarioS1: 'random',
      scenarioS2: 'random',
      scenarioS3: 'random',
      scenarioS4: 'random',
      wordCountMin: 1,
      wordCountMax: 2,
      absurdMode: false,
      customVocab: '',
      customPrompt: '',
    },
    listeningSections: structuredClone(SAMPLE_LISTENING_SECTIONS),
    listeningAnswers: {},
    listeningSubmitted: false,
    writingSets: [],
    writingDrafts: [
      {
        id: 'wd-t1-sample',
        taskKind: 'task1',
        subType: 'line',
        topic: 'Transport Mode Share',
        prompt: 'The chart shows the percentage of commuters using car, bus, and bicycle in a coastal city between 2010 and 2020. Summarise the main features and make comparisons where relevant. Write at least 150 words.',
        chartLabels: ['2010', '2015', '2020'],
        chartSeries: [
          { label: 'Car', values: [60, 52, 45] },
          { label: 'Bus', values: [30, 33, 35] },
          { label: 'Bicycle', values: [10, 15, 20] },
        ],
        table: [
          ['Mode', '2010', '2015', '2020'],
          ['Car', '60%', '52%', '45%'],
          ['Bus', '30%', '33%', '35%'],
          ['Bicycle', '10%', '15%', '20%'],
        ],
        response: '',
        updatedAt: now,
        submittedAt: null,
        feedback: '',
        source: 'local',
      },
      {
        id: 'wd-t2-sample',
        taskKind: 'task2',
        subType: 'opinion_agree',
        topic: 'environment',
        prompt: 'Some people believe governments should invest more in public transport than in building new roads. To what extent do you agree or disagree? Write at least 250 words.',
        response: '',
        updatedAt: now,
        submittedAt: null,
        feedback: '',
        source: 'local',
      },
    ],
    writingLessons: [
      {
        id: 'wl-seed-1',
        kind: 'task2',
        title: 'Agree/Disagree Body Paragraph Structure',
        subType: 'opinion_agree',
        outline: [
          'Topic sentence stating a single clear argument.',
          'Mechanism explaining why the cause leads to the effect.',
          'Specific example grounded in realistic public policy.',
          'Short closing link back to the essay thesis.',
        ],
        keyVocabulary: [
          { term: 'excessive reliance on', note: 'more precise than "too much"' },
          { term: 'alleviate congestion', note: 'natural policy collocation' },
          { term: 'long-term viability', note: 'formal evaluative noun phrase' },
        ],
        sampleParagraph: 'Investing in reliable public transit directly reduces peak-hour congestion. When buses and light rail operate on dedicated lanes, commuters can predict journey times accurately and are more willing to leave private cars at home.',
        favorite: true,
        createdAt: now,
        source: 'local',
      },
    ],
    speakingSessions: [],
    prompts: [
      {
        id: 'pr-1',
        title: 'Writing Task 2 Logic Reviewer',
        skill: 'writing',
        content: 'Identify leaps in reasoning in my body paragraphs without rewriting the entire essay. Point out 3 concrete improvements with examples.',
        author: 'Sample Library',
        likes: 12,
        liked: false,
        favorited: true,
        createdAt: now - 86_400_000,
      },
      {
        id: 'pr-2',
        title: 'Reading Paraphrase Locator',
        skill: 'reading',
        content: 'List synonym pairs linking each question stem to its exact sentence in the passage, and mark whether the statement adds unmentioned details.',
        author: 'Sample Library',
        likes: 9,
        liked: false,
        favorited: false,
        createdAt: now - 172_800_000,
      },
    ],
    workshopProjects: [
      {
        id: 'ws-1',
        title: 'Speaking Part 2 Cue Sheet',
        description: 'Clean HTML cue card preview rendered inside a sandboxed iframe.',
        html: DEFAULT_WORKSHOP_HTML,
        favorite: true,
        createdAt: now,
        updatedAt: now,
        source: 'local',
      },
    ],
    markdownNotes: [
      {
        id: 'mn-1',
        title: 'IELTS Study Checklist',
        content: '# Weekly Focus\n\n- Review **due vocabulary cards** before practice\n- Complete 1 timed **Reading Passage**\n- Write 1 body paragraph focusing on `cohesion`\n\n> Keep local drafts synced until backend APIs are connected.',
        tags: ['plan', 'weekly'],
        updatedAt: now,
      },
    ],
    shortcuts: [
      { id: 'sc-1', label: 'Vocabulary Plans', href: '/vocabulary/plans' },
      { id: 'sc-2', label: 'Mock Exam', href: '/practice/ai/mock' },
      { id: 'sc-3', label: 'Question Bank', href: '/practice/ai/bank' },
    ],
    modelConfigs: [
      {
        id: 'mdl-deepseek',
        name: 'DeepSeek (Official route)',
        provider: 'deepseek',
        baseUrl: 'server-managed',
        model: 'deepseek-chat',
        enabled: true,
        keyConfiguredOnServer: false,
        lastTestedAt: null,
        lastStatus: 'untested',
      },
      {
        id: 'mdl-openai',
        name: 'OpenAI (Official route)',
        provider: 'openai',
        baseUrl: 'server-managed',
        model: 'gpt-4.1-mini',
        enabled: true,
        keyConfiguredOnServer: false,
        lastTestedAt: null,
        lastStatus: 'untested',
      },
    ],
    aiRetryLimit: 1,
    selectedModelId: 'mdl-deepseek',
    feedbacks: [],
    surveys: [],
    adminUsers: [
      { id: 'u-demo-1', username: 'sample_student_a', role: 'student', banned: false, atBalance: 10000, lastActiveAt: now, studyCount: 0 },
      { id: 'u-demo-2', username: 'sample_teacher_a', role: 'teacher', banned: false, atBalance: 10000, lastActiveAt: now, studyCount: 0 },
      { id: 'u-demo-3', username: 'sample_admin', role: 'admin', banned: false, atBalance: 10000, lastActiveAt: now, studyCount: 0 },
    ],
    bannedIps: [],
    classrooms: [
      {
        id: 'cls-demo-a',
        name: 'IELTS Autumn Band 7 Cohort (Local Demo)',
        description: 'Demonstrates teacher-student workflow, resource versioning, submission review, and cross-class isolation.',
        inviteCode: 'DEMO7A',
        inviteExpiresAt: now + 7 * 86_400_000,
        archived: false,
        teacherId: 'u-demo-2',
        teacherName: 'Teacher A (Demo)',
        members: [
          { userId: 'u-demo-2', name: 'Teacher A (Demo)', role: 'teacher', joinedAt: now },
          { userId: 'u-demo-1', name: 'Student A (Demo)', role: 'student', joinedAt: now },
          { userId: 'u-demo-4', name: 'Student B (Demo)', role: 'student', joinedAt: now },
        ],
        resources: [
          {
            id: 'res-1',
            version: 1,
            title: 'Task 2 Public Transport Essay',
            skill: 'writing',
            summary: 'Write at least 250 words discussing investment in public transit vs new roads.',
            answerKeyPrivate: 'Band 7 rubric: clear thesis, two developed mechanisms, concrete example, balanced tone.',
            createdAt: now,
          },
        ],
        assignments: [
          {
            id: 'asg-1',
            classroomId: 'cls-demo-a',
            resourceId: 'res-1',
            resourceVersion: 1,
            title: 'Week 1 Writing Assignment',
            skill: 'writing',
            instructions: 'Submit your draft before the deadline. Late submissions remain flagged.',
            openAt: now - 3_600_000,
            dueAt: now + 3 * 86_400_000,
            allowLate: true,
            maxAttempts: 2,
            recipientIds: ['u-demo-1', 'u-demo-4'],
            submissions: [],
          },
        ],
      },
      {
        id: 'cls-demo-b',
        name: 'Evening Speaking Cohort (Isolated Demo)',
        description: 'Separate classroom used to verify cross-class data isolation.',
        inviteCode: 'DEMO8B',
        inviteExpiresAt: now + 7 * 86_400_000,
        archived: false,
        teacherId: 'u-demo-9',
        teacherName: 'Teacher B (Demo)',
        members: [
          { userId: 'u-demo-9', name: 'Teacher B (Demo)', role: 'teacher', joinedAt: now },
        ],
        resources: [],
        assignments: [],
      },
    ],
    activeClassroomId: 'cls-demo-a',
    rolePreview: 'student',
    lastSubmittedKeys: [],
  };
}
