import { derived } from '../react/store';
import { localeStore } from './index';

const zh = {
  resume: '继续生成课程', partial: '详情未完成', copy: '复制重做', prepare: '复制题目重新备课',
  reference: '原图未随旧题迁移，请在作答前补传参考图。', archive: '旧版记录', recent: '新版记录',
  show: '包含已隐藏记录', restore: '恢复显示', hide: '从列表隐藏', notes: '复制到笔记编辑',
  missing: '找不到这份未完成课程，请返回服务记录查看。', retry: '重试', back: '返回写作记录',
};
const en: typeof zh = {
  resume: 'Continue lesson', partial: 'Incomplete lesson', copy: 'Retry a copy', prepare: 'Reuse lesson topic',
  reference: 'The original image is unavailable. Attach a reference image before answering.', archive: 'Legacy records', recent: 'Current records',
  show: 'Include hidden records', restore: 'Restore', hide: 'Hide from list', notes: 'Edit a copy in Notes',
  missing: 'Incomplete lesson unavailable. Check your writing records.', retry: 'Retry', back: 'Back to writing records',
};
export const lessonText = derived(localeStore, (language) => language.startsWith('zh') ? zh : en);
