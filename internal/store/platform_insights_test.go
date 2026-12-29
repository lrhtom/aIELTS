package store

import (
	"encoding/json"
	"errors"
	"github.com/google/uuid"
	"strings"
	"testing"
	"time"
)

func TestPlatformWalletCalendarAndBasket(t *testing.T) {
	ctx := t.Context()
	db, err := Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	pool, _ := db.DB()
	defer pool.Close()
	if err = AutoMigrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	u := User{ID: 1, PublicID: uuid.NewString(), Username: "test", Email: "test@example.com", Status: StatusActive, Timezone: "Asia/Shanghai", CreatedAt: time.Date(2026, 4, 1, 23, 0, 0, 0, time.UTC)}
	if err = db.Create(&u).Error; err != nil {
		t.Fatal(err)
	}
	w := Wallet{Balance: 60000, Backpack: []Stock{{Type: "MAKEUP_CARD", Count: 1}}}
	loc, err := w.calendar(ctx, db, u.ID)
	if err != nil || w.RegisteredOn != "2026-04-02" {
		t.Fatal(w.RegisteredOn, err)
	}
	for _, day := range []int{2, 4} {
		now := time.Date(2026, 4, day, 0, 1, 0, 0, loc)
		if _, err = w.apply(WalletCommand{Action: "makeup", Date: "2026-04-01"}, now); !errors.Is(err, ErrWalletInput) || w.Balance != 60000 || w.makeupCards().Count != 1 {
			t.Fatal("pre-registration makeup accepted")
		}
	}
	now := time.Date(2026, 4, 4, 0, 1, 0, 0, loc)
	if _, err = w.apply(WalletCommand{Action: "makeup", Date: "2026-04-02"}, now); err != nil {
		t.Fatal(err)
	}
	cmd := WalletCommand{Action: "store", Key: uuid.NewString()}
	if err = json.Unmarshal([]byte(`[{"productId":"store-5","quantity":1},{"productId":"makeup-5","quantity":1}]`), &cmd.Items); err != nil {
		t.Fatal(err)
	}
	for n := range 2 {
		changed, err := w.apply(cmd, now)
		if err != nil || changed != (n == 0) || w.Balance != 1000 || w.makeupCards().Count != 6 {
			t.Fatal("basket", n, err, w)
		}
	}
	cmd.Items = cmd.Items[:1]
	cmd.Items[0].Quantity = 6
	if _, err = w.apply(cmd, now); err == nil {
		t.Fatal("same cost different items")
	}
	cmd.Key = uuid.NewString()
	for _, id := range []string{"store-5", "removed", "store-1"} {
		cmd.Items[0].ID = id
		if _, err = w.apply(cmd, now); err == nil || w.Balance != 1000 || w.makeupCards().Count != 6 {
			t.Fatal("invalid basket", id)
		}
	}
}
func TestPlatformStatusAndIsolation(t *testing.T) {
	ctx := t.Context()
	db, err := Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	pool, _ := db.DB()
	defer pool.Close()
	if err = AutoMigrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	codec := testCodec(t, 1)
	user := User{ID: 1, PublicID: uuid.NewString(), Username: "test", Email: "test@example.com", Status: StatusActive}
	admin := User{ID: 2, PublicID: uuid.NewString(), Role: RoleAdmin, Status: StatusActive}
	if err = db.Create(&user).Error; err != nil {
		t.Fatal(err)
	}
	row := Feedback{ID: uuid.NewString(), Owner: user.ID, Status: "open"}
	if err = db.Create(&row).Error; err != nil {
		t.Fatal(err)
	}
	for _, pair := range [][2]string{{"review", "reviewing"}, {"resolve", "resolved"}, {"reopen", "open"}} {
		cmd := PlatformCommand{ID: row.ID, Action: pair[0]}
		if ChangePlatform(ctx, db, codec, &user, cmd) == nil {
			t.Fatal("user changed status")
		}
		if err = ChangePlatform(ctx, db, codec, &admin, cmd); err != nil {
			t.Fatal(err)
		}
		data, err := ReadPlatform(ctx, db, codec, &user, false)
		if err != nil || data.Feedback[0].Status != pair[1] {
			t.Fatal(err, pair)
		}
		var log AuditLog
		if err = db.Where("action = ?", "platform."+pair[0]).Take(&log).Error; err != nil || log.DetailJSON == nil || !strings.Contains(*log.DetailJSON, row.ID) {
			t.Fatal("audit missing", err)
		}
	}
	doc := StudyValue{UserID: user.ID, Name: "learning", Data: json.RawMessage(`{"readingPassages":[{"paperId":"p","submitted":true},{"paperId":"p","submitted":true}],"listeningSections":[{"number":1,"submitted":true}]}`)}
	if err = SaveStudy(ctx, db, codec, doc); err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC()
	for i, id := range []uint64{user.ID, user.ID, admin.ID, user.ID} {
		if err = db.Create(&ModelUsage{RequestID: uuid.NewString(), UserID: id, Tokens: 5, Success: i == 0, Model: "private", CreatedAt: now.Add(time.Duration(i) * time.Hour)}).Error; err != nil {
			t.Fatal(err)
		}
	}
	if _, err = PlatformInsights(ctx, db, codec, &user, user.PublicID, now, now.Add(3*time.Hour), 0); !errors.Is(err, ErrClassDenied) {
		t.Fatal(err)
	}
	info, err := PlatformInsights(ctx, db, codec, &admin, user.PublicID, now.Add(-time.Second), now.Add(150*time.Minute), 0)
	if err != nil || info.Calls != 2 || info.Tokens != 10 || info.Failures != 1 || info.Completed["reading"] != 1 || info.Completed["listening"] != 1 || len(info.Usage) != 2 || info.Usage[0].Model != "" {
		t.Fatal(err, info)
	}
}
