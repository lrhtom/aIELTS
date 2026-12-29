package ielts

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestIELTSReActSDK(t *testing.T) {
	for _, stream := range []bool{true, false} {
		t.Run(fmt.Sprint(stream), func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				var body struct {
					Messages []struct {
						Role      string
						Content   string
						Reasoning string                `json:"reasoning_content"`
						Calls     []struct{ ID string } `json:"tool_calls"`
						CallID    string                `json:"tool_call_id"`
					}
				}
				if json.NewDecoder(r.Body).Decode(&body) != nil {
					t.Error("invalid body")
					return
				}
				msg := map[string]any{"content": "Practice reading."}
				finish := "stop"
				switch len(body.Messages) {
				case 2:
					msg = map[string]any{"reasoning_content": "hidden", "tool_calls": []any{map[string]any{"index": 0, "id": "call_42", "type": "function", "function": map[string]string{"name": "study_read", "arguments": `{"operation":"get_todos"}`}}}}
					finish = "tool_calls"
				case 4:
					assistant, tool := body.Messages[2], body.Messages[3]
					if assistant.Role != "assistant" || assistant.Reasoning != "hidden" || len(assistant.Calls) != 1 || assistant.Calls[0].ID != "call_42" || tool.Role != "tool" || tool.CallID != "call_42" || !strings.Contains(tool.Content, "evidence") {
						t.Error("unpaired observation")
					}
				default:
					t.Error("unexpected history")
				}
				field := "message"
				if stream {
					field = "delta"
				}
				data, _ := json.Marshal(map[string]any{"choices": []any{map[string]any{field: msg, "finish_reason": finish}}})
				if stream {
					w.Header().Set("Content-Type", "text/event-stream")
					fmt.Fprintf(w, "data: %s\n\ndata: [DONE]\n\n", data)
				} else {
					w.Header().Set("Content-Type", "application/json")
					w.Write(data)
				}
			}))
			defer srv.Close()
			var visible strings.Builder
			var delta func(string) error
			if stream {
				delta = func(s string) error { visible.WriteString(s); return nil }
			}
			var trace TutorTrace
			var window TutorWindow
			prompt, _ := window.Prepare("test", "How should I study?")
			model := Model{Name: "test", Endpoint: srv.URL}
			reply, err := model.TutorStep(t.Context(), window.Messages, trace, delta)
			if err != nil || !reply.LocalRead() || visible.Len() != 0 {
				t.Fatalf("expected lookup: %v", err)
			}
			if _, err = trace.Observe(reply, []string{"evidence"}); err != nil {
				t.Fatal(err)
			}
			reply, err = model.TutorStep(t.Context(), window.Messages, trace, delta)
			if err != nil || reply.Answer != "Practice reading." || (stream && visible.String() != reply.Answer) {
				t.Fatal("missing final answer")
			}
			window.Finish(reply.Answer, prompt, 0)
			saved, _ := json.Marshal(window)
			if strings.Contains(string(saved), "hidden") || strings.Contains(string(saved), "evidence") {
				t.Fatal("intermediate data in history")
			}
		})
	}
}

func TestIELTSReActParallelReads(t *testing.T) {
	calls := []tutorCall{
		{id: "x", name: "study_read", args: `{"operation":"get_study_plan"}`},
		{id: "y", name: "study_read", args: `{"operation":"get_score_history"}`},
	}
	reply, err := parseTutorCalls(calls, "", "")
	if err != nil || len(reply.Related) != 1 || reply.Related[0].Operation != "get_score_history" {
		t.Fatalf("read batch: %v", err)
	}
	var trace TutorTrace
	if _, err := trace.ObserveBatch(reply, []any{"word list", "scores"}); err != nil {
		t.Fatal(err)
	}
	data, _ := json.Marshal(trace.messages)
	var messages []struct {
		Role  string
		ID    string                `json:"tool_call_id"`
		Calls []struct{ ID string } `json:"tool_calls"`
	}
	if json.Unmarshal(data, &messages) != nil || len(messages) != 3 || len(messages[0].Calls) != 2 || messages[1].ID != "x" || messages[2].ID != "y" {
		t.Fatal("tool result pairing")
	}
	for _, other := range []tutorCall{
		calls[0],
		{id: "y", name: "study_edit", args: `{"operation":"save_note","text":"write"}`},
		{id: "y", name: "study_read", args: `{"operation":"get_study_plan","owner":"other"}`},
		{id: "y", name: "practice", args: `{"operation":"generate_practice","text":"reading\nanimals"}`},
	} {
		if _, err := parseTutorCalls([]tutorCall{calls[0], other}, "", ""); err == nil {
			t.Fatal("unsafe batch")
		}
	}
}

func TestIELTSStudyEditBatch(t *testing.T) {
	edit := func(id, op, text string) tutorCall {
		args, _ := json.Marshal(map[string]string{"operation": op, "text": text})
		return tutorCall{id: id, name: "study_edit", args: string(args)}
	}
	plan := "Basic"
	for n := range 20 {
		plan += fmt.Sprintf("\nword%d | meaning", n)
	}
	calls := []tutorCall{
		edit("a", "save_note", "Daily plan"),
		edit("b", "create_study_plan", plan),
		edit("c", "update_study_plan", "plan for presentation | 25"),
	}
	reply, err := publicReply(parseTutorCalls(calls, "", ""))
	var items []tutorEdit
	if err != nil || reply.Action != TutorApproval || reply.Operation != "batch" || json.Unmarshal([]byte(reply.Text), &items) != nil || len(items) != 3 || items[0].Action != TutorSaveNote || items[1].Action != TutorPlan || items[1].Text != plan || items[2].Action != "study.update_study_plan" {
		t.Fatalf("invalid preview: %v %v", reply, err)
	}
	for _, bad := range []tutorCall{
		edit("d", "save_note", "Daily plan"),
		edit("d", "save_note", "get_at_balance"),
		edit("d", "create_study_plan", plan+"\nextra|meaning"),
		{id: "d", name: "study_read", args: `{"operation":"get_todos"}`},
		{id: "d", name: "practice", args: `{"operation":"assess_writing","text":"prompt\nessay"}`},
	} {
		if _, err := parseTutorCalls(append(calls, bad), "", ""); err == nil {
			t.Fatal("unsafe batch accepted")
		}
	}
}
