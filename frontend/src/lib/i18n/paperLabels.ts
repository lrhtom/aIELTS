import { localeStore } from './index';
import type { ListeningQuestionType, ReadingQuestionType } from '../site/types';

export const readingTopics = [
  'random', 'environment', 'technology', 'history', 'science', 'society', 'urbanization',
  'archaeology', 'marine_biology', 'urban_planning', 'language', 'climate', 'trade_history', 'cognition', 'renewable_energy', 'food_history', 'space', 'animal_behaviour', 'architecture', 'social_psychology', 'education', 'medicine_history', 'anthropology', 'geology', 'transport', 'music_history', 'psychology_work',
];

export const sectionScenarios = {
  1: ['random', 'accommodation', 'job_enquiry', 'gym_signup', 'travel_booking', 'library_signup', 'event_booking', 'restaurant_booking', 'phone_survey'],
  2: ['random', 'museum_tour', 'campus_orientation', 'park_intro', 'facility_opening', 'radio_show', 'event_announcement'],
  3: ['random', 'tutorial_discussion', 'group_project', 'thesis_meeting', 'assignment_review', 'research_planning'],
  4: ['random', 'history_lecture', 'science_lecture', 'social_science_lecture', 'business_lecture', 'health_lecture'],
};

export const sectionForType: Record<ListeningQuestionType, 1 | 2 | 3 | 4> = {
  form: 1, table: 1, short_answer: 1,
  map: 2,
  multiple_choice: 3, matching: 3,
  article: 4, sentence: 4, flowchart: 4,
};

const zh = {
  random: '随机', environment: '环境', technology: '科技', history: '历史', science: '科学',
  society: '社会', urbanization: '城市化',
  archaeology: '考古与古文明',
  marine_biology: '海洋生物与生态',
  urban_planning: '城市规划',
  language: '语言习得与语言学',
  climate: '气候变化与环境',
  trade_history: '古代贸易与经济史',
  cognition: '认知科学与记忆',
  renewable_energy: '可再生能源技术',
  food_history: '食物与农业史',
  space: '太空探索与天文',
  animal_behaviour: '动物行为学',
  architecture: '建筑史',
  social_psychology: '社会心理学',
  education: '教育改革',
  medicine_history: '医学史与公共卫生',
  anthropology: '文化人类学',
  geology: '地质与地球科学',
  transport: '交通与出行创新',
  music_history: '音乐与乐器史',
  psychology_work: '职场心理学',
  accommodation: '住宿咨询（租房 / 学生公寓）',
  job_enquiry: '求职咨询（兼职 / 志愿）',
  gym_signup: '健身房 / 休闲中心登记',
  travel_booking: '旅行预订（跟团 / 酒店）',
  library_signup: '图书馆 / 俱乐部登记',
  event_booking: '活动预订（音乐会 / 会议）',
  restaurant_booking: '餐厅预订',
  phone_survey: '电话调查',
  museum_tour: '博物馆 / 画廊导览',
  campus_orientation: '校园 / 学院迎新',
  park_intro: '公园 / 植物园介绍',
  facility_opening: '新设施开放通告',
  radio_show: '本地电台节目',
  event_announcement: '活动志愿者简报',
  tutorial_discussion: '课堂辅导 · 两个学生 + 老师',
  group_project: '小组作业会议',
  thesis_meeting: '与导师讨论论文',
  assignment_review: '作业互评',
  research_planning: '联合研究规划',
  history_lecture: '历史讲座（早期工业 / 古代贸易）',
  science_lecture: '科学讲座（生物 / 物理 / 生态）',
  social_science_lecture: '社会科学讲座',
  business_lecture: '商业 / 管理讲座',
  health_lecture: '医学 / 健康讲座',
};

const en: typeof zh = {
  random: 'Random', environment: 'Environment', technology: 'Technology', history: 'History', science: 'Science',
  society: 'Society', urbanization: 'Urbanization',
  archaeology: 'Archaeology & ancient civilisations',
  marine_biology: 'Marine biology & oceans',
  urban_planning: 'Urban planning',
  language: 'Language acquisition & linguistics',
  climate: 'Climate & environment',
  trade_history: 'Ancient trade & economic history',
  cognition: 'Cognitive science & memory',
  renewable_energy: 'Renewable energy tech',
  food_history: 'Food & agriculture history',
  space: 'Space & astronomy',
  animal_behaviour: 'Animal behaviour',
  architecture: 'Architecture history',
  social_psychology: 'Social psychology',
  education: 'Education reform',
  medicine_history: 'History of medicine',
  anthropology: 'Cultural anthropology',
  geology: 'Geology & earth sciences',
  transport: 'Transport & mobility',
  music_history: 'History of music',
  psychology_work: 'Workplace psychology',
  accommodation: 'Accommodation enquiry (renting / student housing)',
  job_enquiry: 'Job enquiry (part-time / volunteering)',
  gym_signup: 'Gym or leisure centre registration',
  travel_booking: 'Travel or holiday booking',
  library_signup: 'Library or club sign-up',
  event_booking: 'Event booking (concert / conference)',
  restaurant_booking: 'Restaurant reservation',
  phone_survey: 'Phone survey',
  museum_tour: 'Museum or gallery tour intro',
  campus_orientation: 'Campus orientation talk',
  park_intro: 'Park / botanical garden intro',
  facility_opening: 'New facility opening announcement',
  radio_show: 'Local radio segment',
  event_announcement: 'Event volunteer briefing',
  tutorial_discussion: 'Tutorial: two students + tutor',
  group_project: 'Group project meeting',
  thesis_meeting: 'Supervisor meeting on dissertation',
  assignment_review: 'Peer review of essays',
  research_planning: 'Planning a joint research task',
  history_lecture: 'History lecture',
  science_lecture: 'Science lecture',
  social_science_lecture: 'Social science lecture',
  business_lecture: 'Business / management lecture',
  health_lecture: 'Health / medicine lecture',
};

type Question = ListeningQuestionType | ReadingQuestionType;
type Example = [string, string, string, string];

const questions: Record<Question, Example> = {
  multiple_choice: ['选择题', 'Multiple choice', '按题目要求，从所给选项中找出与材料一致的答案。', 'Choose the option supported by the material.'],
  true_false: ['事实判断', 'True / False / Not Given', '根据文章事实判断陈述是否正确。文中没有足够信息时选 Not Given。', 'Compare the statement with the facts. Choose Not Given if evidence is missing.'],
  yes_no: ['观点判断', 'Yes / No / Not Given', '分辨作者的观点，选择 Yes、No 或 Not Given。', 'Decide whether the statement agrees with the writer’s views.'],
  matching_headings: ['段落标题匹配', 'Matching headings', '概括每段的中心意思，再选择最合适的标题。', 'Choose the heading that best summarises each paragraph.'],
  matching_info: ['段落信息匹配', 'Matching information', '找出包含指定事实或例子的段落。', 'Locate the paragraph containing each fact or example.'],
  matching_features: ['特征匹配', 'Matching features', '将研究结论、事件或特征与对应人物或类别配对。', 'Match findings, events or features with people or categories.'],
  matching_sentence: ['句尾匹配', 'Matching sentence endings', '按原文逻辑为给出的句首选择结尾。', 'Complete each sentence with the correct ending.'],
  sentence_completion: ['句子填空', 'Sentence completion', '从原文找到能补全句子的词，注意词数要求。', 'Complete each sentence with words from the passage.'],
  summary_completion: ['摘要填空', 'Summary completion', '根据原文内容补全摘要，留意同义替换。', 'Fill gaps in a summary and look for paraphrases.'],
  note_completion: ['笔记填空', 'Note completion', '按笔记层级定位原文，填写关键细节。', 'Use the note headings to locate missing details.'],
  short_answer: ['简答题', 'Short answers', '用规定词数回答具体问题，例如 How much does a ticket cost?', 'Answer within the word limit. For example, how much does a ticket cost?'],
  form: ['表单填空', 'Form completion', '在登记或预订对话中记录姓名、日期、电话号码等信息。', 'Listen for names, dates and contact details in a booking or registration.'],
  table: ['表格填空', 'Table completion', '按表格行列对比信息，例如两种会员方案的价格与开放时间。', 'Compare details such as membership fees and opening hours across rows.'],
  map: ['地图标注', 'Map labelling', '根据方位和路线指示找出地标，例如 opposite the entrance。', 'Follow directions to identify landmarks, such as a café opposite the entrance.'],
  flowchart: ['流程图填空', 'Flow-chart completion', '跟随讲解的先后顺序补全步骤，例如取样、过滤和检测。', 'Follow a sequence, such as sampling, filtering and testing.'],
  matching: ['信息匹配', 'Matching', '将讨论中每个人的观点与对应选项配对。', 'Match each speaker with the opinion they express.'],
  article: ['文章填空', 'Passage completion', '根据讲座内容补全整段笔记，注意转折和举例。', 'Complete lecture notes, listening for changes of direction and examples.'],
  sentence: ['句子填空', 'Sentence completion', '听取关键细节，补全句子，例如 The study lasted ___ months.', 'Listen for details to complete sentences such as The study lasted ___ months.'],
};

export function paperLabel(key: string) {
  const chinese = localeStore.value.startsWith('zh');
  if (Object.hasOwn(questions, key)) return questions[key as Question][chinese ? 0 : 1];
  if (Object.hasOwn(zh, key)) return (chinese ? zh : en)[key as keyof typeof zh];
  return key.replaceAll('_', ' ');
}

export function questionHint(type: Question) {
  return questions[type]?.[localeStore.value.startsWith('zh') ? 2 : 3] ?? '';
}
