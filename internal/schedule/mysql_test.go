package schedule

import (
	"errors"
	"os"
	"testing"
	"time"

	"gorm.io/gorm"

	"git.nite07.com/nite/engram/internal/store"
)

func TestMySQLConcurrentSubmission(t *testing.T) {
	dsn := os.Getenv("TEST_MYSQL_DSN")
	if dsn == "" {
		t.Skip("set TEST_MYSQL_DSN to a dedicated test database")
	}
	db, err := store.Open("mysql", dsn)
	if err != nil {
		t.Fatal(err)
	}
	pool, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	pool.SetMaxOpenConns(16)
	const concurrent = 100
	ctx := t.Context()
	if _, err := store.Sync(ctx, db, store.BuiltinMigrations); err != nil {
		t.Fatal(err)
	}
	id := uint64(time.Now().UnixNano())
	for _, version := range []int{0, 1} {
		start := make(chan struct{})
		done := make(chan error, concurrent)
		for range concurrent {
			sched := mustScheduler(t, testPreset(t))
			go func() {
				<-start
				done <- db.Transaction(func(tx *gorm.DB) error {
					_, err := Submit(ctx, tx, SubmitInput{CardID: id, UserID: id, Rating: Good, ExpectedVersion: version, Scheduler: sched})
					return err
				})
			}()
		}
		close(start)
		wins := 0
		for range concurrent {
			err := <-done
			if err == nil {
				wins++
			} else if !errors.Is(err, ErrVersionConflict) {
				t.Errorf("submit: %v", err)
			}
		}
		var state store.CardState
		var count int64
		if err := db.Where("card_id = ? AND user_id = ?", id, id).Take(&state).Error; err != nil {
			t.Fatal(err)
		}
		if err := db.Model(&store.Review{}).Where("card_id = ? AND user_id = ?", id, id).Count(&count).Error; err != nil {
			t.Fatal(err)
		}
		if wins != 1 || state.Version != version+1 || int(count) != version+1 {
			t.Fatalf("expected one change at version %d: wins=%d state=%d reviews=%d", version, wins, state.Version, count)
		}
	}
}
