import { derived } from '../react/store';
import { localeStore } from './index';

const zh = {
  waiting: '排队中', running: '生成中', failed: '生成失败', ready: '已就绪',
  retry: '重试此项', cancel: '取消生成', details: '查看进度', completed: '科已就绪',
  interrupted: '任务已中断，请检查生成记录后手动重试。', cancelled: '已取消生成。',
  network: '网络中断，未收到结果。请先核对生成记录。', invalid: '返回的试题不完整或格式不符。',
  unavailable: '无法加载本地题库或题目素材。', timeout: '等待响应超时，请先核对生成记录。',
  login: '请登录后再使用 Workflow 生成。', rejected: '服务未能完成请求',
  working: '可以离开本页，稍后从题库查看进度。请保持此标签页打开，刷新或关闭会中断生成。',
  cost: '重新生成会再次请求模型，可能产生费用。', progress: '试题生成进度',
};
const en: typeof zh = {
  waiting: 'Queued', running: 'Generating', failed: 'Failed', ready: 'Ready',
  retry: 'Retry this item', cancel: 'Cancel generation', details: 'View progress', completed: 'skills ready',
  interrupted: 'Interrupted. Check your generation history before retrying.', cancelled: 'Generation cancelled.',
  network: 'Connection lost. Check your generation history first.', invalid: 'The returned paper is incomplete or invalid.',
  unavailable: 'The local bank or material could not be loaded.', timeout: 'Request timed out. Check your history first.',
  login: 'Sign in to generate with Workflow.', rejected: 'The service could not complete this request',
  working: 'Track progress in the question bank. Keep this tab open. Refreshing or closing it interrupts generation.',
  cost: 'Retrying makes a new model request and may incur a charge.', progress: 'Paper generation',
};
export const jobText = derived(localeStore, (lang) => lang.startsWith('zh') ? zh : en);
