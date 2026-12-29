import type {
  ExtendedSiteState,
  ListeningQuestion,
  ListeningQuestionType,
  ListeningSectionData,
  ReadingPassageData,
  ReadingQuestionType,
  ReadingSubQuestion,
} from './types';

type Row = Record<string, unknown>;
type Skill = 'reading' | 'listening';
type Paper =
  { skill: 'reading'; parts: ReadingPassageData[] } | { skill: 'listening'; parts: ListeningSectionData[] };

const readingTypes: ReadingQuestionType[] = [
  'multiple_choice',
  'true_false',
  'yes_no',
  'matching_headings',
  'matching_info',
  'matching_features',
  'matching_sentence',
  'sentence_completion',
  'summary_completion',
  'note_completion',
  'short_answer',
];
const listeningTypes: ListeningQuestionType[] = [
  'article',
  'sentence',
  'form',
  'table',
  'flowchart',
  'multiple_choice',
  'matching',
  'map',
  'short_answer',
];

function row(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return typeof value === 'string' ? value.trim() : '';
}

function requireValue(ok: unknown): asserts ok {
  if (!ok) throw new Error('Incomplete legacy exercise');
}

function records(value: unknown, limit = 80): Row[] {
  requireValue(Array.isArray(value) && value.length && value.length <= limit && value.every(row));
  return value;
}

function decode(value: unknown): Row {
  const data: unknown = typeof value === 'string' ? JSON.parse(value) : value;
  requireValue(row(data));
  return data;
}

function paragraphs(passage: string) {
  requireValue(passage);
  const lines = passage
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.map((line, i) => {
    const labelled = line.match(
      /^(?:\*\*)?(?:Paragraph\s+)?(?:\[([A-Z])\]|\(([A-Z])\)|([A-Z])[.:)]|([A-Z])(?=\s{2,}))(?:\*\*)?\s*(.+)$/,
    );
    return labelled
      ? { key: labelled[1] || labelled[2] || labelled[3] || labelled[4]!, text: labelled[5]! }
      : { key: i < 26 ? String.fromCharCode(65 + i) : String(i + 1), text: line };
  });
}

function answerOf(q: Row) {
  const values = Array.isArray(q.answers)
    ? q.answers
    : Array.isArray(q.answer)
      ? q.answer
      : [q.answer ?? q.answers];
  const answers = values.map(text).filter(Boolean);
  if (!answers.length && text(q.answer)) answers.push(text(q.answer));
  requireValue(answers.length);
  return [...new Set(answers)].join(' | ');
}

function choices(bank: unknown, answer: string) {
  const entries: [string, string][] = [];
  function add(key: string, value: unknown) {
    const label = row(value) ? text(value.text ?? value.label ?? value.value) : text(value);
    requireValue(key && label);
    entries.push([key, label === key ? key : key + '. ' + label]);
  }
  if (Array.isArray(bank)) {
    for (const [i, value] of bank.entries()) {
      if (row(value)) {
        add(text(value.key ?? value.letter ?? value.roman ?? value.id), value);
        continue;
      }
      if (Array.isArray(value)) {
        add(text(value[0]), value[1]);
        continue;
      }
      const label = text(value);
      requireValue(label);
      const key = label.match(/^([a-z]|[ivx]+)(?:[.)]\s+|$)/i)?.[1] ?? String.fromCharCode(65 + i);
      entries.push([key, label]);
    }
  } else if (row(bank)) {
    for (const [key, value] of Object.entries(bank)) add(key.trim(), value);
  }
  requireValue(entries.length >= 2);
  const expected = answer.toLowerCase();
  const correct =
    entries.find(([key]) => key.toLowerCase() === expected) ??
    entries.find(
      ([, label]) =>
        label.toLowerCase() === expected ||
        label.replace(/^(?:[a-z]|[ivx]+)[.)]\s+/i, '').toLowerCase() === expected,
    );
  requireValue(correct);
  return { options: entries.map(([, label]) => label), answer: correct[1] };
}

function optionsFor(type: string, group: Row, q: Row, answer: string) {
  if (type === 'true_false' || type === 'yes_no') {
    const options = type === 'yes_no' ? ['Yes', 'No'] : ['True', 'False'];
    const binary =
      group.judgementMode === 'easy' ||
      (!group.judgementMode &&
        row(q.options) &&
        Object.keys(q.options).length === 2 &&
        'True' in q.options &&
        'False' in q.options);
    if (type === 'yes_no' || !binary) options.push('Not Given');
    const normalized = answer.replace(/[\s_-]/g, '').toLowerCase();
    const correct = options.find(
      (option) =>
        option.toLowerCase().replace(' ', '') === normalized ||
        (option === 'Not Given' ? normalized === 'ng' : option[0]!.toLowerCase() === normalized),
    );
    requireValue(correct);
    return { options, answer: correct };
  }
  if (type === 'multiple_choice') return choices(q.options, answer);
  if (type === 'matching_info') return choices(group.paragraph_labels, answer);
  if (type === 'matching_headings') return choices(group.headings_bank, answer);
  if (type === 'matching_features') return choices(group.features_bank, answer);
  if (type === 'matching_sentence') return choices(group.endings_bank, answer);
  if (type === 'matching') return choices(group.options_bank, answer);
  if (type === 'map') return choices(group.options, answer);
  if (type === 'summary_completion' && group.word_bank) return choices(group.word_bank, answer);
  return { answer };
}

// Numbered blanks restart within a group even when the question IDs span the paper.
// Materialise one editable blank at a time. Other blanks remain references, never answers.
function blankContext(group: Row, questions: Row[], start: number) {
  const body =
    text(group.form_content) ||
    text(group.note_content) ||
    text(group.table_content) ||
    text(group.flowchart_content) ||
    text(group.summary_text) ||
    text(group.blanked_passage) ||
    (group.type === 'article' ? text(group.passage) : '');
  const prompts = new Map<number, string>();
  const formRows: NonNullable<ListeningSectionData['formRows']> = [];
  if (!body) return { prompts, formRows };
  let order = 0;
  const numbered = body.replace(/\((\d+)\)\s*_+|_{2,}|\[Q(\d+)\]/gi, (_, first, second) => {
    const n = Number(first || second || order + 1);
    order++;
    const index = n <= questions.length ? n - 1 : questions.findIndex((q) => Number(q.id) === n);
    requireValue(index >= 0 && index < questions.length);
    return '[Q' + (start + index) + ']';
  });
  for (const line of numbered
    .split(/\n+/)
    .map((part) => part.trim())
    .filter(Boolean)) {
    const colon = line.search(/[:：]/);
    const split = colon > 0 && !line.slice(0, colon).includes('[Q');
    formRows.push(
      split
        ? { label: line.slice(0, colon), value: line.slice(colon + 1).trim() }
        : { label: '', value: line },
    );
    for (const slot of line.matchAll(/\[Q(\d+)\]/g)) {
      const number = Number(slot[1]);
      requireValue(!prompts.has(number));
      const context = line.length > 400 ? line.slice(Math.max(0, slot.index - 145), slot.index + 145) : line;
      prompts.set(number, context.replace(slot[0], '_____'));
    }
  }
  return { prompts, formRows };
}

function mapPoints(group: Row) {
  const map = group.map;
  requireValue(row(map));
  const width = Number(map.width ?? 600);
  const height = Number(map.height ?? 400);
  requireValue(Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0);
  const features: NonNullable<ListeningSectionData['mapFeatures']> = [];
  const labels = records(map.landmarks, 100).flatMap((point) => {
    const key = text(point.label || point.id).toUpperCase();
    if (!/^[A-Z]$/.test(key)) {
      if (
        key &&
        typeof point.x === 'number' &&
        typeof point.y === 'number' &&
        point.x >= 0 &&
        point.x <= width &&
        point.y >= 0 &&
        point.y <= height
      ) {
        features.push({
          label: text(point.label) || key,
          x: (100 * point.x) / width,
          y: (100 * point.y) / height,
        });
      }
      return [];
    }
    requireValue(
      typeof point.x === 'number' &&
        typeof point.y === 'number' &&
        point.x >= 0 &&
        point.x <= width &&
        point.y >= 0 &&
        point.y <= height,
    );
    return [{ key, label: key, x: (100 * point.x) / width, y: (100 * point.y) / height }];
  });
  const keys = new Set(labels.map((point) => point.key));
  requireValue(
    keys.size >= 2 &&
      keys.size === labels.length &&
      new Set(labels.map((point) => point.x + '/' + point.y)).size === labels.length,
  );
  requireValue(
    Array.isArray(group.options) && group.options.every((option) => keys.has(text(option).toUpperCase())),
  );
  return { labels, features };
}

function questionGroups(part: Row, skill: Skill) {
  const groups = skill === 'reading' ? part.sections : part.subsections;
  if (groups !== undefined && groups !== null) return records(groups);
  return [part];
}

function parse(skill: string | undefined, source: unknown): Paper | null {
  if (skill !== 'reading' && skill !== 'listening') return null;
  try {
    const envelope = decode(source);
    if (envelope.skill && envelope.skill !== skill) return null;
    const content = decode(envelope.content ?? envelope.content_json ?? envelope);
    const title = text(envelope.title) || text(content.title);
    const material = skill === 'reading' ? content.passages : content.sections;
    const input = material === undefined ? [content] : records(material, skill === 'reading' ? 3 : 4);
    const reading: ReadingPassageData[] = [];
    const listening: ListeningSectionData[] = [];
    const copyOf = 'legacy:' + skill + ':' + (text(envelope.id) || 'history');
    let next = 1;

    for (const [index, part] of input.entries()) {
      const passage = text(part.passage) || text(part.transcript);
      requireValue(passage);
      const number = Number(part.passageNum ?? part.sectionNum ?? index + 1);
      requireValue(Number.isInteger(number) && number >= 1 && number <= (skill === 'reading' ? 3 : 4));
      const name = text(part.title) || title || (skill === 'reading' ? 'Passage ' : 'Section ') + number;
      const base = {
        id: '',
        copyOf,
        title: name,
        customName: title || name,
        source: 'local' as const,
        submitted: false,
      };
      const readingQuestions: ReadingSubQuestion[] = [];
      const listeningQuestions: ListeningQuestion[] = [];
      const formRows: NonNullable<ListeningSectionData['formRows']> = [];
      let mapLabels: ListeningSectionData['mapLabels'];
      let mapFeatures: ListeningSectionData['mapFeatures'];
      for (const group of questionGroups(part, skill)) {
        const rawType = text(group.questionType) || text(group.sectionType) || text(group.type);
        const type = skill === 'listening' && rawType === 'note' ? 'article' : rawType;
        const questions = records(group.questions);
        const first = Number(group.startId ?? questions[0]?.id);
        if (Number.isSafeInteger(first) && first > next && first <= 80) next = first;
        const { prompts, formRows: rows } = blankContext(group, questions, next);
        if (type === 'form' && prompts.size === questions.length) formRows.push(...rows);
        if (type === 'map') {
          requireValue(!mapLabels);
          const points = mapPoints(group);
          mapLabels = points.labels;
          mapFeatures = points.features;
        }
        const instructions = [
          group.instructions,
          group.wordLimit,
          group.summary_intro,
          group.note_intro,
          group.form_intro,
          group.flowchart_intro,
          group.table_intro,
          group.matching_intro,
          group.short_intro,
        ]
          .map(text)
          .filter(Boolean)
          .join('\n');
        for (const q of questions) {
          const kind = type || text(q.questionType) || text(q.type);
          const heading =
            kind === 'matching_headings' && text(q.paragraph) ? 'Paragraph ' + text(q.paragraph) : '';
          const prompt = prompts.get(next) || text(q.question) || text(q.prompt) || heading;
          requireValue(prompt && next <= 80);
          const question = {
            id: '',
            number: next++,
            prompt: prompt.replace(/_{2,}/g, '_____'),
            explanation: text(q.explanation) || undefined,
            instructions: instructions || undefined,
            ...optionsFor(kind, group, q, answerOf(q)),
          };
          if (skill === 'reading') {
            const readingType = readingTypes.find((value) => value === kind);
            requireValue(readingType);
            readingQuestions.push({
              ...question,
              type: readingType,
              evidence: text(q.evidence) || undefined,
            });
          } else {
            const listeningType = listeningTypes.find((value) => value === kind);
            requireValue(listeningType && (kind !== 'map' || mapLabels));
            listeningQuestions.push({ ...question, type: listeningType });
          }
        }
      }
      if (skill === 'reading') {
        reading.push({
          ...base,
          label: 'Passage ' + number,
          paragraphs: paragraphs(passage),
          questions: readingQuestions,
        });
      } else {
        listening.push({
          ...base,
          number: number as ListeningSectionData['number'],
          transcript: passage,
          scenario: text(part.scenario),
          questions: listeningQuestions,
          mapLabels,
          mapFeatures,
          formRows: formRows.length ? formRows : undefined,
        });
      }
    }
    return skill === 'reading' ? { skill, parts: reading } : { skill, parts: listening };
  } catch {
    // Keep a partial or unsupported record in the original history viewer.
    return null;
  }
}

export function canRepeatPaper(skill: string | undefined, source: unknown): boolean {
  return parse(skill, source) !== null;
}

export function repeatPaper(
  site: ExtendedSiteState,
  skill: string | undefined,
  source: unknown,
): string | null {
  const paper = parse(skill, source);
  if (!paper) return null;
  const paperId = crypto.randomUUID();
  const createdAt = Date.now();
  for (const part of paper.parts) {
    part.id = crypto.randomUUID();
    part.paperId = paperId;
    part.createdAt = createdAt;
    for (const question of part.questions) question.id = crypto.randomUUID();
  }
  if (paper.skill === 'reading') site.readingPassages.unshift(...paper.parts);
  else site.listeningSections.unshift(...paper.parts);
  return '/' + paper.skill + '?bankId=' + paperId;
}
