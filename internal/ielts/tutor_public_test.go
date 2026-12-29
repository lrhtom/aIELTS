package ielts

import (
	"strings"
	"testing"
)

func TestIELTSTutorPublicText(t *testing.T) {
	for _, marker := range internalMarkers {
		var seen strings.Builder
		g := tutorOutput{emit: func(s string) error { seen.WriteString(s); return nil }}
		for _, r := range "ABC " + marker + " secret" {
			if err := g.write(string(r)); err != nil {
				t.Fatal(err)
			}
		}
		if err := g.flush(); err != nil || !g.blocked || seen.String() != "ABC " {
			t.Fatalf("marker %q leaked %q", marker, seen.String())
		}
	}
	reply, err := publicReply(TutorReply{Action: TutorSaveNote, Text: "get_at_balance"}, nil)
	if err != nil || reply.Action != "" || reply.Text != "" {
		t.Fatal("unsafe write")
	}
}

func TestIELTSTutorDraftTools(t *testing.T) {
	for _, tool := range []string{TutorDue, TutorEvidence} {
		if _, err := validateTutorTool(tool, map[string]string{"id": "1"}, ""); err == nil {
			t.Error("unexpected selector")
		}
	}
	if reply, err := validateTutorTool("draft_card", map[string]string{"term": "home", "meaning": "house"}, ""); err != nil || reply.Action != TutorCard {
		t.Error("invalid card")
	}
	for _, item := range []struct {
		text string
		ok   bool
	}{{"food", false}, {"food\npear | fruit", true}, {"food\npear|", false}, {"food\npear | fruit\nPEAR | green", false}} {
		_, err := validateTutorTool("draft_plan", map[string]string{"text": item.text}, "")
		if (err == nil) != item.ok {
			t.Error(item.text)
		}
	}
}

func TestIELTSTutorStudyTools(t *testing.T) {
	for _, test := range []struct{ input, expected string }{
		{`{"action":"study.save_word","term":"debate","meaning":"discussion"}`, "debate\tdiscussion"},
		{`{"action":"render_mermaid","source":"graph LR;A-->B"}`, "~~~mermaid"},
		{`{"action":"render_html","source":"<details>Try</details>"}`, "~~~html"},
	} {
		reply, err := decodeTutorJSON(test.input)
		if err != nil || !strings.Contains(reply.Answer+reply.Text, test.expected) {
			t.Fatalf("missing content %q %v", test.expected, err)
		}
	}
	for _, input := range []string{`{"action":"render_html","source":"~~~","id":"9"}`, `{"action":"render_mermaid","source":"~~~"}`, `{"action":"study.save_word","term":"a","meaning":"b","owner":"me"}`} {
		if _, err := decodeTutorJSON(input); err == nil {
			t.Error("invalid arguments accepted")
		}
	}
}
