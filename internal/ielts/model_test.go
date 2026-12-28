package ielts

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/jpeg"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestIELTSWorkflowContracts(t *testing.T) {
	var photo bytes.Buffer
	if err := jpeg.Encode(&photo, image.NewRGBA(image.Rect(0, 0, 1, 1)), nil); err != nil {
		t.Fatal(err)
	}
	imageURL := "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(photo.Bytes())
	for _, tc := range []struct {
		name     string
		op       string
		in       WorkflowInput
		response string
		ok       bool
	}{
		{"reading", "generate", WorkflowInput{Skill: "reading", Mode: "paper", Config: map[string]any{"mode": "single", "questionType": "short_answer"}}, `{"parts":[{"title":"Task","paragraphs":[{"key":"A","text":"Evidence."}],"questions":[{"type":"short_answer","prompt":"What?","answer":"Evidence","explanation":"See A."}]}]}`, true},
		{"missing section", "generate", WorkflowInput{Skill: "listening", Mode: "paper", Config: map[string]any{"mode": "full"}}, `{"parts":[]}`, false},
		{"chart", "generate", WorkflowInput{Skill: "writing", Config: map[string]any{"mode": "exercise", "kind": "task1", "subType": "pie"}}, `{"prompt":"Compare","chartLabels":["2015"],"chartSeries":[{"label":"Travel","values":[10]}]}`, false},
		{"photo", "generate", WorkflowInput{Skill: "writing", Config: map[string]any{"mode": "lesson", "imageBase64": imageURL}}, `{"prompt":"Plan","outline":["Intro"],"passage":"Example","keyVocabulary":["trend"]}`, true},
		{"speech", "assess", WorkflowInput{Skill: "speaking", Mode: "oral", Prompt: "Describe a trip", Answer: "I flew."}, `{"grammar":7,"vocab":5,"relevance":8,"coherence":7,"depth":5,"advice":"Expand."}`, true},
		{"invalid band", "assess", WorkflowInput{Skill: "speaking", Mode: "oral", Prompt: "Describe a trip", Answer: "I flew."}, `{"grammar":12,"vocab":5,"relevance":8,"coherence":7,"depth":5,"advice":"Expand."}`, false},
		{"drill", "generate", WorkflowInput{Skill: "writing", Config: map[string]any{"mode": "opinion_drill", "questionCount": float64(2)}}, `{"prompt":"Discuss","passage":"[\"One?\",\"Two?\"]"}`, true},
		{"invalid essay", "assess", WorkflowInput{Skill: "writing", Mode: "essay", Prompt: "Discuss", Answer: "I agree."}, `{"feedback":"ok"}`, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				b, _ := io.ReadAll(r.Body)
				if strings.Contains(string(b), "imageBase64") || tc.name == "photo" && strings.Count(string(b), imageURL) != 1 {
					t.Error("image was not sent exclusively as attachment")
				}
				if err := json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"message": Message{Role: "assistant", Content: tc.response}}}}); err != nil {
					t.Error(err)
				}
			}))
			defer srv.Close()
			model := Model{Endpoint: srv.URL, Name: "synthetic"}
			if _, err := model.Run(t.Context(), tc.op, tc.in); (err == nil) != tc.ok {
				t.Fatalf("unexpected outcome %v", err)
			}
		})
	}
}
