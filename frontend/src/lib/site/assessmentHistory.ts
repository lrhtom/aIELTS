import type { WritingTaskDraft, SpeakingSessionRecord } from './types';

type Submission = WritingTaskDraft | SpeakingSessionRecord;

// Legacy records only kept one report. Its corresponding answer may have
// changed since grading, so do not reconstruct an answer from the current draft.
export function assessmentHistory(item: Submission) {
  const entries = Array.isArray(item.assessmentHistory) ? item.assessmentHistory : [];
  if (!item.feedback || entries[0]?.feedback === item.feedback) return entries;
  const at = item.submittedAt ?? ('updatedAt' in item ? item.updatedAt : item.createdAt);
  return [{ at, feedback: item.feedback, response: '' }, ...entries];
}

export function recordAssessment(item: Submission, response: string, feedback: string) {
  const previous = assessmentHistory(item);
  const latest = previous[0];
  if (latest?.response !== response || latest.feedback !== feedback) {
    // Bound growth of the per-account snapshot. Each report can contain a revised essay.
    item.assessmentHistory = [{ at: Date.now(), response, feedback }, ...previous.slice(0, 4)];
  }
  item.feedback = feedback;
}
