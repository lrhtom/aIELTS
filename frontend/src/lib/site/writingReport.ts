type Fields = Record<string, unknown>;

const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const lines = (value: unknown) => (Array.isArray(value) ? value : [value]).map(text).filter(Boolean);
const rows = (value: unknown): Fields[] => Array.isArray(value)
  ? value.filter((entry) => entry !== null && typeof entry === 'object') : [];

function band(value: unknown) {
  const score = typeof value === 'number' ? value : Number(text(value) || NaN);
  return score >= 0 && score <= 9 ? score.toFixed(1) : '';
}

function parse(raw: string): Fields {
  try {
    const result = JSON.parse(raw);
    if (result && typeof result === 'object' && !Array.isArray(result)) return result;
  } catch {
    // Old Workflow feedback is plain text.
  }
  return { Feedback: raw };
}

export function readReport(feedback: string, task1: boolean) {
  const fields = parse(feedback);
  return {
    overall: band(fields.Overall_Band),
    summary: text(fields.Feedback) || text(fields.feedback),
    criteria: [
      { label: task1 ? 'Task Achievement' : 'Task Response', score: band(fields.Task_Response), note: text(fields.Feedback_TR) },
      { label: 'Coherence & Cohesion', score: band(fields.Coherence_Cohesion), note: text(fields.Feedback_CC) },
      { label: 'Lexical Resource', score: band(fields.Lexical_Resource), note: text(fields.Feedback_LR) },
      { label: 'Grammatical Range & Accuracy', score: band(fields.Grammatical_Range), note: text(fields.Feedback_GRA) },
    ],
    suggestions: [
      { key: 'strengths', items: lines(fields.Feedback_Strengths) },
      { key: 'improvements', items: lines(fields.Feedback_Improvements) },
      { key: 'advice', items: lines(fields.Actionable_Advice) },
      { key: 'tasks', items: lines(fields.Feedback_Tasks) },
      { key: 'path', items: lines(fields.Feedback_Path) },
    ] as const,
    sentence: rows(fields.Sentence_Corrections).map((entry) => ({
      original: text(entry.original), improved: text(entry.improved),
      label: text(entry.error_type), explanation: text(entry.explanation),
    })).filter((entry) => entry.original && entry.improved),
    vocab: rows(fields.Vocabulary_Upgrades).map((entry) => ({
      original: text(entry.original), improved: lines(entry.upgrades).join(' / '),
      label: '', explanation: text(entry.context),
    })).filter((entry) => entry.original && entry.improved),
    improved: { en: text(fields.Revised_Essay), zh: text(fields.Revised_Essay_ZH) },
    model: { en: text(fields.Model_Essay), zh: text(fields.Model_Essay_ZH) },
  };
}

type Span = { text: string; index?: number };

// Match plain text, including punctuation, without treating model output as markup or a regular expression.
export function annotate(essay: string, entries: Array<{ original: string }>): Span[] {
  const matches: { start: number; end: number; index: number }[] = [];
  for (const [index, entry] of entries.entries()) {
    if (!entry.original) continue;
    const start = essay.indexOf(entry.original);
    if (start !== -1) matches.push({ start, end: start + entry.original.length, index });
  }
  matches.sort((a, b) => a.start - b.start || b.end - a.end);
  const pieces: Span[] = [];
  let cursor = 0;
  for (const { start, end, index } of matches) {
    if (start < cursor) continue;
    if (cursor !== start) pieces.push({ text: essay.slice(cursor, start) });
    pieces.push({ text: essay.slice(start, end), index });
    cursor = end;
  }
  if (cursor < essay.length) pieces.push({ text: essay.slice(cursor) });
  return pieces;
}
