import type { MarkdownNoteItem } from './types';

export function noteTags(raw: string) {
  return [...new Set(raw.split(/[,，]/).map((value) => value.trim()).filter(Boolean))];
}

export function noteCounts(text: string) {
  const cjk = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u3040-\u30FF\uAC00-\uD7AF]/g;
  const words = (text.match(cjk)?.length ?? 0) + text.replace(cjk, ' ').split(/\s+/).filter(Boolean).length;
  return { words, chars: text.replace(/\s/g, '').length };
}

export function findNotes(notes: MarkdownNoteItem[], input: string) {
  const query = input.trim().toLowerCase();
  return query ? notes.filter((note) => note.title.toLowerCase().includes(query)) : notes;
}
