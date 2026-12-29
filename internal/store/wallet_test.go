package store

import (
	"github.com/google/uuid"
	"testing"
	"time"
)

func TestIELTSWallet(t *testing.T) {
	now := time.Date(2026, 4, 30, 9, 0, 0, 0, time.UTC)
	if checkinBonus(210) != 41000 || checkinBonus(1000) != 10101000 {
		t.Fatal("stacking")
	}
	w := Wallet{Balance: 10000}
	for i := 29; i >= 0; i-- {
		day := now.AddDate(0, 0, -i)
		cmd := WalletCommand{Action: "checkin", Date: day.Format(time.DateOnly)}
		for n := range 2 {
			if changed, err := w.apply(cmd, day); err != nil || changed != (n == 0) {
				t.Fatalf("checkin %d: %v", n, err)
			}
		}
	}
	if w.Balance != 110000 || w.makeupCards().Count != 1 || len(w.Transactions) != 30 {
		t.Fatalf("incorrect bonus: %d", w.Balance)
	}
	cmd := WalletCommand{Action: "store", Key: uuid.NewString()}
	cmd.Items = append(cmd.Items, struct {
		ID       string `json:"productId"`
		Quantity int    `json:"quantity"`
	}{"store-5", 2})
	for n := range 2 {
		if changed, err := w.apply(cmd, now); err != nil || changed != (n == 0) {
			t.Fatal("duplicate purchase")
		}
	}
	if w.Transactions[0].BalanceAfter == nil || *w.Transactions[0].BalanceAfter != 90000 || *w.Transactions[1].BalanceAfter != 110000 {
		t.Fatal("incorrect balance snapshot")
	}
	if w.Balance != 90000 || w.makeupCards().Count != 3 {
		t.Fatal("purchase totals")
	}
	if _, err := w.apply(WalletCommand{Action: "makeup", Date: "2026-04-01"}, now); err == nil {
		t.Fatal("makeup out of range")
	}
}
func TestIELTSPlatform(t *testing.T) {
	ctx := t.Context()
	db, err := Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	pool, _ := db.DB()
	defer pool.Close()
	if err := AutoMigrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	codec := testCodec(t, 1)
	student := User{ID: 1, PublicID: uuid.NewString(), Status: StatusActive, Username: "learner", Email: "learner@example.org"}
	admin := User{ID: 2, PublicID: uuid.NewString(), Status: StatusActive, Role: RoleAdmin}
	if err := db.Create(&student).Error; err != nil {
		t.Fatal(err)
	}
	if err := ChangePlatform(ctx, db, codec, &student, PlatformCommand{Action: "feedback", Category: "feature", Content: "test"}); err != nil {
		t.Fatal(err)
	}
	cmd := PlatformCommand{Action: "credit", Amount: 1000, Key: uuid.NewString(), ID: student.PublicID, Reason: "test"}
	if ChangePlatform(ctx, db, codec, &student, cmd) == nil {
		t.Fatal("unauthorized credit")
	}
	for range 2 {
		if err := ChangePlatform(ctx, db, codec, &admin, cmd); err != nil {
			t.Fatal(err)
		}
	}
	data, err := ReadPlatform(ctx, db, codec, &admin, true)
	if err != nil || len(data.Feedback) != 1 || len(data.Surveys) != 0 || data.Balances[student.PublicID] != 11000 {
		t.Fatalf("report or idempotency failure: %v", err)
	}
	remove := PlatformCommand{Action: "delete_feedback", ID: data.Feedback[0].ID}
	if ChangePlatform(ctx, db, codec, &student, remove) == nil {
		t.Fatal("student removed a feedback record")
	}
	if err := ChangePlatform(ctx, db, codec, &admin, remove); err != nil {
		t.Fatal(err)
	}
	cmd.Key = uuid.NewString()
	cmd.Amount = -12000
	for range 2 {
		if err := ChangePlatform(ctx, db, codec, &admin, cmd); err != nil {
			t.Fatal(err)
		}
	}
	wallet, err := AccountWallet(ctx, db, codec, student.ID, nil)
	if err != nil || wallet.Balance != 0 || wallet.Transactions[0].Delta != -11000 {
		t.Fatal("adjustment did not record actual balance change")
	}
	data, err = ReadPlatform(ctx, db, codec, &student, false)
	if err != nil || len(data.Feedback) != 0 {
		t.Fatal("incorrect feedback visibility")
	}
}
