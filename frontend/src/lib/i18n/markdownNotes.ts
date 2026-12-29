import { derived } from '../react/store';
import { localeStore } from './index';

const zh = {
  search: '搜索笔记标题', untitled: '未命名笔记', local: '已保存到本机', saving: '保存中…', failed: '本机保存失败',
  words: '词', chars: '字符', remove: '确认删除这篇笔记？', offline: '等待联网同步', conflict: '同步冲突',
};
const en: typeof zh = {
  search: 'Search note titles', untitled: 'Untitled note', local: 'Saved on this device', saving: 'Saving…', failed: 'Could not save on this device',
  words: 'words', chars: 'characters', remove: 'Delete this note?', offline: 'Waiting for connection', conflict: 'Sync conflict',
};
export const noteText = derived(localeStore, (lang) => lang.startsWith('zh') ? zh : en);
