import { derived } from '../react/store';
import { localeStore } from './index';

const zh = {
  title: '专注视线', manual: '手动', mouse: '鼠标悬停', eye: '眼动', start: '授权并打开摄像头', stop: '停止摄像头',
  notice: '画面仅在本页面内用于估算视线，不上传、不保存。切换模式、隐藏页面或退出即关闭摄像头。',
  mouseHint: '鼠标在每个字母上停留 150 毫秒可点亮，全部点亮后自动翻卡。停留在评分按钮上 600 毫秒即可打分。',
  eyeHint: '保持头部稳定，依次注视字母翻卡。注视评分按钮 600 毫秒即可打分，也可直接点击。',
  manualHint: '点击翻卡或按空格键查看释义，按 1–4 评分。', waiting: '正在等待摄像头许可…',
  denied: '摄像头不可用或未获授权，可继续使用鼠标或手动模式。', align: '标记双眼',
  alignHelp: '在明亮环境下正对摄像头。保持头部稳定，依次点击预览中左右两处瞳孔中心。',
  reset: '重新标记', begin: '开始九点校准', calibrate: '眼动校准',
  instructions: '注视亮点，保持头部不动，每个位置点击 3 次。',
  bad: '未检测到稳定的眼区画面。请调整光线、保持头部稳定，再重新标记。',
  retry: '重新校准', beginStudy: '开始眼动练习', calibrated: '已校准', close: '取消并关闭摄像头',
  speak: '朗读单词', mouseReady: '已点亮', mark: '点击预览标记瞳孔', focus: '校准点', local: '本地估算',
  inactive: '视线暂不可用，调整位置或重新校准。',
};
const en: typeof zh = {
  title: 'Focus mode', manual: 'Manual', mouse: 'Mouse hover', eye: 'Eye tracking', start: 'Allow and start camera', stop: 'Stop camera',
  notice: 'Frames are processed only in this page. No video is uploaded or saved. Switching mode, hiding the page or leaving stops the camera.',
  mouseHint: 'Hover over each letter for 150 ms. Scanning all letters flips the card. Hover over a rating for 600 ms to submit it.',
  eyeHint: 'Keep your head still and look at each letter to reveal the answer. Look at a rating for 600 ms, or click it.',
  manualHint: 'Click or press Space to reveal the answer. Use 1–4 to rate.', waiting: 'Waiting for camera permission…',
  denied: 'Camera unavailable or permission denied. Mouse and manual controls are still available.', align: 'Mark both eyes',
  alignHelp: 'Face the camera in good light. Keep your head still and click the centre of each pupil in the preview.',
  reset: 'Mark again', begin: 'Start nine-point calibration', calibrate: 'Eye calibration',
  instructions: 'Look at the highlighted dot and click it three times. Keep your head still.',
  bad: 'Unstable eye samples. Adjust the lighting and mark your eyes again.',
  retry: 'Recalibrate', beginStudy: 'Start eye tracking', calibrated: 'Calibrated', close: 'Cancel and stop camera',
  speak: 'Read word', mouseReady: 'Scanned', mark: 'Click the preview to mark pupils', focus: 'Calibration point', local: 'Local estimate',
  inactive: 'Gaze unavailable. Reposition or recalibrate.',
};

export const gazeText = derived(localeStore, (locale) => locale.startsWith('zh') ? zh : en);
export type GazeLabels = typeof zh;
