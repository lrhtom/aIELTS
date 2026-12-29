import { derived } from '../react/store';
import { localeStore } from './index';

const zh = {
  confirmStart: '正在确认开考时间，连接恢复后会自动继续。',
  skipped: '未在 5 秒内开始作答，本题记为未答。',
  grammar: '语法', vocab: '词汇', relevance: '切题度', coherence: '连贯性', depth: '深度',
  overall: '综合估分', language: '文本估分', exportReport: '导出报告', previousStep: '上一步',
  candidate: '我的回答', examiner: '考官', previous: '上一题', next: '下一题', read: '朗读问题',
  followUp: '生成追问', scenario: '生成情景', target: '目标词汇', targetHint: '用逗号或换行分隔单词和短语',
  used: '已使用', insert: '插入', answer: '回答', rounds: '对话轮次', noTurn: '尚未提交回答，返回对话继续作答。',
  pending: '请先发送当前回答，再切换问题或查看报告。', review: '逐轮批改', settings: '会话设置',
  voiceHint: '录音后请回听并填写转写文本，或使用键盘听写。仅转写文本参与批改。',
  textReview: '批改仅依据文字，未检测发音、语调与语速。', question: '问题', remove: '确定删除该对话和所有回答吗？',
  failure: '本次请求未完成，已保留原有内容。请重试。', note: '文字转写', timeUp: '时间到',
  ready: '准备回答', waiting: '本题尚未作答', longTurn: '个人陈述', full: '完整口试',
  skill: '科目', answered: '已答', mark: '标记', marked: '已标记', mistakes: '仅看错题与未答题',
  clear: '清空本题', allCorrect: '全部正确', correct: '答对', total: '总计', task: '任务',
  reportLocked: '完成全部四科后解锁成绩与解析。', part: '部分', passage: '文章',
  localPaper: '本地整套试题', workflowPaper: '按配置生成', sampleHint: '使用固定听读试卷，写作按题型选取样题，口语从题库抽题。',
  workflowHint: '通过 Workflow 生成听读各 40 题及两道写作题，口语从题库抽题。',
  generated: '生成中', noAnswer: '尚无可批改的作答', analysis: '逐题解析',
  oral: '口语从题库抽取 Part 1、Part 2 及关联的 Part 3。', input: '填写答案',
  autoSubmit: '倒计时结束自动交卷', reviewAfter: '提交后进入下一科，四科全部结束后可查看解析。',
};

const en: typeof zh = {
  confirmStart: 'Confirming the start time. The exam will continue automatically when connected.',
  skipped: 'No response started within 5 seconds. This question was left unanswered.',
  grammar: 'Grammar', vocab: 'Vocabulary', relevance: 'Relevance', coherence: 'Coherence', depth: 'Depth',
  overall: 'Estimated overall band', language: 'Text estimate', exportReport: 'Export report', previousStep: 'Previous step',
  candidate: 'My answer', examiner: 'Examiner', previous: 'Previous', next: 'Next', read: 'Read question',
  followUp: 'Generate follow-up', scenario: 'Generate scenario', target: 'Target vocabulary',
  targetHint: 'Separate words and phrases with commas or line breaks', used: 'Used', insert: 'Insert',
  answer: 'Answer', rounds: 'Turns', noTurn: 'No answers yet. Return to the conversation to respond.',
  pending: 'Send your draft before switching questions or reviewing the report.', review: 'Review turn',
  settings: 'Conversation settings', voiceHint: 'Listen back and transcribe your answer, or use keyboard dictation. Only text is assessed.',
  textReview: 'Assessment uses text only. Pronunciation, intonation and pace are not measured.',
  question: 'Question', remove: 'Delete this conversation and all its answers?',
  failure: 'Request failed. Your work is saved. Try again.', note: 'Transcription', timeUp: 'Time is up',
  ready: 'Get ready', waiting: 'Not answered yet', longTurn: 'Long turn', full: 'Full interview',
  skill: 'Skill', answered: 'Answered', mark: 'Flag', marked: 'Flagged', mistakes: 'Incorrect or unanswered only',
  clear: 'Clear answer', allCorrect: 'All correct', correct: 'Correct', total: 'Total', task: 'Task',
  reportLocked: 'Results and analysis unlock after all four skills.', part: 'Part', passage: 'Passage',
  localPaper: 'Full practice paper', workflowPaper: 'Generate with settings',
  sampleHint: 'Fixed listening and reading papers, writing samples by type and prompts from the speaking bank.',
  workflowHint: 'Workflow generates 40 listening questions, 40 reading questions and two writing tasks. Speaking uses the topic bank.',
  generated: 'Generating', noAnswer: 'No response to assess', analysis: 'Question analysis',
  oral: 'Includes Part 1, Part 2 and related Part 3 questions from the topic bank.', input: 'Enter answer',
  autoSubmit: 'Automatically submits when time runs out',
  reviewAfter: 'Continue to the next section after submission. Analysis unlocks when all four are complete.',
};

export const examText = derived(localeStore, (lang) => lang.startsWith('zh') ? zh : en);
