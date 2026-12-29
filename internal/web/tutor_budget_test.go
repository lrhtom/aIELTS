package web

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/lrhtom/aIELTS_backend/internal/ielts"
	"github.com/lrhtom/aIELTS_backend/internal/store"
)

func TestTutorBudgetAtomicAdmission(t *testing.T) {
	s, db, uid, _, _ := newNotesServer(t)
	s.secrets = mustCodec(t)
	ctx := t.Context()
	calls := make([]tutorCall, 7)
	for i := range calls {
		calls[i] = tutorCall{uuid.NewString(), 1000}
	}
	read := func() []tutorReservation {
		t.Helper()
		doc, err := store.LoadStudy(ctx, db, s.secrets, uid, "tutor-budget")
		var rows []tutorReservation
		if err != nil || doc.Revision > 0 && json.Unmarshal(doc.Data, &rows) != nil {
			t.Fatal("invalid usage", err)
		}
		return rows
	}
	t.Setenv("AIELTS_TUTOR_DAILY_TOKENS", "35000")
	if _, err := s.reserveTutorBatch(ctx, uid, calls, minimumExamOutput); !errors.Is(err, errTutorQuota) || len(read()) != 0 {
		t.Fatal("partial reservation", err)
	}
	t.Setenv("AIELTS_TUTOR_DAILY_TOKENS", "350000")
	grant, err := s.reserveTutorBatch(ctx, uid, calls, minimumExamOutput)
	if err != nil || grant.output != 49000 || len(read()) != 7 {
		t.Fatal("incorrect share", grant.output, err)
	}
	if _, err = s.reserveTutorBatch(ctx, uid, calls, minimumExamOutput); !errors.Is(err, errTutorDenied) {
		t.Fatal("duplicate admitted", err)
	}
	if _, err = s.reserveTutorFor(ctx, uid, uuid.NewString(), 1000); !errors.Is(err, errTutorQuota) {
		t.Fatal("spent an active reservation", err)
	}
	grant.settle([]int64{42, 0, 50, 50, 50, 50, 50})
	rows := read()
	if len(rows) != 7 || rows[0].Tokens != 42 || rows[1].Tokens != 50000 || rows[6].Tokens != 50 {
		t.Fatal("incorrect settlement")
	}
	for _, tc := range []struct {
		count int
		age   int64
		want  error
	}{
		{24, 0, errTutorRate}, {494, 90, errTutorRequests},
	} {
		err = s.editTutorBudget(ctx, uid, func([]tutorReservation) ([]tutorReservation, error) {
			rows := make([]tutorReservation, tc.count)
			for i := range rows {
				rows[i] = tutorReservation{uuid.NewString(), time.Now().Unix() - tc.age, 1}
			}
			return rows, nil
		})
		if err != nil {
			t.Fatal(err)
		}
		if _, err = s.reserveTutorBatch(ctx, uid, calls, minimumExamOutput); !errors.Is(err, tc.want) || len(read()) != tc.count {
			t.Fatal("request limit not atomic", err)
		}
	}
}

func TestTutorMockResumeWithPartialDailyBudget(t *testing.T) {
	s, db, uid, cookies, csrf := newNotesServer(t)
	s.secrets = mustCodec(t)
	ctx := t.Context()
	var calls, limited atomic.Int32
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		var body struct {
			Messages []ielts.Message
			Limit    int `json:"max_tokens"`
		}
		var input ielts.WorkflowInput
		if json.NewDecoder(r.Body).Decode(&body) != nil || len(body.Messages) != 2 || json.Unmarshal([]byte(body.Messages[1].Content), &input) != nil {
			t.Error("bad call")
			return
		}
		if body.Limit < minimumExamOutput || body.Limit > ielts.MaxGenerationTokens {
			t.Error("invalid output ceiling")
		}
		var output any
		switch input.Skill {
		case "listening", "reading":
			if body.Limit <= 539115/7 {
				limited.Add(1)
			}
			count := 10
			if input.Skill == "reading" {
				count = 13
				if input.Config["passageNum"] == float64(3) {
					count++
				}
			}
			questions := make([]ielts.PaperQuestion, count)
			for i := range questions {
				questions[i] = ielts.PaperQuestion{Type: "short_answer", Prompt: "Why?", Answer: "Test", Explanation: "Evidence"}
			}
			part := map[string]any{"title": "Practice", "transcript": "Test", "paragraphs": []any{map[string]string{"key": "A", "text": "Text"}}, "questions": questions}
			output = map[string]any{"parts": []any{part}}
		case "writing":
			output = map[string]any{"prompt": "Describe these data.", "table": [][]string{{"Year", "Trips"}, {"2020", "15"}}}
		case "speaking":
			questions := make([]ielts.OralQuestion, int(input.Config["questionCount"].(float64)))
			for i := range questions {
				questions[i] = ielts.OralQuestion{Topic: "Test", Question: "Why?"}
			}
			output = map[string]any{"questions": questions}
		default:
			t.Error("unexpected skill")
		}
		data, _ := json.Marshal(output)
		fmt.Fprintf(w, `{"choices":[{"message":{"content":%q}}],"usage":{"total_tokens":5000}}`, data)
	}))
	defer provider.Close()
	t.Setenv("AIELTS_LOCAL_AI", "1")
	t.Setenv("AIELTS_MODEL_URL", provider.URL)
	t.Setenv("AIELTS_MODEL_KEY", "")
	t.Setenv("AIELTS_MODEL_NAME", "fixture")
	t.Setenv("AIELTS_TUTOR_DAILY_TOKENS", "20000")
	var sess store.Session
	if err := db.First(&sess, "user_id=?", uid).Error; err != nil {
		t.Fatal(err)
	}
	box, reason := s.planBackground(ctx, uid, sess.ID, uuid.NewString(), uuid.NewString(), "one mock exam", "official", ielts.ConfiguredModel())
	if box == nil {
		t.Fatal(reason)
	}
	setupMockSets(box, 1)
	if err := store.WriteTutorMailbox(ctx, db, s.secrets, box, time.Now().UnixMilli()); err != nil {
		t.Fatal(err)
	}
	step := func() store.TutorMailbox {
		t.Helper()
		var row store.TutorQueue
		if err := db.First(&row, "user_id=?", uid).Error; err != nil {
			t.Fatal(err)
		}
		s.runTutorCheckpoint(ctx, row)
		fresh, err := store.ReadTutorMailbox(ctx, db, s.secrets, uid)
		if err != nil {
			t.Fatal(err)
		}
		return fresh
	}
	failed := step()
	if failed.Current.Problem != "quota" || calls.Load() != 0 {
		t.Fatal("dispatched without budget", failed.Current.Problem)
	}
	t.Setenv("AIELTS_TUTOR_DAILY_TOKENS", "539115")
	command := fmt.Sprintf(`{"account":%q,"action":"resume","model":"official","modelRevision":0,"id":%q,"revision":%d}`, userPublicID(t, db, uid), failed.Current.ID, failed.Revision)
	req := httptest.NewRequest(http.MethodPost, "/api/v1/agent/tasks", strings.NewReader(command))
	req.RemoteAddr = "127.0.0.1:1235"
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-CSRF-Token", csrf)
	for _, c := range cookies {
		req.AddCookie(c)
	}
	rec := httptest.NewRecorder()
	s.Handler().ServeHTTP(rec, req)
	if rec.Code != 200 {
		t.Fatal("could not resume", rec.Code)
	}
	for range 8 {
		current := step().Current
		t.Logf("completed=%d status=%s requests=%d", len(current.Outputs), current.Status, calls.Load())
		if current.Problem != "" || current.Retries != 0 {
			t.Fatal("unexpected failure", current.Problem)
		}
		if current.Status == "completed" {
			if len(current.Outputs) != 8 || current.SavedSets != 1 || calls.Load() != 12 || limited.Load() != 7 {
				t.Fatal("incorrect mock execution", calls.Load(), limited.Load())
			}
			doc, err := store.LoadStudy(ctx, db, s.secrets, uid, "tutor-budget")
			var rows []tutorReservation
			if err != nil || json.Unmarshal(doc.Data, &rows) != nil || len(rows) != 12 {
				t.Fatal("unexpected charge count", err)
			}
			for _, row := range rows {
				if row.Tokens != 5000 {
					t.Fatal("unsettled call")
				}
			}
			return
		}
	}
	t.Fatal("mock did not finish")
}
