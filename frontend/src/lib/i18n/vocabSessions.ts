import { derived } from '../react/store';
import { localeStore } from './index';

const zh = {
  mcq: '选择题', dictation: '听写', complete: '补全单词', training: '专项训练', start: '开始训练', next: '下一题',
  input: '每行一个词和释义，例如 climate - 气候', choiceHint: '选择题至少需要四个不同的释义。',
  invalidInput: '请补齐每行单词和释义。', manual: '自定义词表', mixed: '学习计划和词书', shuffle: '随机出题',
  result: '本次训练结果', mistakes: '错题', repeat: '再练一次', repeatWrong: '重练错题', finished: '查看结果',
  missing: '练习不存在或已过期，请返回重新开始。', unknown: '找不到这个生词本。', wrong: '错误', answer: '你的答案',
  cards: '本次卡片', average: '平均评分', due: '只练到期卡片', all: '全部卡片', resume: '继续学习',
  cardLimit: '本次卡片上限', notice: '浏览器未能保存本次进度，请勿刷新。', first: '请先选择词表或输入要练习的词汇。',
  from: '词汇来源', play: '播放发音', badge: '本次评分', changed: '卡片已删除或已在其他会话评分，请重新开始。',
};
const en: typeof zh = {
  mcq: 'Multiple choice', dictation: 'Dictation', complete: 'Complete the word', training: 'Vocabulary training', start: 'Start practice', next: 'Next',
  input: 'One entry per line, e.g. climate - weather patterns', choiceHint: 'Multiple choice requires at least four different meanings.',
  invalidInput: 'Include a word and meaning on each line.', manual: 'Custom list', mixed: 'Study plans and books', shuffle: 'Shuffle words',
  result: 'Practice results', mistakes: 'Mistakes', repeat: 'Practice again', repeatWrong: 'Retry mistakes', finished: 'See results',
  missing: 'Session unavailable. Go back to start again.', unknown: 'Notebook not found.', wrong: 'Incorrect', answer: 'Your answer',
  cards: 'Cards this session', average: 'Average rating', due: 'Due cards only', all: 'All cards', resume: 'Resume session',
  cardLimit: 'Session size', notice: 'Progress could not be saved. Avoid reloading this page.', first: 'Select a list or add words to start.',
  from: 'Vocabulary source', play: 'Play pronunciation', badge: 'Rating', changed: 'A card was removed or reviewed elsewhere. Start a new session.',
};
export const vocabSessionText = derived(localeStore, (lang) => lang.startsWith('zh') ? zh : en);
