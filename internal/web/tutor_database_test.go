package web

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/lrhtom/aIELTS_backend/internal/ielts"
	"github.com/lrhtom/aIELTS_backend/internal/store"
)

func TestTutorDatabaseAtomicOwnerScopedEdits(t *testing.T) {
	s, db, uid, _, _ := newNotesServer(t)
	s.secrets = mustCodec(t)
	other, _, _ := createUserAndLogin(t, s, db, "learner2")
	active := true
	d := tutorDatabase{s, uid, uuid.NewString(), uuid.NewString(), func() bool { return active }}
	ctx := t.Context()
	initial := []byte(`{"tasks":[{"text":"original","done":false,"private":"hidden","version":9007199254740993}],"goals":{"target":7}}`)
	if err := store.SaveStudy(ctx, db, s.secrets, store.StudyValue{UserID: uid, Name: "learning", Data: initial}); err != nil {
		t.Fatal(err)
	}
	batch := func(edits ...learningEdit) ielts.TutorReply {
		data, _ := json.Marshal(edits)
		return ielts.TutorReply{Action: ielts.TutorApproval, Operation: "batch", Text: string(data)}
	}
	first := learningEdit{"study.save_note", "vocab"}
	if err := d.apply(ctx, batch(first, learningEdit{"study.update_todo", "missing | done"})); err == nil {
		t.Fatal("missing target accepted")
	}
	load := func() store.StudyValue {
		doc, e := store.LoadStudy(ctx, db, s.secrets, uid, "learning")
		if e != nil {
			t.Fatal(e)
		}
		return doc
	}
	if load().Revision != 1 {
		t.Fatal("partial transaction")
	}
	change := batch(first, learningEdit{"study.update_todo", "original | done"}, learningEdit{"study.draft_plan", "Food\nApple | fruit"}, learningEdit{"study.create_flashcards", "fruit | 水果"})
	for range 2 {
		if err := d.apply(ctx, change); err != nil {
			t.Fatal(err)
		}
	}
	doc := load()
	if doc.Revision != 2 || !strings.Contains(string(doc.Data), "9007199254740993") {
		t.Fatal("duplicate write or data loss")
	}
	q := ielts.TutorReply{Action: ielts.TutorPanel, Operation: "get_todos"}
	rows, e := d.lookup(ctx, q)
	if e != nil || len(rows.Rows) != 1 || rows.Rows[0] != "✓ original" {
		t.Fatal("invalid projection", rows, e)
	}
	if err := d.apply(ctx, batch(first, learningEdit{"study.atBalance", "999"})); !errors.Is(err, errTutorDenied) {
		t.Fatal("wallet write allowed")
	}
	foreign := d
	foreign.owner = other
	rows, e = foreign.lookup(ctx, q)
	if e != nil || len(rows.Rows) != 0 {
		t.Fatal("cross account read")
	}
	active = false
	if _, err := d.lookup(ctx, q); !errors.Is(err, errTutorDenied) {
		t.Fatal("inactive owner")
	}
	if err := d.apply(ctx, change); !errors.Is(err, errTutorDenied) {
		t.Fatal("inactive mutation")
	}
}

func TestTutorDatabasePolicy(t *testing.T) {
	edits := []learningEdit{
		{"study.schedule_review", "2027-01-01 | vocabulary"},
		{"study.draft_plan", "IELTS\nApple | fruit"},
		{"study.update_study_plan", "IELTS | 25"},
		{"study.add_vocabulary", "apple | fruit\nAPPLE | fruit"},
		{"study.add_to_mistakes", "verb | do"},
		{"study.save_memory", "short answers"},
	}
	raw, err := editLearning(nil, edits, false, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	var doc struct {
		Plans                             []struct{ DailyCount int }
		Words, Tasks, Notebooks, Memories []any
	}
	if json.Unmarshal(raw, &doc) != nil || len(doc.Plans) != 1 || doc.Plans[0].DailyCount != 25 || len(doc.Words) != 1 || len(doc.Tasks) != 1 || len(doc.Notebooks) != 1 || len(doc.Memories) != 1 {
		t.Fatal("invalid document")
	}
	for _, bad := range []learningEdit{{"study.schedule_review", "2027-02-30 | test"}, {"study.update_study_plan", "IELTS | 201"}, {"study.draft_plan", "IELTS\nother | word"}} {
		if _, err := editLearning(raw, []learningEdit{bad}, false, time.Now()); err == nil {
			t.Fatal(bad)
		}
	}
}
