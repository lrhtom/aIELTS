package web

import (
	"context"
	"errors"
	"strings"

	"github.com/lrhtom/aIELTS_backend/internal/ielts"
)

// Browser projections are untrusted text. They can inform an answer but can
// never authorize an action, provide a URL to fetch or select a principal.
type tutorRows struct {
	Rows      []string `json:"rows"`
	Truncated bool     `json:"truncated"`
}

func (r tutorRows) validFor(operation string) bool {
	if len(r.Rows) > 15 || r.Rows == nil {
		return false
	}
	n := 0
	for _, row := range r.Rows {
		n += len(row)
	}
	if operation == "get_study_plan" {
		return n <= 128000
	}
	return n <= 24000
}

type tutorAgent struct {
	attempts *tutorAttempts
	apply    func(ielts.TutorReply) (string, error)
	fit      func(int) (int, error)
	decide   func(ielts.TutorTrace, int) (ielts.TutorReply, error)
	lookup   func(ielts.TutorReply) (any, error)
	approve  func(ielts.TutorReply) (bool, error)
}

// A decision may contain interleaved reads, edits and paid work. The server
// owns ordering, permissions and the execution budget. Only the current
// operation may retry. A model retry sees the same observations.
func (a tutorAgent) run(ctx context.Context, prompt int) (ielts.TutorReply, int, error) {
	var trace ielts.TutorTrace
	seen := map[[3]string]bool{}
	traceTokens := 0
	var receipts []string
	failure := func(err error) (ielts.TutorReply, int, error) {
		if len(receipts) > 0 && ctx.Err() == nil && a.attempts.active() {
			return ielts.TutorReply{Answer: strings.Join(receipts, "\n\n") + "\n\n" + a.attempts.message(err)}, prompt, nil
		}
		return ielts.TutorReply{}, prompt, err
	}
	for {
		if ctx.Err() != nil || !a.attempts.active() {
			return ielts.TutorReply{}, prompt, context.Canceled
		}
		var reply ielts.TutorReply
		err := a.attempts.retry(ctx, func() error {
			var e error
			reply, e = a.decide(trace, prompt)
			trace.Repair = errors.Is(e, ielts.ErrTutorResponse) || errors.Is(e, ielts.ErrTutorBatch)
			return e
		})
		if err != nil {
			return failure(err)
		}
		if trace.Final && reply.Action != "" {
			return failure(errTutorQuota)
		}
		if !reply.ReadOnly() && !reply.NeedsApproval() || reply.Operation == mockOperation {
			return reply, prompt, nil
		}
		steps := append([]ielts.TutorReply{reply}, reply.Related...)
		if a.attempts.count+len(steps) > ielts.MaxTutorCalls {
			return failure(errTutorQuota)
		}
		results := make([]any, len(steps))
		for index, step := range steps {
			if ctx.Err() != nil || !a.attempts.active() {
				return ielts.TutorReply{}, prompt, context.Canceled
			}
			count := 1
			if step.Operation == "batch" {
				count = len(steps)
			}
			keys := [][3]string{{step.Action, step.Operation, strings.TrimSpace(step.Text)}}
			if step.Operation == "batch" {
				edits, e := approvedEdits(step)
				if e != nil {
					return failure(e)
				}
				keys = nil
				for _, edit := range edits {
					keys = append(keys, [3]string{"write", edit.Action, strings.TrimSpace(edit.Text)})
				}
			} else if step.NeedsApproval() {
				keys[0] = [3]string{"write", step.ApprovalAction(), strings.TrimSpace(step.Text)}
			} else {
				keys[0][2] = strings.ToLower(keys[0][2])
			}
			duplicate := false
			for _, key := range keys {
				if seen[key] {
					duplicate = true
				}
			}
			var value any
			if duplicate {
				trace.Final = true
				value = map[string]string{"status": "duplicate", "instruction": "Use the earlier observation. No operation was repeated."}
			} else {
				for _, key := range keys {
					seen[key] = true
				}
				approved := true
				if step.NeedsApproval() {
					if a.approve == nil {
						return failure(errTutorDenied)
					}
					approved, err = a.approve(step)
					if err != nil {
						return failure(err)
					}
				}
				a.attempts.count += count
				a.attempts.tries = 0
				switch {
				case !approved:
					value = map[string]string{"status": "declined"}
					receipts = append(receipts, "已取消。 / Cancelled.")
					trace.Final = true
				case step.ReadOnly() || step.Action == ielts.TutorSearch:
					if step.Action == ielts.TutorSearch {
						trace.Final = true
					}
					err = a.attempts.retry(ctx, func() error {
						var e error
						value, e = a.lookup(step)
						return e
					})
				default:
					if a.apply == nil {
						return failure(errTutorDenied)
					}
					var status string
					status, err = a.apply(step)
					if err == nil {
						value = map[string]string{"status": status}
						receipts = append(receipts, status)
						// A read after a write must see the new version.
						for key := range seen {
							if key[0] != "write" {
								delete(seen, key)
							}
						}
					}
				}
				if err != nil {
					if ctx.Err() != nil || !a.attempts.active() {
						return ielts.TutorReply{}, prompt, context.Canceled
					}
					reason := a.attempts.message(err)
					value = map[string]string{"status": "failed", "reason": reason}
					receipts = append(receipts, reason)
					trace.Final = true
					if errors.Is(err, ielts.ErrUnknownDelivery) || errors.Is(err, errTutorDenied) || errors.Is(err, errTutorQuota) {
						return failureWithoutRetry(receipts, prompt)
					}
					err = nil
				}
			}
			results[index] = value
			if count > 1 {
				for i := 1; i < count; i++ {
					results[i] = value
				}
				break
			}
		}
		extra, e := trace.ObserveBatch(reply, results)
		if e != nil {
			return failure(e)
		}
		prompt += extra
		traceTokens += extra
		if prompt > ielts.TutorContextLimit-ielts.MaxGenerationTokens {
			if a.fit == nil {
				return failure(ielts.ErrInput)
			}
			prompt, e = a.fit(traceTokens)
			if e != nil {
				return failure(e)
			}
		}
		if a.attempts.count >= ielts.MaxTutorCalls {
			trace.Final = true
		}
	}
}

func failureWithoutRetry(receipts []string, prompt int) (ielts.TutorReply, int, error) {
	return ielts.TutorReply{Answer: strings.Join(receipts, "\n\n")}, prompt, nil
}

// A tool suggestion alone is not authority to send financial data to a model.
func walletRequested(question, action string) bool {
	q := strings.ToLower(question)
	keywords := []string{"余额", "还有多少币", "还剩多少币", "多少at", "多少 at", "at balance", "coin balance", "how many coins", "how many at", "钱包"}
	if action == ielts.TutorTransactions {
		keywords = []string{"交易", "流水", "消费记录", "收支", "账单", "明细", "交易记录", "at history", "transactions", "ledger", "coin history"}
	}
	for _, keyword := range keywords {
		if strings.Contains(q, keyword) {
			return true
		}
	}
	return false
}

// tutorActivity is intentionally separate from the model-facing catalog.
// Ordinary replies have no phase. A visual is returned as a formatted reply.
func tutorActivity(r ielts.TutorReply) string {
	switch r.Operation {
	case ielts.TutorDiagram, ielts.TutorDemo:
		return "visualizing"
	case "search_questions", "search_memory", "search_conversations", "web_search":
		return "searching"
	case "long_task", "update_plan", "update_study_plan", "schedule_review", "create_mock_exam":
		return "planning"
	case "generate_practice", "generate_paper":
		return "generating"
	case "assess_writing", "assess_speaking":
		return "assessing"
	case "ask_user", "open_practice", "navigate":
		return "preparing"
	}
	if r.ReadOnly() {
		return "reading"
	}
	switch r.Action {
	case ielts.TutorPlan:
		return "planning"
	case ielts.TutorSaveNote, ielts.TutorCreateTodo, ielts.TutorSaveWord, ielts.TutorCard, ielts.TutorApproval:
		return "editing"
	default:
		return ""
	}
}

// Public categories are independent of the provider's arguments and results.
var tutorSubjects = map[string]string{
	"get_user_profile":     "profile",
	"get_study_overview":   "overview",
	"get_score_history":    "scores",
	"get_practice_history": "history",
	"get_practice_detail":  "answers",
	"get_mistakes":         "mistakes",
	"get_study_plan":       "plan",
	"get_todos":            "todos",
	"get_vocabulary":       "words",
	"get_notes":            "notes",
	"get_due_summary":      "due",
	"get_attempt_evidence": "evidence",
	"search_questions":     "bank",
	"generate_practice":    "practice",
	"generate_paper":       "practice",
	"assess_writing":       "writing",
	"assess_speaking":      "speaking",
	"get_writing_detail":   "essays",
	"get_speaking_detail":  "oral",
	"create_mock_exam":     "mock",
	"open_practice":        "entry",
	"search_memory":        "preferences",
	"search_conversations": "chats",
	"read_attachment":      "file",
	"web_search":           "sources",
	"ask_user":             "options",
	"update_plan":          "steps",
	"long_task":            "background",
	"navigate":             "link",
	"get_at_balance":       "balance",
	"get_at_transactions":  "ledger",
	"render_mermaid":       "diagram",
	"render_html":          "demo",
	"save_note":            "newNote",
	"create_todo":          "newTodo",
	"update_todo":          "todoChange",
	"draft_plan":           "newPlan",
	"update_study_plan":    "target",
	"add_vocabulary":       "vocabulary",
	"create_flashcards":    "cards",
	"add_to_mistakes":      "errorBook",
	"schedule_review":      "review",
	"save_memory":          "remember",
	"batch":                "changes",
	"save_word":            "word",
	"draft_card":           "card",
}

func tutorSubject(reply ielts.TutorReply) string {
	operation := reply.Operation
	if operation == "" {
		operation = strings.TrimPrefix(reply.Action, "study.")
	}
	return tutorSubjects[operation]
}
