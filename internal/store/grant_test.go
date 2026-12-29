package store

import (
	"context"
	"time"

	"gorm.io/gorm"
)

// The migration and media visibility tests need existing membership rows.
// Create only the reader fixture and its associated default settings.
func addTestReader(ctx context.Context, db *gorm.DB, deckID, userID uint64, owner *uint64) error {
	return db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		row := DeckGrant{DeckID: deckID, UserID: userID, Role: RoleReader, CreatedBy: owner, CreatedAt: time.Now().UTC()}
		if err := tx.Create(&row).Error; err != nil {
			return err
		}
		return ensureMemberSettings(ctx, tx, deckID, userID)
	})
}

func removeTestReader(ctx context.Context, db *gorm.DB, deckID, userID uint64) error {
	return db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		for _, row := range []any{&DeckGrant{}, &DeckMemberSetting{}, &DeckDailyExtra{}, &DeckPause{}} {
			if err := tx.Where("deck_id = ? AND user_id = ?", deckID, userID).Delete(row).Error; err != nil {
				return err
			}
		}
		return nil
	})
}
