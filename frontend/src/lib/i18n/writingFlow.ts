import { derived } from '../react/store';
import { localeStore } from './index';

const zh = {
  submit: '交卷', title: '作文结算', assess: '开始批改', later: '稍后批改', saved: '作文已保存，可在写作服务记录中重新打开。',
  short1: '这篇小作文不足 50 词，建议写满 150 词。你可以继续修改或直接批改。',
  short2: '这篇大作文不足 100 词，建议写满 250 词。你可以继续修改或直接批改。',
  examples: '填入示例题', image: '上传参考图', model: '当前模型', noModel: '请在模型设置中选择可用模型',
  drill: '观点特训', chat: '打字聊天', ready: '题目已就绪', failed: '生成失败', paused: '等待生成', retry: '重新生成此题',
  waiting: '正在生成', resume: '继续生成', recover: '已生成的题目会保留。中途离开会停止生成，返回套题后可继续。',
  cancel: '停止生成', retryDrill: '恢复上次配置', used: '已使用', more: '查看结算',
  task1: '图表、地图、流程图和表格', task2: '观点论证、报告、混合题和创新题',
  fullDesc: '按考试顺序练习大小作文', drillDesc: '分步练习观点论证', chatDesc: '通过对话练习组织论点', teacherDesc: '作文批改、教师课程与学习记录',
  line: '折线图', bar: '柱状图', pie: '饼图', horizontal: '横向柱状图', table: '表格', mixed: '组合图表', map: '地图', flowchart: '流程图', random: '随机',
  opinion: '观点类', report: '报告类', mixedEssay: '混合类', innovation: '创新类', opinion_agree: '同意与否', opinion_discuss: '双边讨论', opinion_advantages: '优缺点分析',
  agree: '说明赞同程度，并用理由和例子支持立场。', discuss: '分析双方观点，并阐明自己的看法。', advantages: '比较利弊，说明哪一方更有分量。', draw: '随机选择一种观点题型。',
  chart: '随机图表', chartHint: '从六种图表题中抽取，不含地图和流程图',
  viewpointNone: '不指定', positive: '赞同或优势', negative: '反对或劣势', both: '双边讨论', custom: '自定义立场',
  all: '不限题材', education: '教育', technology: '科技', culture: '传统与文化', urbanization: '城市化', government: '政府', environment: '环境', media: '媒体', society: '社会', abstract: '抽象与现代生活',
};
const en: typeof zh = {
  submit: 'Submit essay', title: 'Essay submitted', assess: 'Start assessment', later: 'Assess later', saved: 'Saved. You can reopen this essay in writing records.',
  short1: 'Under 50 words. Aim for at least 150. Edit your essay or continue to assessment.',
  short2: 'Under 100 words. Aim for at least 250. Edit your essay or continue to assessment.',
  examples: 'Use an example', image: 'Upload a reference image', model: 'Current model', noModel: 'Select an available model in settings',
  drill: 'Opinion drill', chat: 'Typing chat', ready: 'Ready', failed: 'Generation failed', paused: 'Waiting', retry: 'Retry this task',
  waiting: 'Generating', resume: 'Resume generation', recover: 'Ready tasks are saved. Leaving stops generation. Reopen this set to continue.',
  cancel: 'Stop generation', retryDrill: 'Restore previous settings', used: 'Used', more: 'View submission',
  task1: 'Charts, maps, flowcharts and tables', task2: 'Opinion, report, mixed and innovation',
  fullDesc: 'Practise Task 1 and Task 2 together', drillDesc: 'Step-by-step argument practice', chatDesc: 'Develop arguments in conversation', teacherDesc: 'Feedback, lessons and records',
  line: 'Line chart', bar: 'Bar chart', pie: 'Pie chart', horizontal: 'Horizontal bar', table: 'Table', mixed: 'Mixed charts', map: 'Map', flowchart: 'Flowchart', random: 'Random',
  opinion: 'Opinion essay', report: 'Two-part report', mixedEssay: 'Mixed essay', innovation: 'Innovation', opinion_agree: 'Agree or disagree', opinion_discuss: 'Discuss both views', opinion_advantages: 'Advantages vs disadvantages',
  agree: 'Explain how far you agree and support your position.', discuss: 'Discuss both sides and present your own view.', advantages: 'Compare the benefits and drawbacks.', draw: 'Draw a random opinion question.',
  chart: 'Random chart', chartHint: 'One of six chart types, excluding maps and processes',
  viewpointNone: 'No preference', positive: 'Agree or advantages', negative: 'Disagree or disadvantages', both: 'Discuss both sides', custom: 'Custom viewpoint',
  all: 'Any topic', education: 'Education', technology: 'Technology', culture: 'Culture', urbanization: 'Urbanization', government: 'Government', environment: 'Environment', media: 'Media', society: 'Society', abstract: 'Abstract and contemporary issues',
};

export const writingFlow = derived(localeStore, (language) => language.startsWith('zh') ? zh : en);

export function writingLabel(key: string) {
  const labels = writingFlow.value;
  return Object.hasOwn(labels, key) ? labels[key as keyof typeof zh] : key;
}
