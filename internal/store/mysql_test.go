package store

import (
	"os"
	"testing"
	"time"

	"gorm.io/gorm"
)

func TestMySQLSchema(t *testing.T) {
	dsn := os.Getenv("TEST_MYSQL_DSN")
	if dsn == "" {
		t.Skip("set TEST_MYSQL_DSN to a dedicated test database")
	}
	db, err := Open("mysql", dsn)
	if err != nil {
		t.Fatal(err)
	}
	pool, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	ctx := t.Context()
	if _, err := Sync(ctx, db, BuiltinMigrations); err != nil {
		t.Fatal(err)
	}
	n, err := Sync(ctx, db, BuiltinMigrations)
	if err != nil || n != 0 {
		t.Fatalf("repeat sync: %d %v", n, err)
	}
	id := uint64(time.Now().UnixNano())
	if err := WithAdminGate(ctx, db, func(tx *gorm.DB, count int64) error { return nil }); err != nil {
		t.Fatal(err)
	}
	codec := testCodec(t, 1)
	if _, _, err := GetSecret(ctx, db, codec, "test.missing"); err != nil {
		t.Fatal(err)
	}
	if _, err := SecretConfigured(ctx, db, "test.missing"); err != nil {
		t.Fatal(err)
	}
	defer db.Where("deck_id = ?", id).Delete(&DeckDailyExtra{})
	for _, want := range []int{2, 4} {
		got, err := AddDailyExtraNew(ctx, db, id, id, "2026-01-01", 2)
		if err != nil || got != want {
			t.Fatalf("daily quota: got %d want %d, %v", got, want, err)
		}
	}
}
