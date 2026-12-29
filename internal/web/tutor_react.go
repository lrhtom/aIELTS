package web

import (
	"context"
	"strings"

	"git.nite07.com/nite/engram/internal/ielts"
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

// Each round consumes either a tool attempt or the final response. Transient
// retries and distinct operations draw from the same per-turn allowance.
func (a tutorAgent) run(ctx context.Context, prompt int) (ielts.TutorReply, int, error) {
	var trace ielts.TutorTrace
	seen := make(map[[3]string]bool)
	for {
		if ctx.Err() != nil || !a.attempts.active() {
			return ielts.TutorReply{}, prompt, context.Canceled
		}
		reply, err := a.decide(trace, prompt)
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
				if reply.Action != "" && a.attempts.count+1+len(reply.Related) > tutorAttemptLimit {
					return ielts.TutorReply{}, prompt, errTutorQuota
				}
				return reply, prompt, nil
			}
		}
		batch := append([]ielts.TutorReply{reply}, reply.Related...)
		results := make([]any, len(batch))
		for index, query := range batch {
			if a.attempts.count >= tutorAttemptLimit {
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
		if prompt > ielts.TutorContextLimit-ielts.TutorReplyLimit {
			return ielts.TutorReply{}, prompt, ielts.ErrInput
		}
		if a.attempts.count >= tutorAttemptLimit {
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
	case "update_plan", "update_study_plan", "schedule_review", "create_mock_exam":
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
