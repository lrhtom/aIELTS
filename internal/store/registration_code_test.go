package store

import (
	"errors"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/lrhtom/aIELTS_backend/internal/dbtest"
	"gorm.io/gorm"
)

func TestIELTSRegistrationCode(t *testing.T) {
	db, err := Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	dbtest.CloseAfterTest(t, db)
	if err := db.AutoMigrate(&RegistrationChallenge{}); err != nil {
		t.Fatal(err)
	}
	checkRegistrationCode(t, db)
}

func checkRegistrationCode(t *testing.T, db *gorm.DB) {
	ctx := t.Context()
	codec := testCodec(t, 9)
	email := uuid.NewString() + "@example.org"
	now := time.Now().UTC()
	_, code, err := ReserveRegistrationCode(ctx, db, codec, "student", email, now)
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := ReserveRegistrationCode(ctx, db, codec, "student", email, now); !errors.Is(err, ErrCodeCooldown) {
		t.Fatal("duplicate reservation")
	}
	wrong := "000000"
	if code == wrong {
		wrong = "111111"
	}
	for range 5 {
		if _, err := VerifyRegistrationCode(ctx, db, codec, "student", email, wrong); !errors.Is(err, ErrRegistrationCode) {
			t.Fatal("bad code accepted")
		}
	}
	if _, err := VerifyRegistrationCode(ctx, db, codec, "student", email, code); !errors.Is(err, ErrRegistrationCode) {
		t.Fatal("attempt limit bypassed")
	}
	if err := db.Model(&RegistrationChallenge{}).Where("email = ?", email).Update("expires_at", now.Add(-time.Minute)).Error; err != nil {
		t.Fatal(err)
	}
	_, code, err = ReserveRegistrationCode(ctx, db, codec, "student", email, now)
	if err != nil {
		t.Fatal(err)
	}
	nonce, err := VerifyRegistrationCode(ctx, db, codec, "student", email, code)
	if err != nil {
		t.Fatal(err)
	}
	rollback := errors.New("intentional rollback")
	if err := db.Transaction(func(tx *gorm.DB) error {
		if err := ClaimRegistrationCode(tx, email, nonce); err != nil {
			return err
		}
		return rollback
	}); !errors.Is(err, rollback) {
		t.Fatal(err)
	}
	if err := ClaimRegistrationCode(db, email, nonce); err != nil {
		t.Fatal(err)
	}
	if err := ClaimRegistrationCode(db, email, nonce); !errors.Is(err, ErrRegistrationCode) {
		t.Fatal("claim replay")
	}
}

func TestMySQLRegistrationSession(t *testing.T) {
	dsn := os.Getenv("TEST_MYSQL_DSN")
	if dsn == "" {
		t.Skip("requires isolated MySQL")
	}
	db, err := Open("mysql", dsn)
	if err != nil {
		t.Fatal(err)
	}
	dbtest.CloseAfterTest(t, db)
	ctx := t.Context()
	if _, err := Sync(ctx, db, BuiltinMigrations); err != nil {
		t.Fatal(err)
	}
	checkRegistrationCode(t, db)
	users := NewUserStore(db)
	name := strings.ReplaceAll(uuid.NewString(), "-", "")
	user := &User{Username: name, Email: name + "@example.org", Role: RoleUser, Status: StatusActive}
	if err := users.Create(ctx, user); err != nil {
		t.Fatal(err)
	}
	sessions := NewSessionStore(db)
	now := time.Now().UTC().Truncate(time.Millisecond)
	makeSession := func() *Session {
		return &Session{ID: uuid.NewString(), UserID: user.ID, CSRFToken: uuid.NewString(), CreatedAt: now.Add(-23 * time.Hour), ExpiresAt: now.Add(time.Hour)}
	}
	first, second := makeSession(), makeSession()
	if err := sessions.Start(ctx, first); err != nil {
		t.Fatal(err)
	}
	if !sessions.Renew(ctx, first, now, 24*time.Hour) {
		t.Fatal("active session renewal failed")
	}
	if err := sessions.Start(ctx, second); err != nil {
		t.Fatal(err)
	}
	if sessions.Renew(ctx, first, now.Add(21*time.Hour), 24*time.Hour) {
		t.Fatal("revoked session renewed")
	}
	if err := sessions.Rotate(ctx, first.ID, makeSession(), now); !errors.Is(err, gorm.ErrRecordNotFound) {
		t.Fatal("stale session rotated")
	}
	active, err := sessions.ListActiveForUser(ctx, user.ID, now)
	if err != nil || len(active) != 1 || active[0].ID != second.ID {
		t.Fatal("expected only second session")
	}
}
