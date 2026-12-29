package ielts

import (
	"github.com/openai/openai-go/v3"
	"github.com/openai/openai-go/v3/shared"
	"slices"
	"strings"
	"unicode"
)

// Group names are the only model-visible functions. A selector has meaning
// inside one fixed group. It is never resolved as a URL, SQL field or method.
type toolGroup struct {
	name, help string
	operations []string
}

var catalog = []toolGroup{
	{"study_read", "Read only the current learner’s records. get_user_profile contains exam targets and date only. For saved preferences use coach search_memory. Use get_study_plan for the current study plan (学习计划). Omit text unless the learner explicitly asks for a specific title or keyword. No account identifiers.", []string{
		"get_user_profile", "get_study_overview", "get_score_history", "get_practice_history", "get_practice_detail", "get_mistakes", "get_study_plan", "get_todos", "get_vocabulary", "get_notes", TutorDue, TutorEvidence}},
	{"study_edit", "Request a confirmed edit. text: exact note or task; update_todo: original | replacement (or done); create_study_plan: title on its own line then 1-20 unique word | meaning lines, no numbering; update_study_plan: exact title | daily count; add_vocabulary, create_flashcards, add_to_mistakes: one term | meaning per line. schedule_review: date YYYY-MM-DD | task.", []string{
		"save_note", "create_todo", "update_todo", "create_study_plan", "update_study_plan", "add_vocabulary", "create_flashcards", "add_to_mistakes", "schedule_review"}},
	{"practice", "Search/detail: optional keyword. open_practice: skill in English. create_mock_exam: title. generate_practice: one short standalone exercise, skill then topic on next line. generate_paper: ONE call for an entire requested scope. First line listening:1 through listening:4 or reading:1 through reading:3 for one part, listening or reading for a whole paper, both for listening and reading in parallel, mock for one four-skill exam. Optional second line topic except for mock. Assess only user-provided work: first line original question, remaining lines the essay or spoken transcript. Paid requests require approval.", []string{
		"search_questions", "generate_paper", "generate_practice", "assess_writing", "assess_speaking", "get_writing_detail", "get_speaking_detail", "create_mock_exam", "open_practice"}},
	{"coach", "For long-term study preferences (学习偏好、长期记忆) use search_memory without text, or save_memory with the explicit preference. Choose long_task without text to work on a substantial multi-step IELTS deliverable in the background. For other operations text: lookup keyword, explicit preference to save, public web search (no private content), question then one choice per line, one progress step per line, or navigation destination (home, practice, bank, mock, vocabulary, plans, tasks, notes, profile, speaking, listening, writing, reading).", []string{
		"search_memory", "save_memory", "search_conversations", "read_attachment", "web_search", "ask_user", "update_plan", "long_task", "navigate"}},
	{"account_read", "Read only the authenticated learner's AT balance or recent transactions privately. No arguments beyond operation.", []string{TutorBalance, TutorTransactions}},
	{"visual", "text contains only Mermaid source or a standalone HTML fragment with CSS and details/summary. No scripts, resources, directives or URLs.", []string{TutorDiagram, TutorDemo}},
}

func tutorTools() []openai.ChatCompletionToolUnionParam {
	tools := make([]openai.ChatCompletionToolUnionParam, 0, len(catalog))
	for _, group := range catalog {
		fields := map[string]any{"operation": map[string]any{"type": "string", "enum": group.operations}}
		required := []string{"operation"}
		if group.name != "account_read" {
			fields["text"] = map[string]any{"type": "string", "maxLength": 12000}
			if group.name == "study_edit" || group.name == "visual" {
				required = append(required, "text")
			}
		}
		tools = append(tools, openai.ChatCompletionFunctionTool(shared.FunctionDefinitionParam{
			Name: group.name, Description: openai.String(group.help),
			Parameters: shared.FunctionParameters{"type": "object", "properties": fields, "required": required, "additionalProperties": false},
		}))
	}
	return tools
}

const (
	TutorPanel    = "panel"
	TutorApproval = "approval"
	TutorWorkflow = "workflow"
	TutorSearch   = "search"
)

func groupedTool(group toolGroup, fields map[string]string, answer string) (TutorReply, error) {
	op := fields["operation"]
	if !slices.Contains(group.operations, op) {
		return TutorReply{}, ErrTutorResponse
	}
	for key := range fields {
		if key != "operation" && key != "text" {
			return TutorReply{}, ErrTutorResponse
		}
	}
	if group.name == "account_read" || op == TutorDue || op == TutorEvidence {
		if len(fields) != 1 {
			return TutorReply{}, ErrTutorResponse
		}
		return validateTutorTool(op, nil, answer)
	}
	text := strings.TrimSpace(fields["text"])
	if group.name == "visual" {
		return validateTutorTool(op, map[string]string{"source": text}, answer)
	}
	for _, r := range text {
		if (unicode.IsControl(r) && r != '\n' && r != '\r' && r != '\t') || unicode.Is(unicode.Cf, r) {
			return TutorReply{}, ErrTutorResponse
		}
	}
	if len(text) > 12000 {
		return TutorReply{}, ErrTutorResponse
	}
	kind := TutorPanel
	switch op {
	case "generate_paper":
		scope, topic, _ := strings.Cut(text, "\n")
		if !slices.Contains([]string{"reading", "listening", "both", "mock", "reading:1", "reading:2", "reading:3", "listening:1", "listening:2", "listening:3", "listening:4"}, scope) ||
			len(topic) > 512 || strings.ContainsAny(topic, "\r\n") || scope == "mock" && topic != "" {
			return TutorReply{}, ErrTutorResponse
		}
		kind = TutorWorkflow
	case "generate_practice", "assess_writing", "assess_speaking":
		kind = TutorWorkflow
		first, body, _ := strings.Cut(text, "\n")
		if strings.TrimSpace(first) == "" || strings.TrimSpace(body) == "" {
			return TutorReply{}, ErrTutorResponse
		}
		if op == "generate_practice" && !slices.Contains([]string{"listening", "reading", "writing", "speaking"}, strings.TrimSpace(first)) {
			return TutorReply{}, ErrTutorResponse
		}
	case "web_search":
		kind = TutorSearch
		if len(text) > 240 || strings.ContainsAny(text, "\r\n@") {
			return TutorReply{}, ErrTutorResponse
		}
	case "create_mock_exam", "save_memory":
		kind = TutorApproval
	case "ask_user":
		lines := strings.Split(text, "\n")
		if len(lines) < 3 || len(lines) > 7 {
			return TutorReply{}, ErrTutorResponse
		}
	case "open_practice":
		if !slices.Contains([]string{"reading", "listening", "writing", "speaking"}, text) {
			return TutorReply{}, ErrTutorResponse
		}
	case "navigate":
		if !slices.Contains([]string{"home", "practice", "bank", "mock", "vocabulary", "plans", "tasks", "notes", "profile", "speaking", "listening", "writing", "reading"}, text) {
			return TutorReply{}, ErrTutorResponse
		}
	case "long_task":
		if text != "" {
			return TutorReply{}, ErrTutorResponse
		}
	case "update_plan":
		if text == "" || strings.Count(text, "\n") > 9 {
			return TutorReply{}, ErrTutorResponse
		}
	default:
		if group.name == "study_edit" {
			kind = TutorApproval
		}
	}
	if kind != TutorWorkflow && op != "create_study_plan" && len(text) > 2048 || kind != TutorPanel && text == "" {
		return TutorReply{}, ErrTutorResponse
	}
	if kind == TutorPanel && op != "update_plan" && op != "ask_user" && len(text) > 256 {
		return TutorReply{}, ErrTutorResponse
	}
	if group.name == "study_edit" {
		switch op {
		case "create_study_plan":
			return validateTutorTool("draft_plan", map[string]string{"text": text}, answer)
		case "save_note", "create_todo":
			return validateTutorTool(op, map[string]string{"text": text}, answer)
		default:
			lines := strings.Split(text, "\n")
			if len(lines) > 20 {
				return TutorReply{}, ErrTutorResponse
			}
			if op != "add_vocabulary" && op != "create_flashcards" && op != "add_to_mistakes" && len(lines) != 1 {
				return TutorReply{}, ErrTutorResponse
			}
			for _, line := range lines {
				left, right, ok := strings.Cut(line, "|")
				if !ok || strings.TrimSpace(left) == "" || strings.TrimSpace(right) == "" || strings.Contains(right, "|") {
					return TutorReply{}, ErrTutorResponse
				}
			}
		}
	}
	if strings.TrimSpace(answer) == "" {
		answer = "✓"
	}
	return TutorReply{Action: kind, Operation: op, Text: text, Answer: answer}, nil
}
