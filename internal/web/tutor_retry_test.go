package web

import (
	"context"
	"errors"
	"strings"
	"testing"

	"git.nite07.com/nite/engram/internal/ielts"
)

func TestIELTSTutorRetryBudget(t *testing.T) {
	tests := []struct {
		name                string
		failure             error
		succeedAt, attempts int
	}{
		{"recover", errTutorBusy, 3, 3}, {"exhaust", errTutorBusy, 0, 10}, {"rate", ielts.ProviderStatus(429), 0, 10},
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
			if (err == nil) != (test.succeedAt > 0) || calls != test.attempts || a.count != calls || strings.Contains(a.message(err), "password") {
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
