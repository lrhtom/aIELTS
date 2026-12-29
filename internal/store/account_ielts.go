package store

import (
	"context"
	"encoding/json"
	"errors"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

const RenameCost int64 = 10000

var (
	ErrRenameInput = errors.New("invalid username")
	ErrRenameFunds = errors.New("insufficient credits")
	ErrClassOwner  = errors.New("account owns classrooms")
	accountName    = regexp.MustCompile(`^[a-zA-Z0-9_一-鿿-]{2,30}$`)
)

// Bind the operation to the credentials just verified, even if two sessions
// change the password or username at the same time.
func lockAccount(tx *gorm.DB, verified User) (User, error) {
	var current User
	if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&current, verified.ID).Error; err != nil {
		return User{}, err
	}
	if current.Status != StatusActive || verified.PasswordHash == nil || current.PasswordHash == nil ||
		*current.PasswordHash != *verified.PasswordHash || current.Username != verified.Username || current.PublicID != verified.PublicID {
		return User{}, ErrVersionConflict
	}
	return current, nil
}

func RenameAccount(ctx context.Context, db *gorm.DB, codec *SecretCodec, verified User, name string) error {
	name = strings.TrimSpace(name)
	if !accountName.MatchString(name) || strings.EqualFold(name, verified.Username) {
		return ErrRenameInput
	}
	return db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		user, err := lockAccount(tx, verified)
		if err != nil {
			return err
		}
		wallet, doc, err := loadWallet(ctx, tx, codec, user.ID)
		if err != nil {
			return err
		}
		if wallet.Balance < RenameCost {
			return ErrRenameFunds
		}
		if err := tx.Model(&user).Update("username", name).Error; err != nil {
			return err
		}
		wallet.Balance -= RenameCost
		balanceAfter := wallet.Balance
		id := uuid.NewString()
		entry := Movement{ID: id, CreatedAt: time.Now().UnixMilli(), Delta: -RenameCost, BalanceAfter: &balanceAfter, Currency: "AT_COIN", Source: "rename", Key: "rename:" + id, Reason: "Username change"}
		wallet.Transactions = append([]Movement{entry}, wallet.Transactions...)
		doc.Data, err = json.Marshal(wallet)
		if err != nil {
			return err
		}
		if err = SaveStudy(ctx, tx, codec, doc); err != nil {
			return err
		}
		return tx.Create(&AuditLog{Action: "account.rename", UserID: &user.ID, CreatedAt: time.Now().UTC()}).Error
	})
}

func CloseAccount(ctx context.Context, db *gorm.DB, verified User) error {
	return WithAdminGate(ctx, db, func(tx *gorm.DB, admins int64) error {
		user, err := lockAccount(tx, verified)
		if err != nil {
			return err
		}
		if RemovesLastAdmin(&user, admins) {
			return ErrLastAdmin
		}
		return DeleteUserTx(ctx, tx, user.ID)
	})
}

func removeLearningData(tx *gorm.DB, userID uint64) error {
	var user User
	if err := tx.First(&user, userID).Error; err != nil {
		return err
	}
	var owned int64
	if err := tx.Model(&Classroom{}).Where("teacher_id = ?", user.PublicID).Count(&owned).Error; err != nil {
		return err
	}
	if owned != 0 {
		return ErrClassOwner
	}
	// Class membership uses public IDs. Private documents and ledgers use internal IDs.
	events := tx.Model(&ClassEvent{}).Select("event_id").Where("student_id = ?", user.PublicID)
	posts := tx.Model(&PromptPost{}).Select("id").Where("owner = ?", userID)
	owners := tx.Model(&LegacyBinding{}).Select("owner").Where("user_id = ?", userID)
	for _, target := range []struct {
		model any
		where string
		arg   any
	}{
		{&ClassReceipt{}, "event_id IN (?)", events},
		{&ClassEvent{}, "student_id = ?", user.PublicID},
		{&Submission{}, "student_id = ?", user.PublicID},
		{&ClassMember{}, "user_id = ?", user.PublicID},
		{&Instructor{}, "user_id = ?", userID},
		{&PromptReaction{}, "post_id IN (?)", posts},
		{&PromptReaction{}, "user_id = ?", userID},
		{&PromptPost{}, "owner = ?", userID},
		{&StudyDocument{}, "user_id = ?", userID},
		{&TutorQueue{}, "user_id = ?", userID},
		{&Feedback{}, "owner = ?", userID},
		{&Survey{}, "owner = ?", userID},
		{&ModelUsage{}, "user_id = ?", userID},
		{&LegacyProjection{}, "owner IN (?)", owners},
		{&LegacyRecord{}, "owner IN (?)", owners},
		{&LegacyBinding{}, "user_id = ?", userID},
	} {
		if err := tx.Unscoped().Where(target.where, target.arg).Delete(target.model).Error; err != nil {
			return err
		}
	}
	return nil
}
