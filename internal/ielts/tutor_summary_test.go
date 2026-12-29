package ielts

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

func TestTutorRollingSummary(t *testing.T) {
	w := TutorWindow{Model: "old", Reported: 255900}
	for i := range 44 {
		w.Messages = append(w.Messages, Message{"user", fmt.Sprintf("目标 %d %s", i, strings.Repeat("abc ", 120))}, Message{"assistant", fmt.Sprintf("Decision %d", i)})
	}
	n, e := w.Prepare("old", "new question")
	if e != nil || n > tutorPromptLimit || w.Compacted == 0 || len(w.Summary) == 0 {
		t.Fatal("no summary", n, e)
	}
	prompt := w.PromptMessages()
	if prompt[0].Role != "user" || !strings.Contains(prompt[0].Content, "目标 0") || prompt[len(prompt)-1].Content != "new question" {
		t.Fatal("wrong summary framing")
	}
	if w.summaryCost() > summaryBudget {
		t.Fatal("summary exceeds budget")
	}
	w.Finish("answer", n, 0)
	data, _ := json.Marshal(w)
	var restored TutorWindow
	if restored.Load(data) != nil || restored.Compacted != w.Compacted {
		t.Fatal("lost summary")
	}
	_, err := restored.Prepare("new", "continue")
	if err != nil || !strings.Contains(restored.PromptMessages()[0].Content, "目标 0") {
		t.Fatal("lost historical goal")
	}
	if n, err := restored.FitTrace(149000); err != nil || n > tutorPromptLimit || restored.Compacted <= w.Compacted {
		t.Fatal("tool trace did not trigger compression", err, n)
	}
	if _, err := restored.FitTrace(tutorPromptLimit); err != ErrInput {
		t.Fatal("oversized tool results")
	}
	if restored.Load([]byte("[]")) != nil || restored.Compacted != 0 || len(restored.Summary) != 0 {
		t.Fatal("summary crossed conversations")
	}
}

func TestTutorMixedCallPairing(t *testing.T) {
	calls := []tutorCall{
		{id: "a", name: "study_read", args: `{"operation":"get_todos"}`},
		{id: "b", name: "study_edit", args: `{"operation":"create_todo","text":"practice"}`},
		{id: "c", name: "practice", args: `{"operation":"generate_paper","text":"listening:1"}`},
		{id: "d", name: "practice", args: `{"operation":"assess_writing","text":"question\nessay"}`},
	}
	r, err := publicReply(parseTutorCalls(calls, "", ""))
	if err != nil || len(r.Related) != 3 || r.Related[1].Action != TutorWorkflow {
		t.Fatal(r, err)
	}
	var trace TutorTrace
	if _, err := trace.ObserveBatch(r, []any{"read", "saved", "approved", "declined"}); err != nil {
		t.Fatal(err)
	}
	data, _ := json.Marshal(trace.messages)
	var messages []struct {
		ID string `json:"tool_call_id"`
	}
	if json.Unmarshal(data, &messages) != nil || len(messages) != 5 {
		t.Fatal("missing observations")
	}
	for i, call := range calls {
		if messages[i+1].ID != call.id {
			t.Fatal("wrong result association")
		}
	}
	for _, scope := range []string{"reading:4", "listening:0", "sql", "both:10", "mock\nother"} {
		if _, err := validateTutorTool("practice", map[string]string{"operation": "generate_paper", "text": scope}, ""); err == nil {
			t.Fatal("invalid scope", scope)
		}
	}
}
