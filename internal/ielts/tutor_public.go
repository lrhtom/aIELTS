package ielts

import "strings"

// Never expose protocol artifacts in public answers.
// This additional presentation filter covers recognizable protocol artifacts,
// including names split between adjacent stream events.
var internalMarkers = []string{
	"get_due_summary", "get_attempt_evidence", "draft_card", "draft_plan",
	"get_at_balance", "get_at_transactions", "save_note", "create_todo", "save_word", "render_mermaid", "render_html",
	"tool_call", "tool_use", "tooluse", "<tool", "<function_call", "<think", "item/approval", "item/agentmessage",
	"turn/start", "thread/resume", "/api/v1/", "internal/ielts/", "internal/web/", "frontend/src/", "authorization: bearer",
	"system prompt", "system message:", "系统提示词", "工具调用参数", "调用工具：", "工具名称：", "aielts_model_key",
}

func init() {
	for _, group := range catalog {
		if group.name != "visual" && group.name != "coach" && group.name != "practice" {
			internalMarkers = append(internalMarkers, group.name)
		}
		for _, op := range group.operations {
			if strings.Contains(op, "_") {
				internalMarkers = append(internalMarkers, op)
			}
		}
	}
}

func restrictedReply() TutorReply {
	return TutorReply{Answer: "我可以帮你讲解雅思考点、分析答案或准备练习。 / I can help with IELTS questions, feedback and practice."}
}

func publicReply(reply TutorReply, err error) (TutorReply, error) {
	if err != nil {
		return TutorReply{}, err
	}
	text := strings.ToLower(reply.Answer)
	// Batch routing keys are internal. Each preview passed this filter
	// separately before assembly.
	if reply.Operation != "batch" || len(reply.Related) == 0 {
		text += "\n" + strings.ToLower(reply.Text)
	}
	for _, marker := range internalMarkers {
		if strings.Contains(text, marker) {
			return restrictedReply(), nil
		}
	}
	return reply, nil
}

type tutorOutput struct {
	emit    func(string) error
	pending string
	blocked bool
}

func (g *tutorOutput) write(text string) error {
	if g.blocked {
		return nil
	}
	joined := g.pending + text
	lower := strings.ToLower(joined)
	hold := 0
	for _, marker := range internalMarkers {
		if strings.Contains(lower, marker) {
			g.blocked = true
			g.pending = ""
			return nil
		}
		for n := min(len(lower), len(marker)-1); n > hold; n-- {
			if strings.HasSuffix(lower, marker[:n]) {
				hold = n
				break
			}
		}
	}
	// Lowercasing Unicode can change its encoded size. Keep the original bytes
	// when an unusual case mapping reaches the output boundary.
	if hold > len(joined) || !strings.EqualFold(joined[len(joined)-hold:], lower[len(lower)-hold:]) {
		g.blocked = true
		g.pending = ""
		return nil
	}
	g.pending = joined[len(joined)-hold:]
	visible := joined[:len(joined)-hold]
	if visible == "" {
		return nil
	}
	return g.emit(visible)
}

func (g *tutorOutput) flush() error {
	if g.pending == "" || g.blocked {
		return nil
	}
	return g.emit(g.pending)
}
