package ielts

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestGenerationLimitAcrossProviders(t *testing.T) {
	if MaxGenerationTokens != 100_000 || TutorContextLimit != 256_000 || tutorPromptLimit != 156_000 {
		t.Fatal("generation or input allocation changed")
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var payload map[string]any
		if json.NewDecoder(r.Body).Decode(&payload) != nil || payload["max_tokens"] != float64(MaxGenerationTokens) {
			t.Error("unexpected request limit")
		}
		fmt.Fprint(w, `{"choices":[{"finish_reason":"stop","message":{"content":"{\"prompt\":\"OK\"}"}}]}`)
	}))
	defer srv.Close()
	m := Model{Name: "fixture", Endpoint: srv.URL}
	msgs := []Message{{Role: "user", Content: "hello"}}
	if _, err := m.Complete(t.Context(), msgs, false); err != nil {
		t.Fatal(err)
	}
	if _, err := m.RunTaskStep(t.Context(), msgs, true); err != nil {
		t.Fatal(err)
	}
	if _, err := m.Run(t.Context(), "generate", WorkflowInput{Skill: "translate", Text: "你好"}); err != nil {
		t.Fatal(err)
	}
}
