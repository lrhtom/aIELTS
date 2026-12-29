package ielts

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/openai/openai-go/v3"
	"github.com/openai/openai-go/v3/packages/ssestream"
)

func (m Model) readTutor(body io.Reader, delta func(string) error) (TutorReply, error) {
	response := &http.Response{Header: http.Header{"Content-Type": []string{"text/event-stream"}}, Body: newTutorEvents(io.NopCloser(body))}
	stream := ssestream.NewStream[openai.ChatCompletionChunk](ssestream.NewDecoder(response), nil)
	defer stream.Close()
	return m.consumeTutor(stream, delta)
}

func TestIELTSTutorSDKProviderIsolation(t *testing.T) {
	t.Setenv("OPENAI_API_KEY", "unrelated")
	t.Setenv("OPENAI_CUSTOM_HEADERS", "X-Other: unrelated")
	t.Setenv("OPENAI_BASE_URL", "http://127.0.0.1:1")
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/custom/v2/chat/completions" || r.Header.Get("Authorization") != "Bearer selected" || r.Header.Get("X-Other") != "" {
			t.Error("unexpected outbound request")
		}
		var body struct {
			Model string
			Tools []any
		}
		if json.NewDecoder(r.Body).Decode(&body) != nil || body.Model != "model-1" || len(body.Tools) != 6 {
			t.Error("unexpected model payload")
		}
		w.Header().Set("Content-Type", "application/json")
		io.WriteString(w, `{"choices":[{"message":{"content":"{\"answer\":\"Hello\"}"}}],"usage":{"total_tokens":55}}`)
	}))
	defer server.Close()
	var tokens int64
	model := Model{Endpoint: server.URL + "/custom/v2/chat/completions", Key: "selected", Name: "model-1", Tokens: &tokens}
	reply, err := model.Tutor(t.Context(), []Message{{Role: "user", Content: "Hi"}}, nil)
	if err != nil || reply.Answer != "Hello" || tokens != 55 {
		t.Fatalf("unexpected SDK response: %v %v", reply, err)
	}
}
