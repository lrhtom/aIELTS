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
	decide   func(ielts.TutorTrace, int) (ielts.TutorReply, error)
	lookup   func(ielts.TutorReply) (any, error)
	approve  func(ielts.TutorReply) (bool, error)
}

// A model retry sees the same verified observations. It cannot re-run earlier tools.
func (a tutorAgent) run(ctx context.Context, prompt int) (ielts.TutorReply, int, error) {
	var trace ielts.TutorTrace
	seen := make(map[[3]string]bool)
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
			return ielts.TutorReply{}, prompt, err
		}
		if trace.Final && reply.Action != "" {
			return ielts.TutorReply{}, prompt, errTutorQuota
		}
		if !reply.ReadOnly() {
			switch reply.Action {
			case ielts.TutorSearch:
				approved, e := a.approve(reply)
				if e != nil {
					return ielts.TutorReply{}, prompt, e
				}
				if !approved {
					return ielts.TutorReply{Answer: "已取消。 / Cancelled."}, prompt, nil
				}
				// Only one approval is allowed in a turn.
				trace.Final = true
			default:
				if reply.Action != "" && a.attempts.count+1+len(reply.Related) > ielts.MaxTutorCalls {
					return ielts.TutorReply{}, prompt, errTutorQuota
				}
				return reply, prompt, nil
			}
		}
		batch := append([]ielts.TutorReply{reply}, reply.Related...)
		results := make([]any, len(batch))
		for index, query := range batch {
			if a.attempts.count >= ielts.MaxTutorCalls {
				results[index] = map[string]string{"status": "not executed: budget exhausted"}
				continue
			}
			var value any
			key := [3]string{query.Action, query.Operation, strings.ToLower(strings.TrimSpace(query.Text))}
			if seen[key] {
				trace.Final = true
				value = map[string]string{"status": "duplicate", "instruction": "Use the earlier observation."}
			} else {
				seen[key] = true
				err = a.attempts.run(ctx, func() error {
					var e error
					value, e = a.lookup(query)
					return e
				})
				if err != nil {
					if ctx.Err() != nil || !a.attempts.active() {
						return ielts.TutorReply{}, prompt, context.Canceled
					}
					return ielts.TutorReply{Answer: a.attempts.message(err)}, prompt, nil
				}
			}
			results[index] = value
		}
		extra, e := trace.ObserveBatch(reply, results)
		if e != nil {
			return ielts.TutorReply{}, prompt, e
		}
		prompt += extra
		if prompt > ielts.TutorContextLimit-ielts.MaxGenerationTokens {
			return ielts.TutorReply{}, prompt, ielts.ErrInput
		}
		if a.attempts.count >= ielts.MaxTutorCalls {
			trace.Final = true
		}
	}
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
	case "generate_practice":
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
