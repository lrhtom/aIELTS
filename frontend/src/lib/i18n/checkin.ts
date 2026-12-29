import { derived } from '../react/store';
import { localeStore } from './index';

const zh = {
  title: '每日签到',
  today: '今日签到',
  streak: '连续签到',
  total: '累计签到',
  reward: '今日奖励 AT',
  submit: '签到领 AT 币',
  busy: '签到中…',
  done: '今日已签到',
  error: '签到未确认，请稍后重试。',
  success: '签到成功，获得 {bonus} AT 币。',
  card: '额外获得 1 张补签卡！',
  milestone: '还有 {remain} 天到达 {next} 天里程碑！',
  rules:
    '每日 1,000 AT  ·  7 天 +1 万  ·  30 天 +3 万和 1 张补签卡  ·  100 天 +10 万  ·  365 天 +100 万  ·  1,000 天 +1,000 万',
};
const en: typeof zh = {
  title: 'Daily check-in',
  today: 'Today',
  streak: 'Current streak',
  total: 'Total check-ins',
  reward: 'AT earned today',
  submit: 'Check in for AT',
  busy: 'Checking in…',
  done: 'Checked in today',
  error: 'Check-in unconfirmed. Please try again.',
  success: 'You earned {bonus} AT today.',
  card: 'You also earned a makeup card!',
  milestone: '{remain} more days to reach a {next}-day streak!',
  rules:
    '1,000 AT daily  ·  7 days +10K  ·  30 days +30K and a makeup card  ·  100 days +100K  ·  365 days +1M  ·  1,000 days +10M',
};
export const checkinText = derived(localeStore, (language) => (language.startsWith('zh') ? zh : en));
