package store

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"errors"
	"fmt"
	"math/big"
	"strings"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

const NoMailboxSuffix = "@no-email.invalid"

// The existing user table requires unique, non-null addresses. This reserved
// domain is never a delivery target or a proof of identity.
func (u *User) ContactEmail() string {
	if u == nil || strings.HasSuffix(NormalizeEmail(u.Email), NoMailboxSuffix) {
		return ""
	}
	return u.Email
}

type RegistrationChallenge struct {
	Email     string `gorm:"primaryKey;size:254"`
	Username  string `gorm:"size:150"`
	Nonce     string `gorm:"size:36"`
	Secret    string
	Attempts  int
	CreatedAt time.Time
	ExpiresAt time.Time `gorm:"index"`
}

var ErrCodeCooldown = errors.New("registration code cooldown")
var ErrRegistrationCode = errors.New("invalid registration code")

// A reservation per mailbox serializes resends even with multiple app instances.
func ReserveRegistrationCode(ctx context.Context, db *gorm.DB, codec *SecretCodec, username, email string, now time.Time) (RegistrationChallenge, string, error) {
	var row RegistrationChallenge
	if codec == nil {
		return row, "", ErrSecretKeyInvalid
	}
	n, err := rand.Int(rand.Reader, big.NewInt(1000000))
	if err != nil {
		return row, "", err
	}
	code := fmt.Sprintf("%06d", n.Int64())
	row = RegistrationChallenge{Email: email, Username: username, Nonce: uuid.NewString(), CreatedAt: now, ExpiresAt: now.Add(10 * time.Minute)}
	row.Secret, err = codec.Encrypt(row.Nonce + ":" + code)
	if err != nil {
		return row, "", err
	}
	err = db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("expires_at <= ?", now).Delete(&RegistrationChallenge{}).Error; err != nil {
			return err
		}
		if err := tx.Where("email = ? AND created_at <= ?", email, now.Add(-time.Minute)).Delete(&RegistrationChallenge{}).Error; err != nil {
			return err
		}
		res := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&row)
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected != 1 {
			return ErrCodeCooldown
		}
		return nil
	})
	return row, code, err
}

// Verify before entering the account transaction so failed attempts cannot be
// rolled back by a rejected signup. The returned nonce still needs to be claimed.
func VerifyRegistrationCode(ctx context.Context, db *gorm.DB, codec *SecretCodec, username, email, code string) (string, error) {
	if codec == nil || len(code) != 6 {
		return "", ErrRegistrationCode
	}
	var row RegistrationChallenge
	q := db.WithContext(ctx)
	err := q.Where("email = ? AND attempts < 5 AND expires_at > ?", email, time.Now().UTC()).Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return "", ErrRegistrationCode
	}
	if err != nil {
		return "", err
	}
	plain, err := codec.Decrypt(row.Secret)
	if err != nil {
		return "", err
	}
	if username != row.Username || email != row.Email || subtle.ConstantTimeCompare([]byte(plain), []byte(row.Nonce+":"+code)) != 1 {
		if err := q.Model(&RegistrationChallenge{}).Where("email = ? AND nonce = ? AND attempts < 5", email, row.Nonce).UpdateColumn("attempts", gorm.Expr("attempts + 1")).Error; err != nil {
			return "", err
		}
		return "", ErrRegistrationCode
	}
	return row.Nonce, nil
}

func ClaimRegistrationCode(tx *gorm.DB, email, nonce string) error {
	result := tx.Where("email = ? AND nonce = ? AND attempts < 5 AND expires_at > ?", email, nonce, time.Now().UTC()).Delete(&RegistrationChallenge{})
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return ErrRegistrationCode
	}
	return nil
}
