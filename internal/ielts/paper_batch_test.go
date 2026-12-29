package ielts

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
)

func TestPaperBatchParallelOrderedRetry(t *testing.T) {
	config := map[string]any{"mode": "full", "fullScope": "all"}
	in := WorkflowInput{Mode: "paper", Skill: "papers", Config: map[string]any{"reading": config, "listening": config}}
	batch, err := NewPaperBatch(in)
	if err != nil || batch.Len() != 7 {
		t.Fatal("bad plan", err)
	}
	var started atomic.Int32
	release := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req struct{ Messages []Message }
		var input WorkflowInput
		if json.NewDecoder(r.Body).Decode(&req) != nil || len(req.Messages) != 2 || json.Unmarshal([]byte(req.Messages[1].Content), &input) != nil {
			t.Error("invalid request")
			w.WriteHeader(400)
			return
		}
		call := started.Add(1)
		if call == 7 {
			close(release)
		}
		select {
		case <-release:
		case <-time.After(4 * time.Second):
			t.Error("requests are not concurrent")
			w.WriteHeader(408)
			return
		}
		if input.Config["fullScope"] != "single" {
			t.Error("full paper leaked into unit")
		}
		position := number(input, "sectionNum", 0, 4)
		size := 10
		if input.Skill == "reading" {
			position = number(input, "passageNum", 1, 3)
			size = []int{13, 13, 14}[position-1]
			if position == 2 && call <= 7 {
				size--
			}
		}
		time.Sleep(time.Duration(5-position) * time.Millisecond)
		var questions []any
		for range size {
			questions = append(questions, map[string]string{"type": "short_answer", "prompt": "Why?", "answer": "Test", "explanation": "Proof."})
		}
		part := map[string]any{"number": position, "title": fmt.Sprint(input.Skill, position), "questions": questions, "transcript": "Audio", "paragraphs": []any{map[string]string{"key": "A", "text": "Paragraph"}}}
		raw, _ := json.Marshal(map[string]any{"parts": []any{part}})
		fmt.Fprintf(w, `{"choices":[{"message":{"content":%q}}],"usage":{"total_tokens":38}}`, raw)
	}))
	defer srv.Close()
	model := Model{Endpoint: srv.URL, Name: "fixture"}
	results := batch.Generate(t.Context(), model, nil)
	if _, err := batch.Assemble(results); err != ErrPaperFormat || results[5].Err == nil {
		t.Fatal("accepted invalid passage", err)
	}
	var saved []PaperPart
	for _, result := range results {
		saved = append(saved, result.Part)
	}
	results = batch.Generate(t.Context(), model, saved)
	out, err := batch.Assemble(results)
	if err != nil || started.Load() != 8 || len(out.Parts) != 7 {
		t.Fatalf("retry count=%d err=%v", started.Load(), err)
	}
	for i, name := range []string{"listening1", "listening2", "listening3", "listening4", "reading1", "reading2", "reading3"} {
		if out.Parts[i].Title != name {
			t.Fatalf("out of order at %d", i)
		}
	}
	if config["fullScope"] != "all" || len(config) != 2 {
		t.Fatal("shared config mutated")
	}
	for skill, n := range map[string]int{"listening": 4, "reading": 3} {
		for _, scope := range []string{"all", "single"} {
			b, e := NewPaperBatch(WorkflowInput{Mode: "paper", Skill: skill, Config: map[string]any{"mode": "full", "fullScope": scope}})
			if e != nil || scope == "all" && b.Len() != n || scope == "single" && b.Len() != 1 {
				t.Fatal(skill, scope, e)
			}
		}
	}
}

func TestPaperThinkingOptionScope(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var request struct{ Thinking *struct{ Type string } }
		if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
			t.Error(err)
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		mode := "default"
		if request.Thinking != nil {
			mode = request.Thinking.Type
		}
		fmt.Fprintf(w, `{"choices":[{"finish_reason":"stop","message":{"content":%q}}]}`, mode)
	}))
	defer server.Close()
	const pro = "deepseek-v4-pro"
	for _, tc := range []struct {
		name, model, endpoint, want string
		paper                       bool
	}{
		{"official paper", pro, server.URL, "disabled", true},
		{"other model", "fixture", server.URL, "default", true},
		{"custom endpoint", pro, server.URL + "/custom", "default", true},
		{"other workflows", pro, server.URL, "default", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Setenv("AIELTS_MODEL_URL", server.URL)
			model := Model{Endpoint: tc.endpoint, Name: tc.model}
			got, err := model.completion(t.Context(), []Message{}, true, true, tc.paper)
			if err != nil || got != tc.want {
				t.Fatalf("thinking option = %q, want %q, err=%v", got, tc.want, err)
			}
		})
	}
}
