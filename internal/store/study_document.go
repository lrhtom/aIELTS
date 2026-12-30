package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/go-sql-driver/mysql"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// StudyDocument stores private drafts. Financial, classroom and authorization
// decisions must never use client-controlled drafts as their source of truth.
type StudyDocument struct {
	UserID     uint64    `gorm:"primaryKey;autoIncrement:false" json:"-"`
	Name       string    `gorm:"primaryKey;size:96" json:"-"`
	Revision   uint64    `gorm:"not null" json:"revision"`
	Ciphertext string    `gorm:"not null" json:"-"`
	UpdatedAt  time.Time `json:"updated_at"`
}

type StudyValue struct {
	UserID   uint64          `json:"owner"`
	Name     string          `json:"name"`
	Revision uint64          `json:"revision"`
	Data     json.RawMessage `json:"data"`
}

func LoadStudy(ctx context.Context, db *gorm.DB, codec *SecretCodec, userID uint64, name string) (StudyValue, error) {
	empty := StudyValue{UserID: userID, Name: name}
	if userID == 0 || name == "" || codec == nil {
		return empty, errors.New("missing document identity or codec")
	}
	var row StudyDocument
	err := db.WithContext(ctx).Where("user_id = ? AND name = ?", userID, name).Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return empty, nil
	}
	if err != nil {
		return empty, fmt.Errorf("read study document: %w", err)
	}
	data, err := codec.Decrypt(row.Ciphertext)
	if err != nil {
		return empty, err
	}
	var value StudyValue
	if json.Unmarshal([]byte(data), &value) != nil || value.UserID != userID || value.Name != name || value.Revision != row.Revision {
		return empty, errors.New("document identity mismatch")
	}
	return value, nil
}

func SaveStudy(ctx context.Context, db *gorm.DB, codec *SecretCodec, value StudyValue) error {
	if codec == nil || value.UserID == 0 || value.Name == "" || !json.Valid(value.Data) {
		return errors.New("invalid study document")
	}
	previous := value.Revision
	value.Revision++
	payload, err := json.Marshal(value)
	if err != nil {
		return err
	}
	encrypted, err := codec.Encrypt(string(payload))
	if err != nil {
		return err
	}
	row := StudyDocument{UserID: value.UserID, Name: value.Name, Revision: value.Revision, Ciphertext: encrypted, UpdatedAt: time.Now().UTC()}
	q := db.WithContext(ctx)
	if previous == 0 {
		if db.Dialector.Name() == "mysql" {
			err = q.Create(&row).Error
			var duplicate *mysql.MySQLError
			if errors.As(err, &duplicate) && duplicate.Number == 1062 {
				return ErrVersionConflict
			}
			return err
		}
		result := q.Clauses(clause.OnConflict{DoNothing: true}).Create(&row)
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return ErrVersionConflict
		}
		return nil
	}
	result := q.Model(&row).Where("revision = ?", previous).Select("revision", "ciphertext", "updated_at").Updates(&row)
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return ErrVersionConflict
	}
	return nil
}

// UpdateStudy serializes a short server-side edit even when the document
// does not exist yet. SQLite uses a single connection. On other drivers the
// account row provides a stable lock shared by all server instances.
// The callback must not perform I/O or make external calls.
func UpdateStudy(ctx context.Context, db *gorm.DB, codec *SecretCodec, owner uint64, name string, edit func(json.RawMessage) (json.RawMessage, error)) error {
	if owner == 0 || name == "" || codec == nil || edit == nil {
		return errors.New("invalid study edit")
	}
	return db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var user User
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Select("id").Where("id = ?", owner).Take(&user).Error; err != nil {
			return fmt.Errorf("lock study owner: %w", err)
		}
		doc, err := LoadStudy(ctx, tx, codec, owner, name)
		if err != nil {
			return err
		}
		doc.Data, err = edit(doc.Data)
		if err != nil {
			return err
		}
		return SaveStudy(ctx, tx, codec, doc)
	})
}
