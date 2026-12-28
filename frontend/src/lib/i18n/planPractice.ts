import { derived } from '../react/store';
import { localeStore } from './index';

const zh = {
  detail: '管理计划', reviewDays: '复习间隔（天）', target: '目标词', translation: '全文翻译', collected: '已收集',
  copied: '已抄写', accuracy: '准确率', time: '用时', regenerate: '重新生成', generate: 'Workflow 生成',
  replace: '重新生成成功后会替换当前内容和进度，是否继续？',
  input: '对照原文抄写，标红处为输入有误的字符。', count: '字符',
  noTargets: '当前没有可用词汇，请先在计划里添加单词。',
  error: '生成失败，当前文章和进度已保留。请检查模型或网络后重试。',
  limits: '每次生成需要 1 至 500 个目标词，每个词不能超过 500 字节。',
  missing: '生成内容缺少目标词，请重新生成。', noTranslation: '这篇文章没有保存译文。',
  storyHint: '点选文中的目标词查看释义，再次点选可取消。收集全部目标词即可完成。',
  continue: '继续练习', review: '复习今日词汇', unknown: '找不到这个学习计划。', expand: '展开侧栏', hide: '收起侧栏',
  filter: '搜索单词或释义', adjust: '调整侧栏宽度', copiedToday: '已记录本次练习', duplicate: '单词已存在于此计划。',
  source: '原文', step: '页', tomorrow: '今日目标已达成，可以复习今天学过的单词。', settings: '计划设置',
};
const en: typeof zh = {
  detail: 'Manage plan', reviewDays: 'Review interval (days)', target: 'Target words', translation: 'Translation', collected: 'Collected',
  copied: 'Copied', accuracy: 'Accuracy', time: 'Elapsed', regenerate: 'Regenerate', generate: 'Generate with Workflow',
  replace: 'Replace this text and its progress after successful regeneration?',
  input: 'Copy the passage here. Errors are marked in red.', count: 'characters',
  noTargets: 'Add words to this plan before starting a session.',
  error: 'Generation failed. The current passage and progress were preserved. Check the model or network and retry.',
  limits: 'Use 1 to 500 words, with at most 500 bytes per word.',
  missing: 'The passage is missing target words. Generate a new passage.', noTranslation: 'This passage has no saved translation.',
  storyHint: 'Select a highlighted word to collect it and see its meaning. Select it again to undo. Collect all targets to finish.',
  continue: 'Resume', review: 'Review today’s words', unknown: 'Study plan not found.', expand: 'Show sidebar', hide: 'Hide sidebar',
  filter: 'Search words or meanings', adjust: 'Adjust sidebar width', copiedToday: 'Session recorded', duplicate: 'This word is already in the plan.',
  source: 'Source', step: 'Page', tomorrow: 'Daily goal reached. You can review today’s words.', settings: 'Plan settings',
};
export const planText = derived(localeStore, (language) => language.startsWith('zh') ? zh : en);
