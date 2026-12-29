// Web Speech has no audio metadata. Use normal-speed time, like a recording,
// and replace each estimate once its utterance has actually finished.
export function speechTimeline(sentences: string[], measured: readonly number[]) {
  let duration = 0;
  const segments = sentences.map((sentence, index) => {
    const start = duration;
    const words = Array.from(sentence.matchAll(/\S+/g));
    const pauses = sentence.match(/[,;:]/g)?.length ?? 0;
    const estimate = Math.max(1, words.length * 0.4 + pauses * 0.15 + 0.3);
    duration += measured[index] || estimate;
    return { start, end: duration, words, sentence };
  });
  return { segments, duration };
}

export function speechAt(timeline: ReturnType<typeof speechTimeline>, seconds: number) {
  const index = timeline.segments.findIndex((item) => item.end > seconds);
  const segment = timeline.segments[index];
  if (!segment) return undefined;
  const fraction = Math.max(0, seconds - segment.start) / (segment.end - segment.start);
  const word = segment.words[Math.floor(fraction * segment.words.length)];
  return { index, segment, text: segment.sentence.slice(word?.index ?? 0) };
}
