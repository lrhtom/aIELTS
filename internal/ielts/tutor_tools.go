package ielts

import (
	"encoding/json"
	"io"
	"strings"
	"unicode"
	"unicode/utf8"
)

// These are the only operations a model can propose. Wallet tools take no
// parameters at all. There is no generic service, URL, account or SQL field.
const (
	TutorBalance      = "get_at_balance"
	TutorTransactions = "get_at_transactions"
	TutorSaveNote     = "study.save_note"
	TutorCreateTodo   = "study.create_todo"
)

func tutorTools() []any {
	var tools []any
	for _, def := range []struct {
		name, description string
		write             bool
	}{
		{"save_note", "Propose a study note for separate confirmation.", true},
		{"create_todo", "Propose a study task for separate confirmation.", true},
		{TutorBalance, "Show the signed-in learner their own AT balance privately. Read only.", false},
		{TutorTransactions, "Show the signed-in learner their recent AT transactions privately. Read only.", false},
	} {
		props := map[string]any{}
		required := []string{}
		if def.write {
			props["text"] = map[string]any{"type": "string", "minLength": 1, "maxLength": 2048}
			required = append(required, "text")
		}
		tools = append(tools, map[string]any{"type": "function", "function": map[string]any{
			"name": def.name, "description": def.description,
			"parameters": map[string]any{"type": "object", "properties": props, "required": required, "additionalProperties": false},
		}})
	}
	return tools
}

// Decode flat string objects exactly. Standard struct unmarshalling accepts
// duplicate keys, case variants and null values, all invalid tool inputs.
func tutorFields(raw string) (map[string]string, error) {
	if !utf8.ValidString(raw) {
		return nil, errTutor
	}
	dec := json.NewDecoder(strings.NewReader(raw))
	if start, err := dec.Token(); err != nil || start != json.Delim('{') {
		return nil, errTutor
	}
	fields := map[string]string{}
	for dec.More() {
		k, err := dec.Token()
		key, valid := k.(string)
		if err != nil || !valid || len(fields) >= 3 {
			return nil, errTutor
		}
		if _, duplicate := fields[key]; duplicate {
			return nil, errTutor
		}
		v, err := dec.Token()
		value, valid := v.(string)
		if err != nil || !valid {
			return nil, errTutor
		}
		fields[key] = value
	}
	if end, err := dec.Token(); err != nil || end != json.Delim('}') {
		return nil, errTutor
	}
	if _, err := dec.Token(); err != io.EOF {
		return nil, errTutor
	}
	return fields, nil
}

func validateTutorTool(name string, fields map[string]string, answer string) (TutorReply, error) {
	switch name {
	case TutorBalance, TutorTransactions:
		if len(fields) != 0 {
			return TutorReply{}, errTutor
		}
		// This marker is the only wallet-related output retained in model history.
		return TutorReply{Action: name, Answer: "[Private AT information displayed separately.]"}, nil
	case "save_note", "create_todo":
		text := fields["text"]
		if len(fields) != 1 || len(text) > 2048 || strings.TrimSpace(text) == "" {
			return TutorReply{}, errTutor
		}
		for _, r := range text {
			if (unicode.IsControl(r) && r != '\n' && r != '\t' && r != '\r') || unicode.Is(unicode.Cf, r) {
				return TutorReply{}, errTutor
			}
		}
		if strings.TrimSpace(answer) == "" {
			answer = text
		}
		return TutorReply{Action: "study." + name, Text: text, Answer: answer}, nil
	default:
		return TutorReply{}, errTutor
	}
}

func decodeTutorJSON(raw string) (TutorReply, error) {
	fields, err := tutorFields(raw)
	if err != nil {
		return TutorReply{}, errTutor
	}
	answer := fields["answer"]
	if len(answer) > tutorReplyBytes {
		return TutorReply{}, errTutor
	}
	delete(fields, "answer")
	action := fields["action"]
	delete(fields, "action")
	switch action {
	case "":
		if len(fields) != 0 || strings.TrimSpace(answer) == "" {
			return TutorReply{}, errTutor
		}
		return TutorReply{Answer: answer}, nil
	case TutorSaveNote, TutorCreateTodo:
		return validateTutorTool(strings.TrimPrefix(action, "study."), fields, answer)
	case TutorBalance, TutorTransactions:
		return validateTutorTool(action, fields, answer)
	default:
		return TutorReply{}, errTutor
	}
}
