package ielts

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

func TestIELTSToolPolicy(t *testing.T) {
	for _, args := range []string{`{"user_id":12}`, `{"owner":"x"}`, `{"amount":1}`, `{"id":"row"}`, `{"text":"a","text":"b"}`, `{"text":null}`, `{"text":{"query":"x"}}`, `{"Text":"x"}`, `{}{}`, `null`, `[]`} {
		fields, err := tutorFields(args)
		if err == nil {
			for _, name := range []string{TutorBalance, TutorTransactions, "save_note", "create_todo"} {
				if _, err := validateTutorTool(name, fields, "answer"); err == nil {
					t.Fatalf("accepted %q %s", name, args)
				}
			}
		}
	}
	for _, name := range []string{"wallet.change", "workflow.generate", "pay", "execute", "admin.grant", "other.get_at_balance"} {
		if _, err := validateTutorTool(name, map[string]string{}, ""); err == nil {
			t.Fatal("unknown tool accepted")
		}
	}
	for _, name := range []string{TutorBalance, TutorTransactions} {
		msg := fmt.Sprintf("data: {\"choices\":[{\"delta\":{\"tool_calls\":[{\"index\":0,\"function\":{\"name\":%q,\"arguments\":\"{}\"}}]},\"finish_reason\":\"tool_calls\"}]}\n\ndata: [DONE]\n", name)
		result, err := (Model{}).readTutor(strings.NewReader(msg), func(string) error { return nil })
		if err != nil || result.Action != name || result.Text != "" {
			t.Fatal("read-only tool rejected")
		}
		if _, err := decodeTutorJSON(fmt.Sprintf(`{"action":%q,"user_id":"9"}`, name)); err == nil {
			t.Fatal("JSON identity override")
		}
	}
	definitions, _ := json.Marshal(tutorTools())
	if strings.Contains(string(definitions), "user_id") || len(tutorTools()) != 4 {
		t.Fatal("tool list changed")
	}
}
