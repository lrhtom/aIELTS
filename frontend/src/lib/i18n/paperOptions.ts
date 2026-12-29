import { derived } from '../react/store';
import { localeStore } from './index';

const zh = {
  mode: '练习模式', single: '题型专项', full: '综合套题',
  groups: { choice: '选择题', judge: '判断题', match: '匹配题', complete: '填空题', other: '其他题型' },
  reading: '3 篇文章 · 40 题 · 60 分钟', listening: '4 节听力 · 40 题 · 约 30 分钟',
  passages: ['Passage 1 · 较易', 'Passage 2 · 中等', 'Passage 3 · 较难'],
  sections: ['Section 1 · 双人对话与表单填空', 'Section 2 · 独白、选择与地图标注', 'Section 3 · 学术讨论、选择与匹配', 'Section 4 · 学术讲座与笔记填空'],
  details: '题目信息', description: '练习说明（可选）', mixHint: '建议选择 2 至 3 种题型，最多 3 种。',
  easy: '简单 · True / False', normal: '标准 · True / False / Not Given',
  binaryHint: '根据文章事实判断陈述是否正确，只有 True 和 False 两个选项。',
  exact: '每空恰好 {n} 个词', range: '每空 {n} 至 {m} 个词',
  fun: '荒唐模式', funHint: '在生成的材料中加入幽默情节，帮助记忆。',
  vocab: '融入目标词汇', vocabHint: '每行一个单词，可用短横线分隔单词和释义。',
  noVocab: '请输入目标词汇，或关闭“融入目标词汇”后生成。',
  import: '导入今日词汇', imported: '已导入 {n} 个词，跳过 {m} 个缺少单词或释义的条目。',
  mapScenario: '地图场景', setup: '出题设置',
};
const en: typeof zh = {
  mode: 'Practice mode', single: 'By question type', full: 'Mixed paper',
  groups: { choice: 'Multiple choice', judge: 'Judgement', match: 'Matching', complete: 'Completion', other: 'Other types' },
  reading: '3 passages · 40 questions · 60 minutes', listening: '4 sections · 40 questions · about 30 minutes',
  passages: ['Passage 1 · Easier', 'Passage 2 · Moderate', 'Passage 3 · Harder'],
  sections: ['Section 1 · Dialogue and forms', 'Section 2 · Monologue, multiple choice and maps', 'Section 3 · Academic discussion, multiple choice and matching', 'Section 4 · Lecture and notes'],
  details: 'Paper details', description: 'Description (optional)', mixHint: 'Choose up to 3 types. We recommend 2 or 3.',
  easy: 'Easy · True / False', normal: 'Standard · True / False / Not Given',
  binaryHint: 'Compare the statement with the passage and choose True or False.',
  exact: 'Exactly {n} word(s) per gap', range: '{n} to {m} words per gap',
  fun: 'Absurd mode', funHint: 'Add humour to the generated material to help you remember it.',
  vocab: 'Include target words', vocabHint: 'Enter one word per line. Use a dash to separate the word and its meaning.',
  noVocab: 'Enter target words or turn off “Include target words” before generating.',
  import: 'Import today’s words', imported: 'Imported {n} words. Skipped {m} entries without a word or meaning.',
  mapScenario: 'Map setting', setup: 'Generation settings',
};
export const paperOptionsText = derived(localeStore, (lang) => lang.startsWith('zh') ? zh : en);
