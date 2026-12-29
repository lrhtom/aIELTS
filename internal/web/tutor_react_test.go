package web

import (
	"context"
	"fmt"
	"strings"
	"testing"

	"github.com/lrhtom/aIELTS_backend/internal/ielts"
)

func TestIELTSReActLimits(t *testing.T) {
	for _, duplicate := range []bool{false, true} {
		calls, reads := 0, 0
		agent := tutorAgent{attempts: &tutorAttempts{active: func() bool { return true }}}
		agent.lookup = func(reply ielts.TutorReply) (any, error) {
			reads++
			return tutorRows{Rows: []string{"evidence"}}, nil
		}
		agent.decide = func(trace ielts.TutorTrace, prompt int) (ielts.TutorReply, error) {
			calls++
			if trace.Final {
				return ielts.TutorReply{Answer: "final"}, nil
			}
			if calls > 11 {
				t.Fatal("unbounded chain")
			}
			filter := fmt.Sprint(calls)
			if duplicate {
				filter = "same"
			}
			return ielts.TutorReply{Action: ielts.TutorPanel, Operation: "get_notes", Text: filter}, nil
		}
		reply, prompt, err := agent.run(context.Background(), 1000)
		if err != nil || reply.Answer != "final" || prompt <= 1000 || (duplicate && (calls != 3 || reads != 1)) || (!duplicate && (calls != 11 || reads != 10)) {
			t.Fatalf("duplicate=%v calls=%d reads=%d result=%v err=%v", duplicate, calls, reads, reply, err)
		}
	}
}

func TestIELTSReActBoundaries(t *testing.T) {
	for _, rows := range []tutorRows{{}, {Rows: make([]string, 16)}, {Rows: []string{strings.Repeat("题", 8001)}}} {
		if rows.validFor("get_notes") {
			t.Fatal("bad projection accepted")
		}
	}
	if walletRequested("Review my essay", ielts.TutorBalance) || walletRequested("AT balance", ielts.TutorTransactions) || !walletRequested("查一下余额", ielts.TutorBalance) {
		t.Fatal("unexpected wallet access")
	}
	active := true
	a := tutorAgent{attempts: &tutorAttempts{active: func() bool { return active }}}
	a.decide = func(ielts.TutorTrace, int) (ielts.TutorReply, error) {
		if !active {
			t.Fatal("revoked owner sent to model")
		}
		return ielts.TutorReply{Action: ielts.TutorDue}, nil
	}
	a.lookup = func(ielts.TutorReply) (any, error) { active = false; return "private", nil }
	if _, _, err := a.run(t.Context(), 900); err != context.Canceled {
		t.Fatal("account change must cancel lookup")
	}
}

func TestIELTSTutorActivity(t *testing.T) {
	for _, test := range []struct{ action, operation, want string }{
		{"", "", ""}, {ielts.TutorDue, "", "reading"}, {ielts.TutorBalance, "", "reading"},
		{ielts.TutorPanel, "get_study_plan", "reading"}, {ielts.TutorPanel, "search_questions", "searching"},
		{ielts.TutorSaveNote, "", "editing"}, {ielts.TutorApproval, "batch", "editing"},
		{ielts.TutorPlan, "", "planning"}, {ielts.TutorPanel, "update_plan", "planning"},
		{ielts.TutorWorkflow, "assess_speaking", "assessing"}, {ielts.TutorWorkflow, "generate_practice", "generating"},
		{"", ielts.TutorDiagram, "visualizing"}, {ielts.TutorPanel, "navigate", "preparing"},
		{"unexpected", "private", ""},
	} {
		got := tutorActivity(ielts.TutorReply{Action: test.action, Operation: test.operation, Text: "private"})
		if got != test.want {
			t.Errorf("%s %s got %q, want %q", test.action, test.operation, got, test.want)
		}
	}
}

func TestIELTSTutorPublicSubjects(t *testing.T) {
	for _, tc := range []struct{ action, operation, want string }{
		{ielts.TutorPanel, "get_study_plan", "plan"},
		{ielts.TutorPanel, "long_task", "background"},
		{ielts.TutorPlan, "", "newPlan"},
		{ielts.TutorBalance, "", "balance"},
		{ielts.TutorWorkflow, "assess_writing", "writing"},
		{"unexpected", "secret", ""},
	} {
		reply := ielts.TutorReply{Action: tc.action, Operation: tc.operation, Text: "private", Answer: "private"}
		if got := tutorSubject(reply); got != tc.want {
			t.Errorf("subject %q, expected %q", got, tc.want)
		}
	}
}
