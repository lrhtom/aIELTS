package web

import (
	"encoding/json"
	"errors"
	"os"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/google/uuid"
	"gorm.io/gorm"

	"github.com/lrhtom/aIELTS_backend/internal/pgtest"
	"github.com/lrhtom/aIELTS_backend/internal/store"
)

// All callers are ready before the first read. A serial replay cannot detect
// lost updates between a reservation and another request's settlement.
func tutorBurst(count int, run func(int)) {
	var ready, done sync.WaitGroup
	ready.Add(count)
	done.Add(count)
	start := make(chan struct{})
	for i := range count {
		go func() {
			defer done.Done()
			ready.Done()
			<-start
			run(i)
		}()
	}
	ready.Wait()
	close(start)
	done.Wait()
}

func TestTutorConcurrentAccounting(t *testing.T) {
	s, _, uid, _, _ := newNotesServer(t)
	s.secrets = mustCodec(t)
	checkTutorAccounting(t, s, uid)
}

func TestTutorAccountingPostgres(t *testing.T) {
	db, ok := pgtest.Open(t)
	if !ok {
		t.Skip("requires dedicated PostgreSQL test database")
	}
	checkTutorDriver(t, db)
}

func TestTutorAccountingMySQL(t *testing.T) {
	dsn := os.Getenv("TEST_MYSQL_DSN")
	if dsn == "" {
		t.Skip("requires dedicated MySQL test database")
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
	checkTutorDriver(t, db)
}

func checkTutorDriver(t *testing.T, db *gorm.DB) {
	t.Helper()
	pool, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	pool.SetMaxOpenConns(12)
	if _, err := store.Sync(t.Context(), db, store.BuiltinMigrations); err != nil {
		t.Fatal(err)
	}
	id := uuid.NewString()
	user := store.User{PublicID: id, Username: "learner" + id[:8], Email: id + "@example.com", Role: store.RoleUser, Status: store.StatusActive}
	if err := store.NewUserStore(db).Create(t.Context(), &user); err != nil {
		t.Fatal(err)
	}
	defer db.Delete(&user)
	defer db.Where("user_id = ? AND name = ?", user.ID, "tutor-budget").Delete(&store.StudyDocument{})
	checkTutorAccounting(t, &Server{db: db, secrets: mustCodec(t), logger: discardLogger()}, user.ID)
}

func checkTutorAccounting(t *testing.T, s *Server, uid uint64) {
	t.Helper()
	db := s.db
	t.Setenv("AIELTS_TUTOR_DAILY_TOKENS", "8000000")
	ctx := t.Context()
	const count = 64
	var accepted, limited, failed atomic.Int32
	receipts := make([]func(int64), count)
	ids := make([]string, count)
	tutorBurst(count, func(i int) {
		ids[i] = uuid.NewString()
		settle, err := s.reserveTutorFor(ctx, uid, ids[i], 100)
		switch {
		case err == nil:
			accepted.Add(1)
			receipts[i] = settle
		case errors.Is(err, errTutorRate):
			limited.Add(1)
		default:
			failed.Add(1)
		}
	})
	t.Logf("requests=%d admitted=%d rate_limited=%d accounting_errors=%d", count, accepted.Load(), limited.Load(), failed.Load())
	if accepted.Load() != 30 || limited.Load() != count-30 || failed.Load() != 0 {
		t.Error("rate window and admissions disagree")
	}
	tutorBurst(count, func(i int) {
		if receipts[i] != nil {
			receipts[i](int64(150 + i))
		}
	})
	doc, err := store.LoadStudy(ctx, db, s.secrets, uid, "tutor-budget")
	var entries []tutorReservation
	if err != nil || json.Unmarshal(doc.Data, &entries) != nil {
		t.Fatal("unreadable budget", err)
	}
	expected := map[string]int64{}
	for i, settle := range receipts {
		if settle != nil {
			expected[ids[i]] = int64(150 + i)
		}
	}
	for _, entry := range entries {
		if expected[entry.ID] != entry.Tokens {
			t.Error("unsettled or duplicate reservation")
			continue
		}
		delete(expected, entry.ID)
	}
	if len(expected) != 0 {
		t.Fatalf("missing %d settlements", len(expected))
	}
	t.Logf("settlements=%d", len(entries))
}

func TestTutorConcurrentDuplicateReservation(t *testing.T) {
	s, db, uid, _, _ := newNotesServer(t)
	s.secrets = mustCodec(t)
	t.Setenv("AIELTS_TUTOR_DAILY_TOKENS", "1000000")
	id := uuid.NewString()
	var accepted, denied atomic.Int32
	tutorBurst(32, func(_ int) {
		settle, err := s.reserveTutorFor(t.Context(), uid, id, 100)
		if err == nil {
			accepted.Add(1)
			settle(55)
		} else if errors.Is(err, errTutorDenied) {
			denied.Add(1)
		}
	})
	doc, err := store.LoadStudy(t.Context(), db, s.secrets, uid, "tutor-budget")
	var rows []tutorReservation
	if err != nil || json.Unmarshal(doc.Data, &rows) != nil || len(rows) != 1 || rows[0].Tokens != 55 || accepted.Load() != 1 || denied.Load() != 31 {
		t.Fatalf("duplicate request: accepted=%d denied=%d entries=%d", accepted.Load(), denied.Load(), len(rows))
	}
	t.Logf("duplicate_requests=32 admitted=%d denied=%d", accepted.Load(), denied.Load())
}
