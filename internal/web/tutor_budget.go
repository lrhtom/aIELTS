package web

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/google/uuid"

	"github.com/lrhtom/aIELTS_backend/internal/ielts"
	"github.com/lrhtom/aIELTS_backend/internal/store"
)

var (
	errTutorRequests   = errors.New("daily tutor request limit reached")
	errTutorAccounting = errors.New("tutor usage unavailable")
)

// Avoid starting paid exam generation with only a few tokens for the JSON
// response. This is an admission floor, not a second generation ceiling.
const minimumExamOutput = 4096

type tutorCall struct {
	id     string
	prompt int
}

type tutorGrant struct {
	output int
	settle func([]int64)
}

func (grant tutorGrant) single(tokens int64) {
	grant.settle([]int64{tokens})
}

// Keep the read, budget check and write in one transaction. A model call
// starts only after the transaction commits and never holds the lock.
func (s *Server) editTutorBudget(ctx context.Context, owner uint64, edit func([]tutorReservation) ([]tutorReservation, error)) error {
	err := store.UpdateStudy(ctx, s.db, s.secrets, owner, "tutor-budget", func(data json.RawMessage) (json.RawMessage, error) {
		var entries []tutorReservation
		if len(data) > 0 && json.Unmarshal(data, &entries) != nil {
			return nil, errTutorAccounting
		}
		now := time.Now().Unix()
		current := entries[:0]
		for _, entry := range entries {
			if entry.At > now-86400 {
				current = append(current, entry)
			}
		}
		next, err := edit(current)
		if err != nil {
			return nil, err
		}
		return json.Marshal(next)
	})
	switch err {
	case nil, errTutorRequests, errTutorDenied, errTutorRate, errTutorQuota:
		return err
	default:
		return errTutorAccounting
	}
}

// Reserve all missing calls in one write. Protect the input allocation first,
// then share the remaining output budget across the concurrent requests.
func (s *Server) reserveTutorBatch(ctx context.Context, owner uint64, calls []tutorCall, minimum int) (tutorGrant, error) {
	if owner == 0 || len(calls) == 0 || len(calls) > 7 || minimum <= 0 || minimum > ielts.MaxGenerationTokens {
		return tutorGrant{}, errTutorDenied
	}
	index := make(map[string]int, len(calls))
	var prompts int64
	for i, call := range calls {
		id, err := uuid.Parse(call.id)
		_, duplicate := index[call.id]
		if err != nil || id == uuid.Nil || id.String() != call.id || duplicate || call.prompt <= 0 || call.prompt > ielts.TutorContextLimit-ielts.MaxGenerationTokens {
			return tutorGrant{}, errTutorDenied
		}
		index[call.id] = i
		prompts += int64(call.prompt)
	}

	var output int
	err := s.editTutorBudget(ctx, owner, func(entries []tutorReservation) ([]tutorReservation, error) {
		now := time.Now().Unix()
		recent := 0
		available := tutorTokenLimit()
		for _, entry := range entries {
			if _, duplicate := index[entry.ID]; duplicate {
				return nil, errTutorDenied
			}
			if entry.At > now-60 {
				recent++
			}
			if entry.Tokens < 0 {
				return nil, errTutorAccounting
			}
			available -= min(available, entry.Tokens)
		}
		if len(entries)+len(calls) > 500 {
			return nil, errTutorRequests
		}
		if recent+len(calls) > 30 {
			return nil, errTutorRate
		}
		share := (available - prompts) / int64(len(calls))
		if share < int64(minimum) {
			return nil, errTutorQuota
		}
		output = int(min(share, ielts.MaxGenerationTokens))
		for _, call := range calls {
			entries = append(entries, tutorReservation{ID: call.id, At: now, Tokens: int64(call.prompt + output)})
		}
		return entries, nil
	})
	if err != nil {
		return tutorGrant{}, err
	}

	settle := func(actual []int64) {
		if len(actual) != len(calls) {
			s.logger.Warn("tutor usage count mismatch")
			return
		}
		settlement, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
		defer cancel()
		err := s.editTutorBudget(settlement, owner, func(entries []tutorReservation) ([]tutorReservation, error) {
			for i, entry := range entries {
				// Keep the reservation when a provider may have billed the call
				// but did not return a reliable usage figure.
				if pos, ok := index[entry.ID]; ok && actual[pos] > 0 {
					entries[i].Tokens = actual[pos]
				}
			}
			return entries, nil
		})
		if err != nil {
			s.logger.Warn("tutor usage settlement unavailable")
		}
	}
	return tutorGrant{output: output, settle: settle}, nil
}

func tutorBudgetProblem(err error) string {
	switch {
	case errors.Is(err, errTutorRate):
		return "rate"
	case errors.Is(err, errTutorQuota):
		return "quota"
	case errors.Is(err, errTutorRequests):
		return "requests"
	case errors.Is(err, errTutorAccounting):
		return "budget"
	case errors.Is(err, errTutorDenied):
		return "access"
	case errors.Is(err, ielts.ProviderStatus(402)):
		return "credit"
	default:
		return ""
	}
}
