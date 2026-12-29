package ielts

import (
	"encoding/json"
	"testing"
)

func TestListeningMaterialBindings(t *testing.T) {
	var part PaperPart
	raw := `{"formRows":[{"label":"Booking","value":"[Q11] and [Q12]"}],"mapLabels":[{"key":"A","label":"A","x":10,"y":20},{"key":"B","label":"B","x":90,"y":80}],"questions":[{"type":"form"},{"type":"form"},{"type":"map","answer":"B","options":["A","B"]}]}`
	for _, tc := range []struct {
		name   string
		valid  bool
		change func()
	}{
		{"paper numbering", true, func() {}},
		{"local numbering", true, func() { part.FormRows[0].Value = "[q1], [Q2]" }},
		{"mixed numbering", false, func() { part.FormRows[0].Value = "[Q11], [Q2]" }},
		{"missing slot", false, func() { part.FormRows[0].Value = "[Q11]" }},
		{"duplicate slot", false, func() { part.FormRows[0].Value = "[Q11] [Q11]" }},
		{"wrong question", false, func() { part.FormRows[0].Value = "[Q11] [Q13]" }},
		{"answer outside map", false, func() { part.Questions[2].Answer = "Z" }},
		{"answer outside options", false, func() { part.Questions[2].Options = []string{"A", "C"} }},
		{"overlapping points", false, func() { part.MapLabels[1].X = 10; part.MapLabels[1].Y = 20 }},
		{"duplicate keys", false, func() { part.MapLabels[1].Key = " a " }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			part = PaperPart{}
			if err := json.Unmarshal([]byte(raw), &part); err != nil {
				t.Fatal(err)
			}
			tc.change()
			if got := validListeningBindings(part, 10); got != tc.valid {
				t.Fatalf("got %v, want %v", got, tc.valid)
			}
		})
	}
}
