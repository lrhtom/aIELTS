import { derived } from '../react/store';
import { localeStore } from './index';

const zh = {
  bank: '从题库抽题', model: 'Workflow 出题', custom: '指定话题（可选）',
  bankPart1: '开场问候、一个必考话题和两个其他话题，每个话题最多 4 题。',
  bankPart3: '围绕同一话题讨论，最多 6 题。',
  bankFull: 'Part 1 三个话题，Part 2 一张题卡，Part 3 最多 6 道关联问题。',
  cue: '一张题卡，准备 1 分钟，陈述最多 2 分钟。',
  generated: 'Part 1 共 10 题，Part 2 一张题卡，Part 3 共 6 题。整套依次生成三个部分。',
  saved: '已完成的部分可复用。保持原设置再试即可继续。',
  login: '请先登录以使用 Workflow。', today: '导入今日计划词汇', empty: '该计划今天没有可用的单词。',
  automatic: '回答后自动跟进', autoHint: '使用 Workflow 生成对话回复或改写 Part 1 的下一道问题，失败时可手动重试。',
  follow: '根据上一题追问', customizeNext: '根据回答调整下一题',
  accent: '地区口音', crosstalk: '对话干扰', noise: '环境音', audioquality: '音质干扰', smalltalk: '闲聊',
  brummie: '伯明翰', eastmidlands: '东米德兰兹', scouse: '利物浦', geordie: '纽卡斯尔', cockney: '伦敦东区',
  fast: '快语速', interrupt: '打断', overlap: '重叠说话', pub: '酒吧', canteen: '食堂', office: '办公室',
  street: '街道', phone: '电话', muffled: '闷声', radio: '无线电',
  are_a: '回答', are_r: '理由', are_e: '例子', corrected_text: '建议改写', are_feedback: '回答结构建议',
  length_feedback: '回答长度建议', stage: '正在生成', completed: '已完成',
};

const en: typeof zh = {
  bank: 'Question bank', model: 'Generate with Workflow', custom: 'Custom topic (optional)',
  bankPart1: 'Introduction, one core topic and two other topics, up to 4 questions each.',
  bankPart3: 'Discuss one topic with up to 6 questions.',
  bankFull: 'Three Part 1 topics, one Part 2 cue card and up to 6 related Part 3 questions.',
  cue: 'One cue card. Prepare for 1 minute and speak for up to 2 minutes.',
  generated: 'Part 1 has 10 questions, Part 2 has one cue card and Part 3 has 6 questions. A full test generates all three in sequence.',
  saved: 'Completed parts are kept. Retry with the same settings to resume.',
  login: 'Sign in to use Workflow.', today: 'Add today’s plan words', empty: 'No words in this plan for today.',
  automatic: 'Follow up automatically', autoHint: 'Workflow can reply or adapt the next Part 1 question. Retry manually if it fails.',
  follow: 'Follow up on previous answer', customizeNext: 'Adapt the next question',
  accent: 'Regional accent', crosstalk: 'Crosstalk', noise: 'Background noise', audioquality: 'Audio quality', smalltalk: 'Small talk',
  brummie: 'Brummie', eastmidlands: 'East Midlands', scouse: 'Scouse', geordie: 'Geordie', cockney: 'Cockney',
  fast: 'Fast speech', interrupt: 'Interruptions', overlap: 'Overlapping speech', pub: 'Pub', canteen: 'Canteen',
  office: 'Office', street: 'Street', phone: 'Phone', muffled: 'Muffled', radio: 'Radio',
  are_a: 'Answer', are_r: 'Reason', are_e: 'Example', corrected_text: 'Suggested rewrite',
  are_feedback: 'Answer structure', length_feedback: 'Answer length', stage: 'Generating', completed: 'Completed',
};

export const oralOptions = derived(localeStore, (lang) => lang.startsWith('zh') ? zh : en);

export function optionLabel(key: string) {
  return Object.hasOwn(oralOptions.value, key) ? oralOptions.value[key as keyof typeof zh] : key;
}
