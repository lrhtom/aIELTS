package ielts

import (
	"strings"
	"testing"
)

func TestIELTSGroupedCatalog(t *testing.T) {
	seen := map[string]bool{}
	inputs := map[string]string{
		"render_html": "<b>Hello</b>", "render_mermaid": "graph LR;A-->B",
		"save_note": "example", "create_todo": "learn", "update_todo": "learn | done", "create_study_plan": "Food\nApple | fruit", "update_study_plan": "Food | 5",
		"add_vocabulary": "Bird | animal", "add_to_mistakes": "Bird | animal", "schedule_review": "2027-01-01 | study", "create_flashcards": "Bird | animal",
		"generate_paper": "listening:1", "generate_practice": "reading\ncities", "assess_speaking": "Question\nTranscript", "assess_writing": "Question\nEssay",
		"open_practice": "reading", "create_mock_exam": "IELTS", "web_search": "IELTS topics", "ask_user": "Which?\nA\nB", "update_plan": "one\ntwo", "save_memory": "prefer English", "navigate": "home",
	}
	if len(tutorTools()) != 6 {
		t.Fatal("unexpected model surface")
	}
	for _, group := range catalog {
		for _, op := range group.operations {
			if seen[op] {
				t.Fatalf("duplicate %s", op)
			}
			seen[op] = true
			args := map[string]string{"operation": op}
			if text := inputs[op]; text != "" {
				args["text"] = text
			}
			result, err := validateTutorTool(group.name, args, "")
			if err != nil || (result.Answer == "" && result.Action == "") {
				t.Fatalf("missing %s: %v", op, err)
			}
			if (strings.HasPrefix(op, "assess_") || op == "generate_paper" || op == "generate_practice") != (result.Action == TutorWorkflow) {
				t.Fatalf("billing gate: %s", op)
			}
			for _, other := range catalog {
				if other.name != group.name {
					if _, err := validateTutorTool(other.name, args, ""); err == nil {
						t.Fatalf("wrong group accepted %s", op)
					}
				}
			}
			args["user_id"] = "other"
			if _, err := validateTutorTool(group.name, args, ""); err == nil {
				t.Fatalf("owner override: %s", op)
			}
		}
	}
	if len(seen) != 43 {
		t.Fatalf("expected 37 operations plus 6 existing helpers, got %d", len(seen))
	}
}
