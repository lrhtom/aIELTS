package ielts

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestIELTSTutorStream(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Stream    bool
			Tools     []any
			MaxTokens int `json:"max_tokens"`
		}
		if json.NewDecoder(r.Body).Decode(&req) != nil || !req.Stream || len(req.Tools) != 6 || req.MaxTokens != 100_000 {
			t.Error("missing tool definitions or streaming")
		}
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprintln(w, `data: {"choices":[{"delta":{"content":"First "}}]}`)
		w.(http.Flusher).Flush()
		fmt.Fprintln(w, `data: {"choices":[{"delta":{"content":"step"}}]}`)
		fmt.Fprintln(w, `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"create_todo","arguments":"{\"text\":"}}]}}]}`)
		fmt.Fprintln(w, `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\"Review\"}"}}]},"finish_reason":"tool_calls"}]}`)
		fmt.Fprintln(w, `data: {"usage":{"total_tokens":23},"choices":[]}`)
		fmt.Fprintln(w, "data: [DONE]")
	}))
	defer srv.Close()
	var tokens int64
	m := Model{Endpoint: srv.URL, Name: "test", Tokens: &tokens}
	var parts []string
	reply, err := m.Tutor(t.Context(), []Message{{Role: "user", Content: "Practice"}}, func(part string) error {
		parts = append(parts, part)
		return nil
	})
	if err != nil || len(parts) != 2 || reply.Answer != "First step" || reply.Action != "study.create_todo" || reply.Text != "Review" || tokens != 23 {
		t.Fatalf("unexpected tutor stream: %+v %v", reply, err)
	}
}

func TestIELTSTutorRejectsIncompleteOrUnsafeStream(t *testing.T) {
	m := Model{}
	for _, data := range []string{
		`data: {"choices":[{"delta":{"content":"partial"}}]}`,
		`data: {"choices":[{"delta":{"tool_calls":[{"function":{"name":"run_command","arguments":"{\"text\":\"no\"}"}}]},"finish_reason":"tool_calls"}]}
data: [DONE]`,
		`data: {"choices":[{"delta":{"content":"partial"},"finish_reason":"length"}]}`,
		`data: {"choices":[{"delta":{"content":"partial","tool_calls":[{"function":{"name":"save_note"}}]},"finish_reason":"length"}]}
data: [DONE]`,
	} {
		if _, err := m.readTutor(strings.NewReader(data), func(string) error { return nil }); err == nil {
			t.Fatal("unexpected stream accepted")
		}
	}
	if _, err := m.readTutor(strings.NewReader(`data: {"choices":[{"delta":{"content":"test"}}]}`), func(string) error { return context.Canceled }); !errors.Is(err, context.Canceled) {
		t.Fatal("stream did not propagate cancellation")
	}
}
