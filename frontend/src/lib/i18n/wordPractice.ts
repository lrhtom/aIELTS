import { derived } from '../react/store';
import { localeStore } from './index';

const zh = {
  listen: '听发音',
  sayWord: '读英文单词',
  sayMeaning: '读中文释义',
  sayEnglish: '读英文释义',
  start: '开始识别',
  stop: '停止识别',
  listening: '正在聆听…',
  retry: '重新朗读',
  manual: '跳过识别，手动评分',
  passed: '朗读完成',
  noMatch: '没有识别到目标内容，请再读一次。',
  failure: '识别中断，请检查麦克风权限或手动评分。',
  unavailable: '浏览器不支持语音识别，可手动评分。',
  notice: '点击开始后，浏览器可能将麦克风音频发送给语音识别服务。',
  copy: '在下方连续抄写，用空格或换行分隔。',
  hide: '隐藏单词',
  reveal: '显示单词',
  days: '本词复习间隔（天）',
  repeat: '照写上方单词后继续。本次仍记为不认识。',
  wrong: '拼写不符，请重新照写。',
  known: '已掌握',
  unknown: '不认识',
};

const en: typeof zh = {
  listen: 'Play pronunciation',
  sayWord: 'Read the English word',
  sayMeaning: 'Read the Chinese meaning',
  sayEnglish: 'Read the English meaning',
  start: 'Start recognition',
  stop: 'Stop recognition',
  listening: 'Listening…',
  retry: 'Read again',
  manual: 'Skip recognition and self-rate',
  passed: 'Reading complete',
  noMatch: 'No match. Try reading it again.',
  failure: 'Recognition stopped. Check microphone access or self-rate.',
  unavailable: 'Speech recognition is unavailable. You can self-rate.',
  notice: 'When you start, the browser may send your microphone audio to its speech recognition service.',
  copy: 'Type all repetitions below, separated by spaces or new lines.',
  hide: 'Hide word',
  reveal: 'Show word',
  days: 'Review interval for this word (days)',
  repeat: 'Copy the word above to continue. This attempt still counts as a miss.',
  wrong: 'Spelling does not match. Copy the word again.',
  known: 'I know it',
  unknown: 'I don’t know it',
};

export const wordPracticeText = derived(localeStore, (lang) => lang.startsWith('zh') ? zh : en);
