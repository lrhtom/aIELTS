package store

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestActivityArchiveIsolation(t *testing.T) {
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
	const input = `{"user_profiles":1,"user_daily_stats":1,"finance_transaction_records":2}
{"collection":"finance_transaction_records","id":1,"owner":7,"payload":{"id":1,"user_id":7,"amount":"-1.09","balance_after":"8.91","currency":"CNY","created_at":"2026-01-01 09:00:00","private_field":"redacted"}}
{"collection":"finance_transaction_records","id":2,"owner":7,"payload":{"id":2,"user_id":7,"amount":1,"balance_after":"12.00","currency":"AT_COIN","created_at":"2026-01-01 09:00:01"}}
{"collection":"user_daily_stats","id":1,"owner":7,"payload":{"id":1,"user_id":7,"date":"2026-01-01","reading_count":4}}
{"collection":"user_profiles","id":7,"owner":7,"payload":{"id":7,"at_balance":12}}
`
	if _, err := ImportLegacy(ctx, db, codec, strings.NewReader(input)); err != nil {
		t.Fatal(err)
	}
	const account = `[{"owner":7,"archivedCash":1,"learning":{"goals":{},"plans":[],"notebooks":[],"markdownNotes":[],"customDecks":[],"dailyStudySeconds":{}},"wallet":{"atBalance":12,"transactions":[{"id":"legacy-2","delta":1,"currency":"AT_COIN"}],"checkins":[],"backpack":[]}}]`
	if _, err := ProjectAccounts(ctx, db, codec, strings.NewReader(account)); err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&LegacyBinding{Owner: 7, UserID: 17}).Error; err != nil {
		t.Fatal(err)
	}
	for _, uid := range []uint64{17, 18} {
		result, err := LoadActivityArchive(ctx, db, codec, uid)
		if err != nil {
			t.Fatal(err)
		}
		if uid == 18 {
			if len(result.Cash)+len(result.Days)+len(result.After) != 0 {
				t.Fatal("wrong user")
			}
			continue
		}
		if len(result.Cash) != 1 || result.Cash[0].Delta != -109 || result.Cash[0].Balance != 891 || result.After["legacy-2"] != 12 || result.Days["2026-01-01"].Reading != 4 {
			t.Fatal("incorrect archive")
		}
		raw, _ := json.Marshal(result)
		if strings.Contains(string(raw), "redacted") || strings.Contains(string(raw), "user_id") {
			t.Fatal("private fields")
		}
	}
	for _, bad := range []string{"1.005", "1e3", "-", "0.0.0", "99999999999"} {
		if _, err := legacyCents(json.Number(bad)); err == nil {
			t.Fatal("invalid precision")
		}
	}
}
