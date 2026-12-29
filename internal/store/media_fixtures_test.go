package store

import (
	"context"
	"testing"

	"gorm.io/gorm"
)

func packageDatabases(t *testing.T) map[string]*gorm.DB {
	t.Helper()
	out := testDatabases(t)
	for driver, db := range out {
		if err := db.AutoMigrate(AllModels()...); err != nil {
			t.Fatalf("AutoMigrate %s: %v", driver, err)
		}
	}
	return out
}

func seedPresetDeck(t *testing.T, db *gorm.DB, owner uint64) uint64 {
	t.Helper()
	presetID := seedPresetRow(t, db, owner)
	d := Deck{OwnerUserID: owner, Name: "empty", PresetID: presetID}
	if err := NewDeckStore(db).Create(context.Background(), &d); err != nil {
		t.Fatalf("create deck: %v", err)
	}
	return d.ID
}
