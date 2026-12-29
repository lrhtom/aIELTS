package store

import (
	"context"
	"encoding/json"
	"errors"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// TutorQueue is a mailbox per user. The scheduler needs only the wake time.
// The task, previous answers, provider binding and session ID remain encrypted.
type TutorQueue struct {
	UserID   uint64 `gorm:"primaryKey;autoIncrement:false"`
	Revision uint64
	WakeAt   int64 `gorm:"index"`
	Payload  string
}

type TutorTask struct {
	MockSets  int      `json:"mockSets,omitempty"`
	SavedSets int      `json:"savedSets,omitempty"`
	Thread    string   `json:"thread"`
	ID        string   `json:"id"`
	Goal      string   `json:"goal"`
	Model     string   `json:"model"`
	Status    string   `json:"status"`
	Steps     []string `json:"steps"`
	Outputs   []string `json:"outputs"`
	Result    string   `json:"result"`
	Retries   int      `json:"retries,omitempty"`
	Problem   string   `json:"problem"`
	Created   int64    `json:"created"`
	Updated   int64    `json:"updated"`
}

type TutorMailbox struct {
	// Partial papers stay encrypted and are never included in progress responses.
	MockParts    []json.RawMessage
	UserID       uint64
	Revision     uint64
	Session      string
	Route        string
	Endpoint     string
	TokenBinding string
	Current      *TutorTask
	Recent       []*TutorTask
}

func ReadTutorMailbox(ctx context.Context, db *gorm.DB, codec *SecretCodec, uid uint64) (TutorMailbox, error) {
	var row TutorQueue
	empty := TutorMailbox{UserID: uid}
	err := db.WithContext(ctx).First(&row, "user_id = ?", uid).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return empty, nil
	}
	if err != nil {
		return empty, err
	}
	payload, err := codec.Decrypt(row.Payload)
	if err != nil {
		return empty, err
	}
	var m TutorMailbox
	if json.Unmarshal([]byte(payload), &m) != nil || m.UserID != uid || m.Revision != row.Revision || m.Current == nil {
		return empty, errors.New("invalid tutor mailbox")
	}
	return m, nil
}

// Both user commands and workers advance the same revision. A cancelled or
// superseded lease can never publish a late reply.
func WriteTutorMailbox(ctx context.Context, db *gorm.DB, codec *SecretCodec, m *TutorMailbox, wake int64) error {
	if m.UserID == 0 || m.Current == nil {
		return errors.New("missing task")
	}
	if _, err := uuid.Parse(m.Current.ID); err != nil {
		return err
	}
	next := *m
	next.Revision++
	payload, err := json.Marshal(next)
	if err != nil {
		return err
	}
	sealed, err := codec.Encrypt(string(payload))
	if err != nil {
		return err
	}
	row := TutorQueue{UserID: m.UserID, Revision: next.Revision, WakeAt: wake, Payload: sealed}
	tx := db.WithContext(ctx)
	if m.Revision == 0 {
		tx = tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&row)
	} else {
		tx = tx.Model(&row).Where("revision = ?", m.Revision).Select("revision", "wake_at", "payload").Updates(&row)
	}
	if tx.Error != nil {
		return tx.Error
	}
	if tx.RowsAffected != 1 {
		return ErrVersionConflict
	}
	m.Revision = next.Revision
	return nil
}
