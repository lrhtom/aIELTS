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
	TutorDue          = "get_due_summary"
	TutorEvidence     = "get_attempt_evidence"
	TutorCard         = "study.draft_card"
	TutorPlan         = "study.draft_plan"
	TutorSaveWord     = "study.save_word"
	TutorDiagram      = "render_mermaid"
	TutorDemo         = "render_html"
	TutorBalance      = "get_at_balance"
	TutorTransactions = "get_at_transactions"
	TutorSaveNote     = "study.save_note"
	TutorCreateTodo   = "study.create_todo"
)

// Decode flat string objects exactly. Standard struct unmarshalling accepts
// duplicate keys, case variants and null values, all invalid tool inputs.
func tutorFields(raw string) (map[string]string, error) {
	if !utf8.ValidString(raw) {
		return nil, ErrTutorResponse
	}
	dec := json.NewDecoder(strings.NewReader(raw))
	if start, err := dec.Token(); err != nil || start != json.Delim('{') {
		return nil, ErrTutorResponse
	}
	fields := map[string]string{}
	for dec.More() {
		k, err := dec.Token()
		key, valid := k.(string)
		if err != nil || !valid || len(fields) >= 4 {
			return nil, ErrTutorResponse
		}
		if _, duplicate := fields[key]; duplicate {
			return nil, ErrTutorResponse
		}
		v, err := dec.Token()
		value, valid := v.(string)
		if err != nil || !valid {
			return nil, ErrTutorResponse
		}
		fields[key] = value
	}
	if end, err := dec.Token(); err != nil || end != json.Delim('}') {
		return nil, ErrTutorResponse
	}
	if _, err := dec.Token(); err != io.EOF {
		return nil, ErrTutorResponse
	}
	return fields, nil
}

func validateTutorTool(name string, fields map[string]string, answer string) (TutorReply, error) {
	for _, group := range catalog {
		if group.name == name {
			return groupedTool(group, fields, answer)
		}
	}
	switch name {
	case TutorBalance, TutorTransactions, TutorDue, TutorEvidence:
		if len(fields) != 0 {
			return TutorReply{}, ErrTutorResponse
		}
		return TutorReply{Action: name}, nil
	case TutorDiagram, TutorDemo:
		source := strings.TrimSpace(fields["source"])
		if len(fields) != 1 || len(source) == 0 || len(source) > 12000 || strings.Contains(source, "~~~") || strings.Contains(source, "```") || strings.IndexByte(source, 0) >= 0 {
			return TutorReply{}, ErrTutorResponse
		}
		lang := "mermaid"
		if name == TutorDemo {
			lang = "html"
		}
		return TutorReply{Operation: name, Answer: strings.TrimSpace(strings.TrimSpace(answer) + "\n\n~~~" + lang + "\n" + source + "\n~~~")}, nil
	case "save_word", "draft_card":
		term, meaning := strings.TrimSpace(fields["term"]), strings.TrimSpace(fields["meaning"])
		if len(fields) != 2 || term == "" || meaning == "" || len(term) > 200 || len(meaning) > 800 {
			return TutorReply{}, ErrTutorResponse
		}
		for _, r := range term + meaning {
			if unicode.IsControl(r) || unicode.Is(unicode.Cf, r) {
				return TutorReply{}, ErrTutorResponse
			}
		}
		if strings.TrimSpace(answer) == "" {
			answer = term + " — " + meaning
		}
		return TutorReply{Action: "study." + name, Text: term + "\t" + meaning, Answer: answer}, nil
	case "save_note", "create_todo", "draft_plan":
		text := fields["text"]
		limit := 2048
		if name == "draft_plan" {
			limit = 12000
		}
		if len(fields) != 1 || len(text) > limit || strings.TrimSpace(text) == "" {
			return TutorReply{}, ErrTutorResponse
		}
		if name == "draft_plan" {
			lines := strings.Split(strings.TrimSpace(text), "\n")
			if len(lines) < 2 || len(lines) > 21 || strings.TrimSpace(lines[0]) == "" || len(lines[0]) > 128 {
				return TutorReply{}, ErrTutorResponse
			}
			seen := map[string]bool{}
			for _, line := range lines[1:] {
				word, meaning, found := strings.Cut(line, "|")
				word = strings.ToLower(strings.TrimSpace(word))
				if !found || word == "" || len(word) > 100 || strings.TrimSpace(meaning) == "" || strings.Contains(meaning, "|") || seen[word] {
					return TutorReply{}, ErrTutorResponse
				}
				seen[word] = true
			}
			text = strings.TrimSpace(text)
		}
		for _, r := range text {
			if (unicode.IsControl(r) && r != '\n' && r != '\t' && r != '\r') || unicode.Is(unicode.Cf, r) {
				return TutorReply{}, ErrTutorResponse
			}
		}
		if strings.TrimSpace(answer) == "" {
			answer = text
		}
		return TutorReply{Action: "study." + name, Text: text, Answer: answer}, nil
	default:
		return TutorReply{}, ErrTutorResponse
	}
}

func decodeTutorJSON(raw string) (TutorReply, error) {
	fields, err := tutorFields(raw)
	if err != nil {
		return TutorReply{}, ErrTutorResponse
	}
	answer := fields["answer"]
	if len(answer) > MaxGenerationBytes {
		return TutorReply{}, ErrTutorResponse
	}
	delete(fields, "answer")
	action := fields["action"]
	delete(fields, "action")
	for _, group := range catalog {
		if group.name == action {
			return groupedTool(group, fields, answer)
		}
	}
	switch action {
	case "":
		if len(fields) != 0 || strings.TrimSpace(answer) == "" {
			return TutorReply{}, ErrTutorResponse
		}
		return TutorReply{Answer: answer}, nil
	case TutorSaveNote, TutorCreateTodo, TutorSaveWord, TutorCard, TutorPlan:
		return validateTutorTool(strings.TrimPrefix(action, "study."), fields, answer)
	case TutorBalance, TutorTransactions, TutorDiagram, TutorDemo, TutorDue, TutorEvidence:
		return validateTutorTool(action, fields, answer)
	default:
		return TutorReply{}, ErrTutorResponse
	}
}
