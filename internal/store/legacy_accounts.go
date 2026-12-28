package store

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// ProvisionLegacy creates a separate passwordless destination for each source
// identity. Never adopt a matching username or a previously unverified mailbox.
// Only a trusted local operator can perform initial password enrollment.
func ProvisionLegacy(ctx context.Context, db *gorm.DB, codec *SecretCodec) (int, error) {
	created := 0
	err := db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var profiles []LegacyRecord
		if err := tx.Where("collection = ?", "user_profiles").Order("source_id").Find(&profiles).Error; err != nil {
			return err
		}
		if len(profiles) == 0 {
			return errors.New("no source profiles")
		}
		for _, row := range profiles {
			if row.Owner == 0 || row.SourceID != row.Owner {
				return errors.New("invalid source owner")
			}
			var existing int64
			if err := tx.Model(&LegacyBinding{}).Where("owner = ?", row.Owner).Count(&existing).Error; err != nil {
				return err
			}
			if existing != 0 {
				continue
			}
			plain, err := row.open(codec)
			if err != nil {
				return err
			}
			var source struct {
				ID       uint64  `json:"id"`
				Username string  `json:"username"`
				Nickname string  `json:"nickname"`
				Active   int     `json:"is_active"`
				Banned   int     `json:"is_banned"`
				Deletion *string `json:"deletion_requested_at"`
				Balance  *int64  `json:"at_balance"`
			}
			if json.Unmarshal(plain, &source) != nil || source.ID != row.Owner || source.Balance == nil ||
				source.Active != 1 || source.Banned != 0 || source.Deletion != nil || strings.TrimSpace(source.Username) == "" {
				return errors.New("source account requires manual review")
			}
			username := strings.TrimSpace(source.Username)
			display := strings.TrimSpace(source.Nickname)
			if display == "" {
				display = username
			}
			user := User{Username: username, DisplayName: display, Email: uuid.NewString() + NoMailboxSuffix,
				Locale: "zh-CN", Timezone: "Asia/Shanghai", Role: RoleUser, Status: StatusActive, CreatedAt: time.Now().UTC()}
			if err := NewUserStore(tx).CreateTx(ctx, tx, &user); err != nil {
				return errors.New("account creation failed, check for username conflicts")
			}
			if err := BindLegacy(ctx, tx, codec, row.Owner, user.PublicID); err != nil {
				return err
			}
			if err := tx.Create(&AuditLog{UserID: &user.ID, Action: "legacy.provision", TargetID: &row.Owner, CreatedAt: time.Now().UTC()}).Error; err != nil {
				return err
			}
			created++
		}
		return nil
	})
	if err != nil {
		return 0, err
	}
	return created, nil
}

// ActivateLegacy only accepts an unused provisioned account. A conditional
// write makes concurrent activation safe and cannot reset a current password.
func ActivateLegacy(ctx context.Context, db *gorm.DB, username, hash string) error {
	if username == "" || hash == "" {
		return errors.New("missing activation data")
	}
	return db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		u, err := NewUserStore(tx).ByUsername(ctx, username)
		if err != nil || u.Username != username || u.PasswordHash != nil || u.Role != RoleUser || u.Status != StatusActive || u.ContactEmail() != "" {
			return errors.New("account is not awaiting activation")
		}
		var binding LegacyBinding
		if err := tx.Take(&binding, "user_id = ?", u.ID).Error; err != nil {
			return errors.New("missing legacy binding")
		}
		var count int64
		if err := tx.Model(&AuditLog{}).Where("action = ? AND user_id = ? AND target_id = ?", "legacy.provision", u.ID, binding.Owner).Count(&count).Error; err != nil || count != 1 {
			return errors.New("not an imported account")
		}
		result := tx.Model(&User{}).Where("id = ? AND password_hash IS NULL AND status = ? AND role = ?", u.ID, StatusActive, RoleUser).Update("password_hash", hash)
		if result.Error != nil || result.RowsAffected != 1 {
			return errors.New("activation rejected")
		}
		return tx.Create(&AuditLog{UserID: &u.ID, Action: "legacy.activate", TargetID: &binding.Owner, CreatedAt: time.Now().UTC()}).Error
	})
}
