package web

import (
	"github.com/lrhtom/aIELTS_backend/internal/ielts"
	"testing"
)

func TestIELTSTutorStudyReport(t *testing.T) {
	data := []byte(`{"plans":[{"words":[{"fsrs":{"state":2,"dueAt":10}},{"fsrs":{"state":0,"dueAt":10}}]}],
 "customDecks":[{"cards":[{"fsrs":{"state":1,"dueAt":20}}]}],
 "readingPassages":[{"submitted":true,"createdAt":1,"questions":[{"id":"a","answer":"SECRET"},{"id":"b"}]}],
 "listeningSections":[{"submitted":false,"createdAt":2,"questions":[{"id":"b"}]}],
 "readingAnswers":{"a":"my answer"},"listeningAnswers":{"b":"draft"}}`)
	due, err := projectStudyReport(data, ielts.TutorDue, 15)
	if err != nil || due.Words != 1 || due.Cards != 0 || due.Excerpt != "" {
		t.Fatalf("unexpected due report: %+v", due)
	}
	evidence, err := projectStudyReport(data, ielts.TutorEvidence, 15)
	if err != nil || evidence.Skill != "reading" || evidence.Answered != 1 || evidence.Total != 2 || evidence.Excerpt != "my answer" {
		t.Fatalf("unexpected evidence: %+v", evidence)
	}
}
