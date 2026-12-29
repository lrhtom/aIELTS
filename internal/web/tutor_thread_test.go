package web

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/lrhtom/aIELTS_backend/internal/store"
)

func TestTutorThreadLease(t *testing.T) {
	s, db, uid, _, _ := newNotesServer(t)
	s.secrets = mustCodec(t)
	thread := uuid.NewString()
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	release, err := s.holdTutorThread(ctx, uid, thread, cancel)
	if err != nil {
		t.Fatal(err)
	}
	defer release()
	if _, err = s.holdTutorThread(ctx, uid, thread, cancel); !errors.Is(err, errTutorThreadBusy) {
		t.Fatal("second tab accepted", err)
	}
	other, err := s.holdTutorThread(ctx, uid, uuid.NewString(), cancel)
	if err != nil {
		t.Fatal(err)
	}
	other()
	release()
	again, err := s.holdTutorThread(ctx, uid, thread, cancel)
	if err != nil {
		t.Fatal("completed turn remained locked", err)
	}
	defer again()
	release()
	if _, err = s.holdTutorThread(ctx, uid, thread, cancel); !errors.Is(err, errTutorThreadBusy) {
		t.Fatal("stale release cleared new lease")
	}
	box := store.TutorMailbox{UserID: uid, Current: &store.TutorTask{Thread: thread, ID: uuid.NewString()}}
	for _, state := range []string{"queued", "running", "paused", "completed", "failed", "cancelled"} {
		box.Current.Status = state
		if err = store.WriteTutorMailbox(ctx, db, s.secrets, &box, 0); err != nil {
			t.Fatal(err)
		}
		blocked := state == "queued" || state == "running" || state == "paused"
		err = s.checkTutorThread(ctx, uid, thread, 0)
		if blocked != errors.Is(err, errTutorThreadBusy) {
			t.Fatal(state, err)
		}
	}
}

func TestTutorMockPlan(t *testing.T) {
	for input, n := range map[string]int{
		"你帮我创建5套题 听说读写+模拟考试":         5,
		"请帮我生成五套模考":                  5,
		"Please create 3 mock exams": 3,
		"不要生成5套题 听说读写":               0,
		"创建11套完整模考":                  0,
		"查看5套模考的成绩":                  0,
		"帮我创建5套阅读题":                  0,
		"创建2套听力和3套模拟考试":              0,
	} {
		if got := requestedMockSets(input); got != n {
			t.Fatalf("count %d for %q", got, input)
		}
	}
	box := store.TutorMailbox{Current: &store.TutorTask{}}
	setupMockSets(&box, 5)
	if len(box.Current.Steps) != 40 || !strings.Contains(mockProposal(5).Text, "35 次生成") {
		t.Fatal("incorrect batch")
	}
	if _, err := assembleTutorMock(nil, 0, 0); err == nil {
		t.Fatal("empty mock was published")
	}
	box.MockParts = []json.RawMessage{json.RawMessage(`{"prompt":"private exam"}`)}
	data, _ := json.Marshal(box.Current)
	if strings.Contains(string(data), "private exam") {
		t.Fatal("progress exposed full exam")
	}
	box.Current.Updated = time.Now().UnixMilli()
	if scheduleTutorStep(box.Current, "rate") <= box.Current.Updated || box.Current.Retries != 0 {
		t.Fatal("rate waiting counted as attempt")
	}
}
