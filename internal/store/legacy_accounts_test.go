package store

import (
	"strings"
	"testing"
)

func TestIELTSProvisionLegacy(t *testing.T) {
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
	codec := testCodec(t, 4)
	const input = `{"user_profiles":1}
{"collection":"user_profiles","id":7,"owner":7,"payload":{"id":7,"username":"learner","nickname":"Old","is_staff":1,"is_active":1,"is_banned":0,"email":"unverified@example.org","at_balance":5000}}
`
	const accounts = `[{"owner":7,"learning":{"goals":{},"plans":[],"notebooks":[],"markdownNotes":[],"customDecks":[],"dailyStudySeconds":{}},"wallet":{"atBalance":5000,"transactions":[],"checkins":[],"backpack":[]}}]`
	if _, err := ImportLegacy(ctx, db, codec, strings.NewReader(input)); err != nil {
		t.Fatal(err)
	}
	if _, err := ProvisionLegacy(ctx, db, codec); err == nil {
		t.Fatal("missing projection")
	}
	if _, err := ProjectAccounts(ctx, db, codec, strings.NewReader(accounts)); err != nil {
		t.Fatal(err)
	}
	existing := User{Username: "learner", Email: "existing@example.org", Role: RoleUser, Status: StatusActive}
	if err := db.Create(&existing).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := ProvisionLegacy(ctx, db, codec); err == nil {
		t.Fatal("adopted same-name account")
	}
	if err := db.Model(&existing).Update("username", "other").Error; err != nil {
		t.Fatal(err)
	}
	for _, want := range []int{1, 0} {
		if n, err := ProvisionLegacy(ctx, db, codec); err != nil || n != want {
			t.Fatalf("provision %d: %v", n, err)
		}
	}
	u, err := NewUserStore(db).ByUsername(ctx, "learner")
	if err != nil || u.ID == existing.ID || u.Role != RoleUser || u.ContactEmail() != "" || u.PasswordHash != nil || u.DisplayName != "Old" {
		t.Fatal("unexpected identity")
	}
	w, err := AccountWallet(ctx, db, codec, u.ID, nil)
	if err != nil || w.Balance != 5000 {
		t.Fatal("wrong wallet")
	}
	if err := ActivateLegacy(ctx, db, "other", "placeholder"); err == nil {
		t.Fatal("activated existing account")
	}
	if err := ActivateLegacy(ctx, db, "learner", "placeholder"); err != nil {
		t.Fatal(err)
	}
	if err := ActivateLegacy(ctx, db, "learner", "other"); err == nil {
		t.Fatal("reset active password")
	}
}
