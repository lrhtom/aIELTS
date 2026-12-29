package web

import (
	"github.com/lrhtom/aIELTS_backend/internal/ielts"
	"testing"
)

func TestIELTSTutorWorkflowInputs(t *testing.T) {
	for _, tc := range []struct{ operation, text, op, skill, mode string }{
		{"generate_practice", "reading\nForests", "generate", "reading", ""},
		{"generate_practice", "listening\nTravel", "generate", "listening", ""},
		{"assess_writing", "Why?\nFirst line\nSecond line", "assess", "writing", "essay"},
		{"assess_speaking", "Where?\nHere", "assess", "speaking", "oral"},
		{"generate_practice", "teacher_draft\nPrivate", "", "", ""},
		{"assess_speaking", "Where?\n   ", "", "", ""},
		{"unexpected", "Question\nResponse", "", "", ""},
	} {
		op, in, err := tutorWorkflowInput(ielts.TutorReply{Action: ielts.TutorWorkflow, Operation: tc.operation, Text: tc.text})
		if (err != nil) != (tc.op == "") || tc.op != op || tc.skill != in.Skill || tc.mode != in.Mode {
			t.Fatalf("unexpected workflow for %s: %q %q %q, %v", tc.operation, op, in.Skill, in.Mode, err)
		}
		if in.Mode == "essay" && in.Answer != "First line\nSecond line" {
			t.Fatal("multiline essay truncated")
		}
	}
}

func TestIELTSTutorJoinsWorkflow(t *testing.T) {
	s, _, uid, _, _ := newNotesServer(t)
	s.secrets = mustCodec(t)
	ctx := t.Context()
	in := ielts.WorkflowInput{Skill: "reading", Topic: "Forests"}
	model := ielts.Model{Name: "fixture"}
	first, err := s.claimWorkflow(ctx, uid, "generate", model, in, "", func([]ielts.PaperPart) bool { return true })
	if err != nil || !first.claimed {
		t.Fatal("first claim", err)
	}
	op, request, err := tutorWorkflowInput(ielts.TutorReply{Action: ielts.TutorWorkflow, Operation: "generate_practice", Text: "reading\nForests"})
	if err != nil {
		t.Fatal(err)
	}
	second, err := s.claimWorkflow(ctx, uid, op, model, request, "", func([]ielts.PaperPart) bool { t.Fatal("duplicate authorization"); return false })
	if err != nil || second.claimed || second.key != first.key || second.ticket.State != 202 {
		t.Fatal("did not join current workflow", err)
	}
}
