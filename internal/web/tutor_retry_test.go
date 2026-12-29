package web

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/lrhtom/aIELTS_backend/internal/ielts"
)

func TestIELTSTutorRetryBudget(t *testing.T) {
	tests := []struct {
		name                string
		failure             error
		succeedAt, attempts int
	}{
		{"recover", errTutorBusy, 3, 3}, {"exhaust", errTutorBusy, 0, 11}, {"rate", ielts.ProviderStatus(429), 0, 11},
		{"last retry", ielts.ProviderStatus(503), 11, 11}, {"invalid reply", ielts.ErrTutorResponse, 0, 11},
		{"bad batch", ielts.ErrTutorBatch, 2, 2}, {"bad result", errTutorInvalidResult, 11, 11},
		{"cancelled", context.Canceled, 0, 1}, {"unauthorized", ielts.ProviderStatus(401), 0, 1},
		{"denied", errTutorDenied, 0, 1}, {"quota", errTutorQuota, 0, 1}, {"invalid", ielts.ErrInput, 0, 1},
		{"unknown delivery", ielts.ErrUnknownDelivery, 0, 1}, {"private", errors.New("password=private"), 0, 1},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			a := tutorAttempts{active: func() bool { return true }, wait: func(context.Context, int) error { return nil }}
			calls := 0
			err := a.run(context.Background(), func() error {
				calls++
				if calls == test.succeedAt {
					return nil
				}
				return test.failure
			})
			if (err == nil) != (test.succeedAt > 0) || calls != test.attempts || a.tries != calls || a.count != 1 || strings.Contains(a.message(err), "password") {
				t.Fatal("unexpected retry or public error")
			}
		})
	}
}

func TestIELTSTutorRetryChecksSession(t *testing.T) {
	active := true
	a := tutorAttempts{active: func() bool { return active }, wait: func(context.Context, int) error { active = false; return nil }}
	err := a.run(context.Background(), func() error { return errTutorBusy })
	if !errors.Is(err, context.Canceled) || a.count != 1 {
		t.Fatal("revoked session retried")
	}
}

func TestIELTSTutorRetriesEachOperationIndependently(t *testing.T) {
	ctx := t.Context()
	var numbers []int
	a := tutorAttempts{
		active:   func() bool { return true },
		retrying: func(n int) bool { numbers = append(numbers, n); return true },
		wait:     func(context.Context, int) error { return nil },
	}
	for range ielts.MaxTutorCalls {
		calls := 0
		err := a.run(ctx, func() error {
			calls++
			if calls <= 10 {
				return errTutorBusy
			}
			return nil
		})
		if err != nil || calls != 11 || len(numbers) != 10 {
			t.Fatalf("unexpected retry count %d: %v", calls, err)
		}
		for i, n := range numbers {
			if n != i+1 {
				t.Fatal("incorrect progress")
			}
		}
		numbers = nil
	}
	err := a.run(ctx, func() error { t.Fatal("operation limit bypassed"); return nil })
	if !errors.Is(err, errTutorQuota) {
		t.Fatal(err)
	}
}

func TestIELTSTutorRetryDecisionKeepsObservations(t *testing.T) {
	var decisions, reads int
	a := tutorAgent{attempts: &tutorAttempts{active: func() bool { return true }, wait: func(context.Context, int) error { return nil }}}
	a.decide = func(trace ielts.TutorTrace, prompt int) (ielts.TutorReply, error) {
		decisions++
		if decisions == 1 {
			return ielts.TutorReply{Action: ielts.TutorPanel, Operation: "get_notes"}, nil
		}
		if prompt <= 1000 {
			t.Fatal("lost observation")
		}
		if decisions == 2 {
			return ielts.TutorReply{}, ielts.ErrTutorBatch
		}
		if !trace.Repair {
			t.Fatal("missing format correction")
		}
		return ielts.TutorReply{Answer: "ok"}, nil
	}
	a.lookup = func(ielts.TutorReply) (any, error) { reads++; return tutorRows{Rows: []string{"a note"}}, nil }
	answer, _, err := a.run(t.Context(), 1000)
	if err != nil || answer.Answer != "ok" || decisions != 3 || reads != 1 || a.attempts.count != 1 {
		t.Fatalf("reply=%v err=%v decisions=%v reads=%v", answer, err, decisions, reads)
	}
}

func TestTutorUsageRetryReservation(t *testing.T) {
	for _, tc := range []struct {
		err        error
		used, want int64
	}{
		{ielts.ProviderStatus(503), 0, 1},
		{ielts.ProviderStatus(429), 0, 1},
		{ielts.ErrNotSent, 0, 1},
		{ielts.ErrUnknownDelivery, 0, 0},
		{ielts.ErrTutorBatch, 91, 91},
		{nil, 200, 200},
	} {
		got := int64(-1)
		settleTutorUsage(func(n int64) { got = n }, tc.used, tc.err)
		if got != tc.want {
			t.Fatal(tc.err, got)
		}
	}
}
