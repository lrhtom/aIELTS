package store

import (
	"errors"
	"fmt"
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

// Race both the first save and a subsequent edit through the same revision
// checks used by the study API. Only the winning encrypted payload may persist.
func TestMySQLConcurrentSubmission(t *testing.T) {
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
	pool.SetMaxOpenConns(16)
	ctx := t.Context()
	if _, err := Sync(ctx, db, BuiltinMigrations); err != nil {
		t.Fatal(err)
	}
	id := uint64(time.Now().UnixNano())
	codec := testCodec(t, 5)
	const concurrent = 100
	type submission struct {
		data string
		err  error
	}
	for revision := range uint64(2) {
		start := make(chan struct{})
		done := make(chan submission, concurrent)
		for i := range concurrent {
			go func() {
				data := fmt.Sprintf(`{"answer":%d,"attempt":%d}`, i, revision)
				value := StudyValue{UserID: id, Name: "learning", Revision: revision, Data: []byte(data)}
				<-start
				done <- submission{data, SaveStudy(ctx, db, codec, value)}
			}()
		}
		close(start)
		wins := 0
		winner := ""
		for range concurrent {
			result := <-done
			if result.err == nil {
				wins++
				winner = result.data
			} else if !errors.Is(result.err, ErrVersionConflict) {
				t.Errorf("submit: %v", result.err)
			}
		}
		saved, err := LoadStudy(ctx, db, codec, id, "learning")
		if err != nil {
			t.Fatal(err)
		}
		if wins != 1 || saved.Revision != revision+1 || string(saved.Data) != winner {
			t.Fatalf("revision %d: wins=%d stored revision=%d payload=%s", revision, wins, saved.Revision, saved.Data)
		}
	}
}
