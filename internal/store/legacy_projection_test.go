package store

import (
	"github.com/google/uuid"
	"strings"
	"testing"
)

func TestIELTSBindingPreservesData(t *testing.T) {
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
	const input = `{"user_profiles":1,"ai_questions":1,"user_shortcuts":1,"api_surveyresponse":1}
{"collection":"ai_questions","id":1,"owner":7,"payload":{"id":1,"user_id":7,"title":"Practice","content_json":"{\"prompt\":\"Task\",\"apiKey\":\"hidden\"}"}}
{"collection":"api_surveyresponse","id":2,"owner":7,"payload":{"id":2,"user_id":7,"q_all_skills":4,"other_comments":"Private","created_at":"2025-12-10 13:45:10.221000"}}
{"collection":"user_profiles","id":7,"owner":7,"payload":{"id":7,"at_balance":5000}}
{"collection":"user_shortcuts","id":4,"owner":7,"payload":{"id":4,"user_id":7,"title":"Tasks","url":"/tasks"}}
`
	const accounts = `[{"owner":7,"learning":{"goals":{},"plans":[],"notebooks":[],"markdownNotes":[],"customDecks":[],"dailyStudySeconds":{}},"wallet":{"atBalance":5000,"transactions":[],"checkins":[],"backpack":[]}}]`
	if _, err := ImportLegacy(ctx, db, codec, strings.NewReader(input)); err != nil {
		t.Fatal(err)
	}
	if _, err := ProjectAccounts(ctx, db, codec, strings.NewReader(strings.Replace(accounts, "5000", "6000", 1))); err == nil {
		t.Fatal("wrong balance accepted")
	}
	for range 2 {
		if n, err := ProjectAccounts(ctx, db, codec, strings.NewReader(accounts)); n != 1 || err != nil {
			t.Fatalf("projection: %d %v", n, err)
		}
	}
	dest := User{ID: 21, PublicID: uuid.NewString(), Username: "test", Email: "test@example.org", Status: StatusActive}
	if err := db.Create(&dest).Error; err != nil {
		t.Fatal(err)
	}
	conflict := User{ID: 22, PublicID: uuid.NewString(), Username: "other", Email: "other@example.org", Status: StatusActive}
	if err := db.Create(&conflict).Error; err != nil {
		t.Fatal(err)
	}
	if err := SaveStudy(ctx, db, codec, StudyValue{UserID: conflict.ID, Name: "learning", Data: []byte(`{"notes":["keep"]}`)}); err != nil {
		t.Fatal(err)
	}
	if err := BindLegacy(ctx, db, codec, 7, conflict.PublicID); err == nil {
		t.Fatal("overwrote existing data")
	}
	if err := BindLegacy(ctx, db, codec, 7, dest.PublicID); err != nil {
		t.Fatal(err)
	}
	for _, u := range []*User{&dest, &conflict} {
		view, err := ReadPlatform(ctx, db, codec, u, false)
		if err != nil {
			t.Fatal(err)
		}
		if u == &dest {
			if len(view.Surveys) != 1 || view.Surveys[0].Ratings["allSkills"] != 4 || view.Surveys[0].CreatedAt == 0 {
				t.Fatal("missing survey for bound account")
			}
		} else if len(view.Surveys) != 0 {
			t.Fatal("survey visible to another account")
		}
	}
	old, err := LoadStudy(ctx, db, codec, conflict.ID, "learning")
	if err != nil || !strings.Contains(string(old.Data), "keep") {
		t.Fatal("lost other user's work")
	}
	current, err := LoadStudy(ctx, db, codec, dest.ID, "learning")
	if err != nil || !strings.Contains(string(current.Data), "/tasks") {
		t.Fatal("shortcut not migrated")
	}
	w, err := AccountWallet(ctx, db, codec, dest.ID, nil)
	if err != nil || w.Balance != 5000 {
		t.Fatal("wrong wallet")
	}
	questions, err := LoadLegacyQuestions(ctx, db, codec, dest.ID, 1)
	if err != nil || len(questions) != 1 {
		t.Fatal("missing practice history")
	}
	content := questions[0].Content.(map[string]any)
	if content["prompt"] != "Task" || content["apiKey"] != nil {
		t.Fatal("unsafe history data")
	}
	if _, err := LoadLegacyQuestions(ctx, db, codec, conflict.ID, 1); err == nil {
		t.Fatal("wrong owner")
	}
}
