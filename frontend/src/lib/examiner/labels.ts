const zh = {
  title: '口语考官', female: '女考官', male: '男考官', close: '近景', half: '半身',
  pending: '正在加载考官…', unavailable: '无法显示 3D 考官，仍可朗读和作答。', retry: '重新加载',
  expression: '骨骼与表情', reset: '恢复自然表情', demo: '口型演示', auto: '自动朗读新问题',
  yaw: '转头', nod: '点头', gaze: '视线', blink: '眨眼', brows: '眉毛', open: '张嘴', round: '圆唇', smile: '微笑',
  adapted: '模型已调整骨骼、表情或材质', speech: '朗读时同步近似口型。', hide: '隐藏', show: '显示考官',
};

const en: typeof zh = {
  title: 'Speaking examiner', female: 'Female', male: 'Male', close: 'Close-up', half: 'Half body',
  pending: 'Loading examiner…', unavailable: 'The 3D examiner is unavailable. Playback and answers still work.', retry: 'Reload',
  expression: 'Pose and expression', reset: 'Reset expression', demo: 'Mouth demo', auto: 'Read new prompts aloud',
  yaw: 'Turn', nod: 'Nod', gaze: 'Gaze', blink: 'Blink', brows: 'Brows', open: 'Jaw', round: 'Lips', smile: 'Smile',
  adapted: 'Adapted rig, expressions or materials', speech: 'Speech uses approximate mouth movements.', hide: 'Hide', show: 'Show examiner',
};

export function examinerText(locale: string) {
  return locale.startsWith('zh') ? zh : en;
}
