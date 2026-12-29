package ielts

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestIELTSTutorWindow(t *testing.T) {
	var w TutorWindow
	if err := w.Load([]byte(`[{"role":"user","content":"old"},{"role":"assistant","content":"reply"}]`)); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 14; i++ {
		prompt, err := w.Prepare("one", "short")
		if err != nil {
			t.Fatal(err)
		}
		if w.Finish("response", prompt, 0) <= prompt {
			t.Fatal("missing estimate")
		}
	}
	if len(w.Messages) != 30 {
		t.Fatal("short history still trimmed by message count")
	}
	prompt, err := w.Prepare("one", "next")
	if err != nil {
		t.Fatal(err)
	}
	if w.Finish("more", prompt, 255_900) != 255_900 {
		t.Fatal("lost provider usage")
	}
	data, _ := json.Marshal(w)
	var restored TutorWindow
	if err := restored.Load(data); err != nil {
		t.Fatal(err)
	}
	prompt, err = restored.Prepare("one", "last")
	if err != nil || prompt > 156_000 || len(restored.Messages) >= 33 || restored.Messages[0].Role != "user" || restored.Messages[len(restored.Messages)-1].Content != "last" {
		t.Fatal("restored history did not roll by whole turns")
	}
	if _, err := w.Prepare("other", "new model"); err != nil || len(w.Messages) != 33 {
		t.Fatal("reused previous model usage")
	}
}

func TestIELTSTutorLongInput(t *testing.T) {
	var w TutorWindow
	for i := 0; i < 19; i++ {
		w.Messages = append(w.Messages, Message{"user", strings.Repeat(" hello", 5000)}, Message{"assistant", strings.Repeat(" world", 5000)})
	}
	prompt, err := w.Prepare("test", "newest")
	if err != nil || prompt > 156_000 || prompt < 140_000 || len(w.Messages)%2 != 1 {
		t.Fatalf("prompt=%d messages=%d err=%v", prompt, len(w.Messages), err)
	}
	if _, err := new(TutorWindow).Prepare("test", strings.Repeat(" hello", 157_000)); err != ErrInput {
		t.Fatal("accepted oversized question")
	}
}

func TestIELTSTutorReplyLimit(t *testing.T) {
	text := strings.Repeat("好", 95_000)
	event := fmt.Sprintf("data: {\"choices\":[{\"delta\":{\"content\":%q},\"finish_reason\":\"length\"}]}\n\ndata: [DONE]\n", text)
	reply, err := (Model{}).readTutor(strings.NewReader(event), func(string) error { return nil })
	if err != nil || !reply.Truncated || reply.Answer != text {
		t.Fatal("lost terminated text at provider limit")
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			MaxTokens int `json:"max_tokens"`
		}
		if json.NewDecoder(r.Body).Decode(&req) != nil || req.MaxTokens != 100_000 {
			t.Error("wrong limit")
		}
		raw, _ := json.Marshal(TutorReply{Answer: text})
		fmt.Fprintf(w, `{"choices":[{"message":{"content":%q}}]}`, string(raw))
	}))
	defer srv.Close()
	reply, err = (Model{Endpoint: srv.URL, Name: "test"}).Tutor(t.Context(), []Message{{"user", "example"}}, nil)
	if err != nil || reply.Answer != text {
		t.Fatal("lost non-streaming reply")
	}
}
