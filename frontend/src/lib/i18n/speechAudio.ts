import { derived } from '../react/store';
import { localeStore } from './index';

const zh = {
  estimated: '预计', estimateHint: '总时长为估算值，播放时按实际时长校准。',
  voice: '朗读方式', browser: '浏览器朗读', remote: '云端', consent: '云端朗读会将当前材料的完整文字发送给服务器配置的外部语音服务，可能消耗额度。不会发送你的录音。是否同意发送本次材料？',
  long: '文字超过 12,000 字节，请使用浏览器朗读。', login: '云端朗读需要登录，可改用浏览器朗读。',
  failure: '云端朗读暂不可用，可重试或改用浏览器朗读。', loading: '正在合成…',
  local: '改用浏览器朗读', prompt: '朗读问题',
};

const en: typeof zh = {
  estimated: 'Est.', estimateHint: 'The estimated duration updates as audio plays.',
  voice: 'Voice', browser: 'Browser voice', remote: 'Cloud', consent: 'Cloud playback sends the full text of this material to the external speech provider configured on the server. It may use credits. No recording is sent. Send this material?',
  long: 'This text exceeds 12,000 bytes. Use browser playback.', login: 'Sign in for cloud playback or use browser playback.',
  failure: 'Cloud playback is unavailable. Retry or use browser playback.', loading: 'Generating audio…',
  local: 'Use browser voice', prompt: 'Read question',
};

export const speechText = derived(localeStore, (locale) => locale.startsWith('zh') ? zh : en);
