package web

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/lrhtom/aIELTS_backend/internal/ielts"
	"github.com/lrhtom/aIELTS_backend/internal/store"
)

// Each learner has unique material. The provider checks every previous output
// and deliberately truncates the first attempt at the sixth deliverable.
func TestTutorLongConcurrentCheckpoints(t *testing.T) {
	s, db, _, _, _ := newNotesServer(t)
	s.secrets = mustCodec(t)
	ctx := t.Context()
	const accounts = 6
	const steps = 10
	const workers = 4
	var calls atomic.Int32
	var retries [accounts]atomic.Bool
	goals := make(map[string]int)
	for i := range accounts {
		goals[fmt.Sprintf("Course for learner %d", i)] = i
	}
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		w.Header().Set("Content-Type", "application/json")
		var request struct{ Messages []ielts.Message }
		var task ielts.TaskCheckpoint
		if json.NewDecoder(r.Body).Decode(&request) != nil || len(request.Messages) != 2 || json.Unmarshal([]byte(request.Messages[1].Content), &task) != nil {
			t.Error("invalid checkpoint request")
			w.WriteHeader(400)
			return
		}
		account, ok := goals[task.Goal]
		if !ok {
			t.Error("unexpected owner")
			w.WriteHeader(400)
			return
		}
		finish := "stop"
		answer := ""
		completed := len(task.Completed)
		for i, part := range task.Completed {
			if part != fmt.Sprintf("Lesson %d for %s", i, task.Goal) {
				t.Error("mixed or reordered learner work")
			}
		}
		switch {
		case len(task.Steps) == 0:
			plan := make([]string, steps)
			for i := range steps {
				plan[i] = fmt.Sprintf("Stage %d", i)
			}
			data, _ := json.Marshal(map[string]any{"steps": plan})
			answer = string(data)
		case completed < steps:
			if task.Next != fmt.Sprintf("Stage %d", completed) {
				t.Error("wrong next step")
			}
			if completed == 5 && retries[account].CompareAndSwap(false, true) {
				finish = "length"
				answer = "incomplete"
			} else {
				answer = fmt.Sprintf("Lesson %d for %s", completed, task.Goal)
			}
		default:
			answer = "Completed " + task.Goal
		}
		fmt.Fprintf(w, "{\"choices\":[{\"finish_reason\":%q,\"message\":{\"content\":%q}}],\"usage\":{\"total_tokens\":51}}", finish, answer)
	}))
	defer provider.Close()
	t.Setenv("AIELTS_LOCAL_AI", "1")
	t.Setenv("AIELTS_MODEL_NAME", "fixture")
	t.Setenv("AIELTS_MODEL_URL", provider.URL)
	t.Setenv("AIELTS_MODEL_KEY", "")
	t.Setenv("AIELTS_MODEL_ALTERNATIVES", "")
	t.Setenv("AIELTS_TUTOR_DAILY_TOKENS", "1000000")
	type learner struct {
		id           uint64
		thread, goal string
		cookies      []*http.Cookie
	}
	var users [accounts]learner
	for goal, i := range goals {
		uid, cookies, _ := createUserAndLogin(t, s, db, fmt.Sprintf("student%d", i))
		var sess store.Session
		if err := db.First(&sess, "user_id = ?", uid).Error; err != nil {
			t.Fatal(err)
		}
		thread := uuid.NewString()
		users[i] = learner{uid, thread, goal, cookies}
		box, _ := s.planBackground(ctx, uid, sess.ID, thread, uuid.NewString(), goal, "official", ielts.ConfiguredModel())
		if box == nil {
			t.Fatal("enqueue rejected")
		}
		if err := store.WriteTutorMailbox(ctx, db, s.secrets, box, time.Now().UnixMilli()); err != nil {
			t.Fatal(err)
		}
		history := ielts.TutorWindow{Messages: []ielts.Message{{Role: "user", Content: goal}, {Role: "assistant", Content: queuedReply}}}
		raw, _ := json.Marshal(history)
		if err := store.SaveStudy(ctx, db, s.secrets, store.StudyValue{UserID: uid, Name: "tutor:" + thread, Data: raw}); err != nil {
			t.Fatal(err)
		}
	}
	// Advance the scheduler without sleeping. All replicas see the same revision.
	for checkpoint := range steps + 3 {
		var rows []store.TutorQueue
		if err := db.Find(&rows).Error; err != nil || len(rows) != accounts {
			t.Fatal("read scheduled tasks", err)
		}
		tutorBurst(workers*accounts, func(i int) { s.runTutorCheckpoint(ctx, rows[i%accounts]) })
		if got := int(calls.Load()); got != (checkpoint+1)*accounts {
			t.Fatalf("checkpoint %d: provider calls=%d", checkpoint, got)
		}
		if checkpoint == 6 {
			for _, u := range users {
				box, err := store.ReadTutorMailbox(ctx, db, s.secrets, u.id)
				if err != nil || box.Current == nil || box.Current.Retries != 1 || len(box.Current.Outputs) != 5 || box.Current.Status != "queued" {
					t.Fatal("bad retry checkpoint", err)
				}
			}
		}
	}
	for _, u := range users {
		box, err := store.ReadTutorMailbox(ctx, db, s.secrets, u.id)
		if err != nil || box.Current == nil || box.Current.Status != "completed" || len(box.Current.Outputs) != steps || box.Current.Result != "Completed "+u.goal || box.TokenBinding != "" || box.Session != "" {
			t.Fatal("incomplete task or stale session binding", err)
		}
		doc, err := store.LoadStudy(ctx, db, s.secrets, u.id, "tutor:"+u.thread)
		var history ielts.TutorWindow
		if err != nil || history.Load(doc.Data) != nil || len(history.Messages) != 2 || history.Messages[1].Content != box.Current.Result {
			t.Fatal("thread result missing", err)
		}
		usage, err := store.LoadStudy(ctx, db, s.secrets, u.id, "tutor-budget")
		var charges []tutorReservation
		if err != nil || json.Unmarshal(usage.Data, &charges) != nil || len(charges) != steps+3 {
			t.Fatal("wrong reservation count", err)
		}
	}
	t.Logf("accounts=%d steps=%d competing_claims=%d provider_calls=%d resumed=%d", accounts, steps, workers*accounts*(steps+3), calls.Load(), accounts)
	server := httptest.NewServer(s.Handler())
	defer server.Close()
	client := server.Client()
	client.Timeout = 20 * time.Second
	for _, count := range []int{16, 64, 128} {
		var failures atomic.Int32
		elapsed := make([]time.Duration, count)
		started := time.Now()
		tutorBurst(count, func(i int) {
			before := time.Now()
			defer func() { elapsed[i] = time.Since(before) }()
			u := users[i%accounts]
			req, err := http.NewRequestWithContext(ctx, http.MethodGet, server.URL+"/api/v1/agent/tasks", nil)
			if err != nil {
				failures.Add(1)
				return
			}
			for _, cookie := range u.cookies {
				req.AddCookie(cookie)
			}
			res, err := client.Do(req)
			if err != nil {
				failures.Add(1)
				return
			}
			defer res.Body.Close()
			var reply struct {
				Task   store.TutorTask
				Recent []store.TutorTask
			}
			if res.StatusCode != http.StatusOK || json.NewDecoder(res.Body).Decode(&reply) != nil || reply.Task.Thread != u.thread || reply.Task.Result != "Completed "+u.goal || len(reply.Recent) != 0 || !strings.Contains(res.Header.Get("Cache-Control"), "no-store") {
				failures.Add(1)
			}
		})
		slices.Sort(elapsed)
		t.Logf("http_concurrency=%d failures=%d p50_ms=%d p95_ms=%d max_ms=%d wall_ms=%d", count, failures.Load(), elapsed[(count-1)/2].Milliseconds(), elapsed[(95*count+99)/100-1].Milliseconds(), elapsed[count-1].Milliseconds(), time.Since(started).Milliseconds())
		if failures.Load() != 0 {
			t.Fatal("failed or cross-account responses")
		}
	}
}

func TestTutorCancelDuringProviderCall(t *testing.T) {
	s, db, uid, cookies, csrf := newNotesServer(t)
	s.secrets = mustCodec(t)
	ctx := t.Context()
	entered, release := make(chan struct{}), make(chan struct{})
	var calls atomic.Int32
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if calls.Add(1) == 1 {
			close(entered)
		}
		select {
		case <-release:
			w.Header().Set("Content-Type", "application/json")
			fmt.Fprint(w, "{\"choices\":[{\"finish_reason\":\"stop\",\"message\":{\"content\":\"late answer\"}}],\"usage\":{\"total_tokens\":33}}")
		case <-r.Context().Done():
		}
	}))
	defer provider.Close()
	// Always unblock the fixture before closing the test server.
	defer func() {
		select {
		case <-release:
		default:
			close(release)
		}
	}()
	t.Setenv("AIELTS_LOCAL_AI", "1")
	t.Setenv("AIELTS_MODEL_NAME", "fixture")
	t.Setenv("AIELTS_MODEL_URL", provider.URL)
	t.Setenv("AIELTS_MODEL_KEY", "")
	t.Setenv("AIELTS_MODEL_ALTERNATIVES", "")
	t.Setenv("AIELTS_TUTOR_DAILY_TOKENS", "1000000")
	var sess store.Session
	if err := db.First(&sess, "user_id = ?", uid).Error; err != nil {
		t.Fatal(err)
	}
	box, _ := s.planBackground(ctx, uid, sess.ID, uuid.NewString(), uuid.NewString(), "Reading course", "official", ielts.ConfiguredModel())
	if box == nil {
		t.Fatal("enqueue rejected")
	}
	box.Current.Steps = []string{"reading", "review"}
	box.Current.Outputs = []string{"saved lesson"}
	if err := store.WriteTutorMailbox(ctx, db, s.secrets, box, time.Now().UnixMilli()); err != nil {
		t.Fatal(err)
	}
	var row store.TutorQueue
	if err := db.First(&row, "user_id = ?", uid).Error; err != nil {
		t.Fatal(err)
	}
	done := make(chan struct{})
	go func() { defer close(done); s.runTutorCheckpoint(ctx, row) }()
	select {
	case <-entered:
	case <-time.After(15 * time.Second):
		t.Fatal("provider did not start")
	}
	active, err := store.ReadTutorMailbox(ctx, db, s.secrets, uid)
	if err != nil || active.Current == nil || active.Current.Status != "running" {
		t.Fatal("missing running checkpoint", err)
	}
	command, _ := json.Marshal(taskCommand{Account: userPublicID(t, db, uid), ID: active.Current.ID, Action: "cancel", Revision: active.Revision})
	var cancelled, conflicted atomic.Int32
	tutorBurst(12, func(_ int) {
		resp := jsonRequest(t, s, http.MethodPost, "/api/v1/agent/tasks", string(command), cookies, csrf)
		switch resp.Code {
		case http.StatusOK:
			cancelled.Add(1)
		case http.StatusConflict:
			conflicted.Add(1)
		default:
			t.Errorf("unexpected status %d", resp.Code)
		}
	})
	close(release)
	select {
	case <-done:
	case <-time.After(15 * time.Second):
		t.Fatal("worker did not exit")
	}
	s.runTutorCheckpoint(ctx, row)
	final, err := store.ReadTutorMailbox(ctx, db, s.secrets, uid)
	if err != nil || final.Current == nil || final.Current.Status != "cancelled" || final.Current.Result != "" || !slices.Equal(final.Current.Outputs, []string{"saved lesson"}) || final.Session != "" || final.TokenBinding != "" || cancelled.Load() != 1 || conflicted.Load() != 11 || calls.Load() != 1 {
		t.Fatal("late completion or duplicate cancellation", err)
	}
	t.Logf("cancel_requests=12 accepted=%d conflicts=%d provider_calls=%d", cancelled.Load(), conflicted.Load(), calls.Load())
}
