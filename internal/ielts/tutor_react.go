package ielts

import (
	"encoding/json"
	"errors"
	"strings"

	"github.com/google/uuid"
	"github.com/openai/openai-go/v3"
)

const MaxTutorCalls = 10

var ErrTutorBatch = errors.New("invalid tutor tool batch")

type tutorEdit struct {
	Action string `json:"action"`
	Text   string `json:"text"`
}

type tutorCall struct {
	id, name, args, reasoning string
}

// Validate the complete list before dispatch. Preserve order and provider IDs.
// Only homogeneous study edits share an atomic preview and approval.
func parseTutorCalls(calls []tutorCall, answer, reasoning string) (TutorReply, error) {
	if len(calls) == 0 || len(calls) > MaxTutorCalls {
		return TutorReply{}, ErrTutorBatch
	}
	var first TutorReply
	var edits []tutorEdit
	editing := len(calls) > 1
	seen := map[tutorEdit]bool{}
	ids := map[string]bool{}
	for index, call := range calls {
		reply, err := parseTutorCall(call.id, call.name, call.args, answer, reasoning)
		if err != nil || ids[reply.call.id] {
			return TutorReply{}, ErrTutorBatch
		}
		editing = editing && call.name == "study_edit"
		if len(calls) > 1 && !reply.ReadOnly() && !reply.NeedsApproval() {
			// UI-only responses and background planning must be terminal.
			return TutorReply{}, ErrTutorBatch
		}
		if !reply.ReadOnly() {
			edit := tutorEdit{Action: reply.ApprovalAction(), Text: reply.Text}
			if seen[edit] {
				return TutorReply{}, ErrTutorBatch
			}
			seen[edit] = true
			edits = append(edits, edit)
		}
		if len(calls) > 1 {
			safe, e := publicReply(reply, nil)
			if e != nil || safe.Action != reply.Action {
				return TutorReply{}, ErrTutorBatch
			}
		}
		ids[reply.call.id] = true
		if index == 0 {
			first = reply
		} else {
			first.Related = append(first.Related, reply)
		}
	}
	if editing {
		// Encode the validated preview once. The approval and the final action
		// carry identical bytes, so the client can reject any substitution.
		data, err := json.Marshal(edits)
		if err != nil || len(data) > 32768 {
			return TutorReply{}, ErrTutorBatch
		}
		return TutorReply{call: first.call, Action: TutorApproval, Operation: "batch", Text: string(data), Answer: "✓", Related: first.Related}, nil
	}
	return first, nil
}

func (r TutorReply) ApprovalAction() string {
	if r.Operation != "" {
		return "study." + r.Operation
	}
	return r.Action
}
func (r TutorReply) NeedsApproval() bool {
	switch r.Action {
	case TutorApproval, TutorWorkflow, TutorSearch, TutorSaveNote, TutorCreateTodo, TutorSaveWord, TutorCard, TutorPlan:
		return true
	}
	return false
}
func (r TutorReply) ReadOnly() bool {
	switch r.Action {
	case TutorBalance, TutorTransactions, TutorDue, TutorEvidence:
		return true
	default:
		return r.LocalRead()
	}
}

func parseTutorCall(id, name, args, answer, reasoningJSON string) (TutorReply, error) {
	if len(id) > 256 || len(name) > 32 || len(args) > 16384 || len(answer) > MaxGenerationBytes || strings.ContainsAny(id, "\r\n\x00") {
		return TutorReply{}, ErrTutorResponse
	}
	fields, err := tutorFields(args)
	if err != nil {
		return TutorReply{}, ErrTutorResponse
	}
	reply, err := validateTutorTool(name, fields, answer)
	if err != nil {
		return TutorReply{}, err
	}
	if id == "" {
		id = "call_" + uuid.NewString()
	}
	call := tutorCall{id: id, name: name, args: args}
	if reasoningJSON != "" && (json.Unmarshal([]byte(reasoningJSON), &call.reasoning) != nil || len(call.reasoning) > MaxGenerationBytes) {
		return TutorReply{}, ErrTutorResponse
	}
	reply.call = call
	return reply, nil
}

// TutorTrace belongs to one in-flight request. It is never persisted in
// TutorWindow or serialized to the browser.
type TutorTrace struct {
	Repair   bool
	messages []openai.ChatCompletionMessageParamUnion
	Final    bool
}

func (r TutorReply) LocalRead() bool {
	if r.Action != TutorPanel {
		return false
	}
	switch r.Operation {
	case "get_user_profile", "get_study_overview", "get_score_history", "get_practice_history", "get_practice_detail", "get_mistakes", "get_study_plan", "get_todos", "get_vocabulary", "get_notes",
		"search_questions", "get_writing_detail", "get_speaking_detail", "search_memory", "search_conversations", "read_attachment":
		return true
	}
	return false
}

// Observe preserves the provider's tool_call_id and only sends the bounded
// projection. Some reasoning models require the previous reasoning field
// on tool continuations within the same turn.
func (t *TutorTrace) Observe(r TutorReply, value any) (int, error) {
	return t.ObserveBatch(r, []any{value})
}

func (t *TutorTrace) ObserveBatch(r TutorReply, values []any) (int, error) {
	if len(values) != 1+len(r.Related) {
		return 0, ErrInput
	}
	call := r.call
	if call.id == "" {
		// Compatibility with older JSON-only endpoints.
		name := r.Operation
		if name == "" {
			name = strings.TrimPrefix(r.Action, "study.")
			if name == "draft_plan" {
				name = "create_study_plan"
			}
		}
		fields := map[string]string{"operation": name}
		if r.Text != "" {
			fields["text"] = r.Text
		}
		for _, group := range catalog {
			for _, op := range group.operations {
				if op == name {
					call.name = group.name
				}
			}
		}
		if call.name == "" {
			return 0, ErrInput
		}
		args, _ := json.Marshal(fields)
		call.id = "call_" + uuid.NewString()
		call.args = string(args)
	}
	assistant := openai.AssistantMessage("")
	if call.reasoning != "" {
		assistant.OfAssistant.SetExtraFields(map[string]any{"reasoning_content": call.reasoning})
	}
	tokens := countTutorText(call.reasoning)
	results := make([]openai.ChatCompletionMessageParamUnion, 0, len(values))
	for index, value := range values {
		if index > 0 {
			call = r.Related[index-1].call
		}
		data, err := json.Marshal(value)
		if err != nil || len(data) > 256<<10 || call.id == "" {
			return 0, ErrInput
		}
		fn := &openai.ChatCompletionMessageFunctionToolCallParam{
			ID:       call.id,
			Function: openai.ChatCompletionMessageFunctionToolCallFunctionParam{Name: call.name, Arguments: call.args},
		}
		assistant.OfAssistant.ToolCalls = append(assistant.OfAssistant.ToolCalls, openai.ChatCompletionMessageToolCallUnionParam{OfFunction: fn})
		results = append(results, openai.ToolMessage(string(data), call.id))
		tokens += 64 + countTutorText(call.name+call.id+call.args+string(data))
	}
	t.messages = append(t.messages, assistant)
	t.messages = append(t.messages, results...)
	return tokens, nil
}
