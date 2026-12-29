import { derived } from '../react/store';
import { localeStore } from './index';

const zh = {
  upload: '上传这段录音转写', uploadConsent: '将这段录音发送给服务器配置的语音转写服务？请勿上传隐私信息。成功后会替换当前转写，你仍可修改。',
  uploadError: '转写不可用，请重试或手动填写。录音和原转写已保留。', uploading: '正在转写…',
  invalid: '请描述一个可进行英语对话的具体情境。', check: '检查情景并开始', checkFailed: '无法验证此情景，请检查内容或稍后重试。',
  effects: '口音、插话和寒暄用于生成台词。背景音在本机合成。电话、闷声和无线电滤镜仅作用于生成的语音。',
  filtered: '生成并播放带滤镜的语音', ambient: '播放背景音', mute: '关闭背景音',
  image: '下载 PNG', copy: '复制图片', copied: '图片已复制', refused: '无法复制，请下载 PNG。', failedImage: '生成图片失败，仍可导出文本。',
  reviewPart: '分项批改', overallReport: '考官总评', duration: '录音时长（秒）', unknown: '旧记录无题号，无法区分分项。',
  speech: '浏览器英语识别', speechNotice: '启用后，浏览器可能将麦克风音频发送给语音识别服务。',
  unsupported: '浏览器不支持英语识别，录音后可选择上传转写或手动填写。', partial: '识别未完成，请回听并校对转写。',
  british: '英式英语', american: '美式英语', loading: '正在等待麦克风权限', listening: '录音中',
  processing: '正在整理录音', ready: '可以作答', reviewed: '已记录回答', showTimer: '显示录音计时',
  grade: '本地发音评测', gradeNotice: '首次评测需加载约 116 MiB 模型。录音在本机评测，提交回答后可继续下一题。',
  local: '本地估算', localHint: '语音项为本地估算，非官方成绩。未评测项不计入均值。',
  scoring: '正在本机评测发音…', noScore: '本次录音未能评分，文字回答已保留。', noRecording: '未评测录音',
  accuracy: '准确度', pronunciation: '发音', fluency: '流利度', completeness: '完整度',
  round: '轮次', average: '平均', table: '逐轮评分', overview: '分项表现', coverage: '词汇覆盖率',
  submit: '交卷并查看结果', confirm: '仍有未答题目，确认交卷？', resume: '继续作答', report: '口语结算',
  finish: '结束练习', part3: '继续 Part 3', part3Failed: '没有找到对应的 Part 3 话题。', skip: '跳过准备',
  expand: '显示题目', collapse: '隐藏题目', words: '目标词汇', none: '未设置目标词汇', score: '本轮评分',
  correct: '请核对识别内容后发送。', draft: '如需评测，请发送与本次录音对应的转写。', text: '文字评语来自 Workflow，仅评价作答内容。',
  retryAudio: '重新录制将替换本次录音和转写，是否继续？', discard: '放弃本次录音', abandon: '放弃当前录音与转写？',
  all: '全部轮次', answerReview: '回答复盘', recorded: '已评测录音', action: '查看本轮', practiceAgain: '重新练习',
};

const en: typeof zh = {
  upload: 'Transcribe this recording online', uploadConsent: 'Send this recording to the configured transcription provider? Avoid sensitive content. The result will replace your editable transcript.',
  uploadError: 'Transcription unavailable. Retry or enter text manually. Your clip and draft were kept.', uploading: 'Transcribing…',
  invalid: 'Describe a specific situation for an English conversation.', check: 'Check scenario and start', checkFailed: 'Could not verify this scenario. Check the description or retry later.',
  effects: 'Accent, crosstalk and small talk affect the dialogue. Ambient noise is generated locally. Phone, muffled and radio filters apply only to generated speech.',
  filtered: 'Generate and play filtered speech', ambient: 'Play ambient noise', mute: 'Mute ambient noise',
  image: 'Download PNG', copy: 'Copy image', copied: 'Image copied', refused: 'Unable to copy. Download the PNG instead.', failedImage: 'Unable to render an image. Text export remains available.',
  reviewPart: 'Assess this Part', overallReport: 'Examiner summary', duration: 'Recorded seconds', unknown: 'Older answers have no question numbers and cannot be assigned to Parts.',
  speech: 'Browser English recognition', speechNotice: 'Your browser may send microphone audio to its speech recognition service.',
  unsupported: 'Dictation is unavailable. Record first, then choose online transcription or enter text manually.', partial: 'Recognition incomplete. Check your transcript.',
  british: 'British English', american: 'American English', loading: 'Waiting for microphone permission', listening: 'Recording',
  processing: 'Preparing the recording', ready: 'Ready', reviewed: 'Answer saved', showTimer: 'Show recording timer',
  grade: 'Local pronunciation assessment', gradeNotice: 'The first assessment loads about 116 MiB. Recordings are assessed locally while you continue.',
  local: 'Local estimate', localHint: 'Speech estimates are computed locally and are unofficial. Missing scores are excluded.',
  scoring: 'Assessing pronunciation locally…', noScore: 'No speech score available. Your written answer was saved.', noRecording: 'Audio not assessed',
  accuracy: 'Accuracy', pronunciation: 'Pronunciation', fluency: 'Fluency', completeness: 'Completeness',
  round: 'Turn', average: 'Average', table: 'Scores by turn', overview: 'Performance', coverage: 'Vocabulary coverage',
  submit: 'Submit and view results', confirm: 'Some questions are unanswered. Submit anyway?', resume: 'Resume', report: 'Speaking results',
  finish: 'End practice', part3: 'Continue to Part 3', part3Failed: 'No matching Part 3 questions found.', skip: 'Skip preparation',
  expand: 'Show question', collapse: 'Hide question', words: 'Target vocabulary', none: 'No target vocabulary', score: 'Turn scores',
  correct: 'Review your transcript before sending.', draft: 'Send the transcript that corresponds to this recording.', text: 'Workflow comments evaluate the text only.',
  retryAudio: 'Recording again replaces this clip and transcript. Continue?', discard: 'Discard recording', abandon: 'Discard this recording and transcript?',
  all: 'All turns', answerReview: 'Answer review', recorded: 'Recordings assessed', action: 'Review this turn', practiceAgain: 'Practise again',
};

export const speakingPractice = derived(localeStore, (locale) => locale.startsWith('zh') ? zh : en);
export type SpeakingLabels = typeof zh;
