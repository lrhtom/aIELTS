package web

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"github.com/lrhtom/aIELTS_backend/internal/auth"
	"github.com/lrhtom/aIELTS_backend/internal/ielts"
	"github.com/lrhtom/aIELTS_backend/internal/store"
)

// The dispatcher only receives bound capabilities. Neither operation accepts
// an account selector, record ID, arbitrary filter, mutation or callback.
type tutorReadTools struct {
	studyReport  func(context.Context, string) (*privateStudyReport, error)
	balance      func(context.Context) (int64, error)
	transactions func(context.Context) ([]tutorMovement, error)
}

type tutorMovement struct {
	CreatedAt int64  `json:"createdAt"`
	Delta     int64  `json:"delta"`
	Kind      string `json:"kind"`
}

type tutorWalletCard struct {
	Kind         string          `json:"kind"`
	Balance      *int64          `json:"balance,omitempty"`
	Transactions []tutorMovement `json:"transactions,omitempty"`
}

var errTutorDenied = errors.New("tutor operation denied")

func (tools tutorReadTools) run(ctx context.Context, name string) (*tutorWalletCard, error) {
	switch name {
	case ielts.TutorBalance:
		amount, err := tools.balance(ctx)
		if err != nil {
			return nil, err
		}
		return &tutorWalletCard{Kind: "balance", Balance: &amount}, nil
	case ielts.TutorTransactions:
		rows, err := tools.transactions(ctx)
		if err != nil {
			return nil, err
		}
		return &tutorWalletCard{Kind: "transactions", Transactions: rows}, nil
	default:
		return nil, errTutorDenied
	}
}

// Only the authentication middleware can supply the principal. Reload session
// and account on use because a WebSocket may outlive a logout or suspension.
func (s *Server) bindTutor(c *gin.Context) (tutorReadTools, func(context.Context) bool, bool) {
	user, userOK := auth.CurrentUser(c)
	session, sessionOK := auth.CurrentSession(c)
	if !userOK || !sessionOK || user.ID == 0 || session.UserID != user.ID {
		return tutorReadTools{}, nil, false
	}
	uid, sid := user.ID, session.ID
	active := func(ctx context.Context) bool {
		fresh, err := store.NewSessionStore(s.db).ByID(ctx, sid)
		if err != nil || fresh.UserID != uid || fresh.RevokedAt != nil || !fresh.ExpiresAt.After(time.Now()) {
			return false
		}
		owner, err := store.NewUserStore(s.db).ByID(ctx, uid)
		return err == nil && owner.Status == store.StatusActive
	}
	read := func(ctx context.Context) (store.Wallet, error) {
		if !active(ctx) {
			return store.Wallet{}, errTutorDenied
		}
		return store.ReadWallet(ctx, s.db, s.secrets, uid)
	}
	return tutorReadTools{
		studyReport: func(ctx context.Context, action string) (*privateStudyReport, error) {
			if !active(ctx) {
				return nil, errTutorDenied
			}
			doc, err := store.LoadStudy(ctx, s.db, s.secrets, uid, "learning")
			if err != nil {
				return nil, err
			}
			return projectStudyReport(doc.Data, action, time.Now().UnixMilli())
		},
		balance: func(ctx context.Context) (int64, error) {
			w, err := read(ctx)
			return w.Balance, err
		},
		transactions: func(ctx context.Context) ([]tutorMovement, error) {
			w, err := read(ctx)
			if err != nil {
				return nil, err
			}
			rows := make([]tutorMovement, 0, 20)
			for _, m := range w.Transactions {
				if m.Currency != "AT_COIN" {
					continue
				}
				kind := "other"
				switch m.Source {
				case "checkin", "makeup", "store":
					kind = m.Source
				}
				rows = append(rows, tutorMovement{CreatedAt: m.CreatedAt, Delta: m.Delta, Kind: kind})
				if len(rows) == 20 {
					break
				}
			}
			return rows, nil
		},
	}, active, true
}

// This document is server-only, separate from the wallet and learning data.
// A reservation survives disconnects. A provider may charge even when its
// final usage event was lost, so ambiguous requests keep the reservation.
type tutorReservation struct {
	ID     string `json:"id"`
	At     int64  `json:"at"`
	Tokens int64  `json:"tokens"`
}

func tutorTokenLimit() int64 {
	raw, ok := os.LookupEnv("AIELTS_TUTOR_DAILY_TOKENS")
	if !ok {
		return 1_000_000
	}
	n, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || n < 0 {
		return 0
	}
	return n
}

func (s *Server) reserveTutor(ctx context.Context, c *gin.Context, requestID string, prompt int) (func(int64), error) {
	user, ok := auth.CurrentUser(c)
	if !ok {
		return nil, errTutorDenied
	}
	return s.reserveTutorFor(ctx, user.ID, requestID, prompt)
}
func (s *Server) reserveTutorFor(ctx context.Context, owner uint64, requestID string, prompt int) (func(int64), error) {
	id, err := uuid.Parse(requestID)
	if owner == 0 || err != nil || id == uuid.Nil || id.String() != requestID || prompt <= 0 || prompt > ielts.TutorContextLimit-ielts.MaxGenerationTokens {
		return nil, errTutorDenied
	}
	reserve := int64(prompt + ielts.MaxGenerationTokens)
	now := time.Now().Unix()
	update := func(ctx context.Context, actual int64) error {
		for range 4 {
			doc, err := store.LoadStudy(ctx, s.db, s.secrets, owner, "tutor-budget")
			if err != nil {
				return err
			}
			var entries []tutorReservation
			if doc.Revision > 0 && json.Unmarshal(doc.Data, &entries) != nil {
				return errTutorDenied
			}
			retained := entries[:0]
			var total int64
			recent := 0
			found := false
			for _, r := range entries {
				if r.At <= now-86400 {
					continue
				}
				if r.ID == requestID {
					if actual == 0 {
						return errTutorDenied
					}
					found = true
					r.Tokens = actual
				}
				if r.At > now-60 {
					recent++
				}
				total += r.Tokens
				retained = append(retained, r)
			}
			if actual == 0 {
				if recent >= 30 {
					return errTutorRate
				}
				if len(retained) >= 500 || total+reserve > tutorTokenLimit() {
					return errTutorDenied
				}
				retained = append(retained, tutorReservation{requestID, now, reserve})
			} else if !found {
				return errTutorDenied
			}
			doc.Data, err = json.Marshal(retained)
			if err != nil {
				return err
			}
			err = store.SaveStudy(ctx, s.db, s.secrets, doc)
			if !errors.Is(err, store.ErrVersionConflict) {
				return err
			}
		}
		return store.ErrVersionConflict
	}
	if err := update(ctx, 0); err != nil {
		return nil, err
	}
	return func(actual int64) {
		if actual <= 0 || actual == reserve {
			return
		}
		settle, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
		defer cancel()
		if err := update(settle, actual); err != nil {
			s.logger.Warn("tutor usage settlement unavailable")
		}
	}, nil
}
