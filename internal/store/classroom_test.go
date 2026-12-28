package store

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestClassIsolationAndPublication(t *testing.T) {
	db, err := Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	pool, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	ctx := t.Context()
	if err := AutoMigrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	users := make([]User, 5)
	for i := range users {
		users[i] = User{ID: uint64(i + 1), PublicID: uuid.NewString(), Status: StatusActive}
		if i < 2 {
			if err := db.Create(&Instructor{UserID: users[i].ID}).Error; err != nil {
				t.Fatal(err)
			}
		}
	}
	change := func(i int, in ClassCommand, want bool) {
		t.Helper()
		err := ChangeClass(ctx, db, &users[i], in)
		if (err == nil) != want {
			t.Fatalf("user %d action %s: %v", i, in.Action, err)
		}
	}
	read := func(i int) []Classroom {
		t.Helper()
		data, err := Classes(ctx, db, &users[i], i < 2)
		if err != nil {
			t.Fatal(err)
		}
		return data
	}
	change(2, ClassCommand{Action: "create", Name: "forbidden"}, false)
	for i := 0; i < 2; i++ {
		change(i, ClassCommand{Action: "create", Name: "Writing"}, true)
		room := read(i)[0]
		for _, j := range []int{2, 3 + i} {
			change(j, ClassCommand{Action: "join", Code: room.InviteCode}, true)
		}
		change(i, ClassCommand{Action: "resource", ClassID: room.ID, Name: "Practice", Skill: "writing", Rubric: "private rubric"}, true)
		change(i, ClassCommand{Action: "assign", ClassID: room.ID, Name: "Essay", ResourceID: read(i)[0].Resources[0].ID, MaxAttempts: 2, DueAt: time.Now().Add(time.Hour).UnixMilli()}, true)
	}
	if len(read(2)) != 2 || len(read(3)) != 1 || len(read(4)) != 1 {
		t.Fatal("incorrect enrollment")
	}
	room := read(0)[0]
	task := room.Assignments[0]
	input := ClassCommand{Action: "submit", ClassID: room.ID, AssignmentID: task.ID, AttemptNo: 1, Content: "Essay by student"}
	change(4, input, false)
	change(2, input, true)
	change(2, input, true)
	input.Content = "Conflicting answer"
	change(2, input, false)
	submissions := read(0)[0].Assignments[0].Submissions
	if len(submissions) != 1 {
		t.Fatal("duplicate submission")
	}
	score := 7.5
	grade := ClassCommand{Action: "draft", ClassID: room.ID, AssignmentID: task.ID, SubmissionID: submissions[0].ID, Score: &score, Comment: "private draft"}
	change(1, grade, false)
	change(0, grade, true)
	for _, i := range []int{2, 3} {
		rooms := read(i)
		for _, r := range rooms {
			if len(r.Resources) != 0 || r.InviteCode != "" || len(r.Members) != 1 {
				t.Fatal("class data leaked")
			}
			for _, a := range r.Assignments {
				for _, sub := range a.Submissions {
					if i != 2 || sub.ScoreDraft != nil || sub.AIDraftFeedback != "" || sub.PublishedScore != nil || sub.CommentDraft != "" {
						t.Fatal("draft disclosure")
					}
				}
			}
		}
	}
	grade.Action = "grade"
	grade.Comment = "Well done"
	change(0, grade, true)
	change(0, grade, false)
	if got := read(0)[0].Assignments[0].Submissions[0].PublishedScore; got == nil || *got != score {
		t.Fatal("grade missing")
	}
	events, err := ReadEvents(ctx, db, &users[2], 0)
	if err != nil || len(events) != 2 {
		t.Fatalf("event count %d: %v", len(events), err)
	}
	for range 2 {
		if err := RecordReceipt(ctx, db, events[0].EventID); err != nil {
			t.Fatal(err)
		}
	}
	var receiptCount int64
	if err := db.Model(&ClassReceipt{}).Count(&receiptCount).Error; err != nil || receiptCount != 1 {
		t.Fatal("receipt was not idempotent")
	}
	if later, err := ReadEvents(ctx, db, &users[2], events[0].ID); err != nil || len(later) != 1 {
		t.Fatal("event replay")
	}
	change(0, ClassCommand{Action: "remove", ClassID: room.ID, MemberID: users[2].PublicID}, true)
	if later, err := ReadEvents(ctx, db, &users[2], 0); err != nil || len(later) != 0 {
		t.Fatal("removed student sees events")
	}
	if len(read(2)) != 1 {
		t.Fatal("removal not applied")
	}
	change(2, input, false)
}

func TestStudyOptimisticLock(t *testing.T) {
	db, err := Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	pool, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	ctx := t.Context()
	if err := AutoMigrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	codec := testCodec(t, 5)
	value := StudyValue{UserID: 1, Name: "learning", Data: json.RawMessage(`{"notes":[]}`)}
	for range 2 {
		if err := SaveStudy(ctx, db, codec, value); err != nil {
			t.Fatal(err)
		}
		if err := SaveStudy(ctx, db, codec, value); err != ErrVersionConflict {
			t.Fatalf("stale write: %v", err)
		}
		value.Revision++
	}
	for _, u := range []uint64{1, 2} {
		row, err := LoadStudy(ctx, db, codec, u, "learning")
		if err != nil || u == 1 && row.Revision != 2 || u == 2 && row.Data != nil {
			t.Fatal("wrong revision or owner")
		}
	}
}
