package ielts

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"testing"
)

func TestSkillTemplates(t *testing.T) {
	unresolved := regexp.MustCompile("\\{[a-z]+_[a-z_]+\\}|%!|\\{difficulty\\}")
	check := func(in WorkflowInput, op string, want ...string) {
		t.Helper()
		text, err := instruction(op, in)
		if err != nil || strings.Contains(text, "injected") || unresolved.MatchString(text) || strings.Contains(text, "frontend will shuffle") {
			t.Fatalf("%s %v: unexpected prompt error %v or unresolved token %q", in.Skill, in.Config, err, unresolved.FindString(text))
		}
		for _, marker := range want {
			if !strings.Contains(text, marker) {
				t.Errorf("%s %v missing %q", in.Skill, in.Config, marker)
			}
		}
	}
	for _, skill := range []string{"reading", "listening"} {
		_, types, _ := paperSettings(WorkflowInput{Skill: skill})
		for _, kind := range types {
			in := WorkflowInput{Skill: skill, Mode: "paper", Config: map[string]any{"mode": "single", "questionType": kind, "practiceType": kind, "difficulty": "8.0", "topic": "injected", "customVocab": "injected", "customPrompt": "injected", "absurdMode": true}}
			check(in, "generate", "8.0", "absurd, playful", "WORKFLOW OUTPUT CONTRACT")
		}
	}
	check(WorkflowInput{Skill: "reading", Mode: "paper", Config: map[string]any{"mode": "single", "questionType": "true_false", "judgementMode": "easy", "topic": "archaeology"}}, "generate", "Allowed answers: True / False\n", "ancient civilisations")
	check(WorkflowInput{Skill: "reading", Mode: "paper", Config: map[string]any{"mode": "full", "fullScope": "single", "passageNum": float64(3), "questionTypes": []any{"matching_info", "yes_no", "short_answer"}}}, "generate", "5 matching_info, 5 yes_no, 4 short_answer", "TOTAL QUESTIONS: 14", "EXACTLY 6 paragraphs")
	check(WorkflowInput{Skill: "listening", Mode: "paper", Config: map[string]any{"mode": "full", "scenarioS1": "job_enquiry", "scenarioS4": "history_lecture"}}, "generate", "Job enquiry", "History lecture", "550-750", "700-900", "600-800")
	for _, kind := range []string{"task1", "task2"} {
		for _, layout := range []string{"outline", "legacy"} {
			check(WorkflowInput{Skill: "writing", Config: map[string]any{"kind": kind, "layout": layout, "mode": "lesson"}}, "generate", "IELTS writing teacher", "keyVocabulary")
		}
	}
	check(WorkflowInput{Skill: "writing", Mode: "essay", Prompt: "Question", Answer: "injected answer!", Config: map[string]any{"wordCount": 500, "kind": "task1"}}, "assess", "Essay_Word_Count: 2", "Minimum_Required_Words: 150", "Meets_Minimum_Words: NO", "Topic_Vocabulary")
	check(WorkflowInput{Skill: "writing", Config: map[string]any{"mode": "exercise", "kind": "task2", "topicCategory": "government", "subType": "report"}}, "generate", "government and politics", "Cause & Solution")
	check(WorkflowInput{Skill: "writing", Config: map[string]any{"mode": "opinion_drill", "categories": []any{"education", "injected"}, "questionCount": float64(2)}}, "generate", "education and learning", "Generation plan")
	check(WorkflowInput{Skill: "speaking", Config: map[string]any{"mode": "scenario_check", "scenario": "injected", "modifiers": map[string]any{"accent": []any{"eastmidlands", "injected"}}}}, "generate", "East Midlands", "BLOCK")
	check(WorkflowInput{Skill: "speaking", Mode: "oral", Prompt: "Question", Answer: "injected", Config: map[string]any{"part": "part1"}}, "assess", "are_a", "corrected_text")
}

func TestWorkflowOralSets(t *testing.T) {
	var out []OralQuestion
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := json.Marshal(Output{Questions: out})
		_ = json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"message": Message{Content: string(body)}}}})
	}))
	defer server.Close()
	model := Model{Name: "test", Endpoint: server.URL}
	for part, n := range map[string]int{"part1": 10, "part2": 1, "part3": 6} {
		in := WorkflowInput{Skill: "speaking", Config: map[string]any{"mode": part, "questionCount": float64(n)}}
		out = make([]OralQuestion, n)
		for i := range out {
			out[i] = OralQuestion{Topic: "Food", Question: "What do you cook?"}
		}
		got, err := model.Run(t.Context(), "generate", in)
		if err != nil || len(got.Questions) != n {
			t.Fatalf("%s: %v", part, err)
		}
		out = out[:n-1]
		if _, err := model.Run(t.Context(), "generate", in); err == nil {
			t.Fatal("accepted incomplete set")
		}
	}
}

func TestWritingSkillResults(t *testing.T) {
	once := wrapTask2("Do you agree?")
	if once != wrapTask2(once) || strings.Count(once, "250 words") != 1 {
		t.Fatal("duplicate scaffold")
	}
	data := `{"scores":{"grammar":7,"relevance":6,"vocabulary":8},"overall":7,"feedback":"Example.","referenceAnswer":"I agree."}`
	text, ok := opinionFeedback(WorkflowInput{}, data)
	if !ok || !strings.Contains(text, "I agree.") || !strings.Contains(text, "7") {
		t.Fatal(text)
	}
	if _, ok := opinionFeedback(WorkflowInput{}, strings.ReplaceAll(data, "8", "11")); ok {
		t.Fatal("invalid band")
	}
}
