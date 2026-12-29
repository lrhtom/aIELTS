package web

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/lrhtom/aIELTS_backend/internal/ielts"
	"github.com/lrhtom/aIELTS_backend/internal/store"
)

func TestTutorJobLifecycle(t *testing.T) {
	s, db, uid, cookies, csrf := newNotesServer(t)
	s.secrets = mustCodec(t)
	var calls atomic.Int32
	fixture := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := calls.Add(1)
		body := fmt.Sprintf("step-%d", n)
		finish := "stop"
		if n == 1 {
			body = `{"steps":["read","practice"]}`
		}
		if n == 3 {
			finish = "length"
		}
		data, _ := json.Marshal(body)
		fmt.Fprintf(w, `{"choices":[{"finish_reason":%q,"message":{"content":%s}}],"usage":{"total_tokens":50}}`, finish, data)
	}))
	defer fixture.Close()
	t.Setenv("AIELTS_MODEL_NAME", "fixture")
	t.Setenv("AIELTS_MODEL_URL", fixture.URL)
	t.Setenv("AIELTS_MODEL_ALTERNATIVES", "")
	t.Setenv("AIELTS_TUTOR_DAILY_TOKENS", "1000000")
	var sess store.Session
	if err := db.Where("user_id=?", uid).First(&sess).Error; err != nil {
		t.Fatal(err)
	}
	ctx := t.Context()
	thread := uuid.NewString()
	box, _ := s.planBackground(ctx, uid, sess.ID, thread, uuid.NewString(), "private learner goal", "official", ielts.ConfiguredModel())
	if box == nil || store.WriteTutorMailbox(ctx, db, s.secrets, box, time.Now().UnixMilli()) != nil {
		t.Fatal("enqueue")
	}
	read := func() store.TutorMailbox {
		b, err := store.ReadTutorMailbox(ctx, db, s.secrets, uid)
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	step := func() store.TutorMailbox {
		var row store.TutorQueue
		if err := db.First(&row, "user_id=?", uid).Error; err != nil {
			t.Fatal(err)
		}
		if strings.Contains(row.Payload, "private learner goal") {
			t.Fatal("cleartext")
		}
		s.runTutorCheckpoint(ctx, row)
		s.runTutorCheckpoint(ctx, row)
		return read()
	}
	if job := step().Current; len(job.Steps) != 2 || job.Status != "queued" {
		t.Fatalf("plan %+v", job)
	}
	if job := step().Current; len(job.Outputs) != 1 || job.Outputs[0] != "step-2" {
		t.Fatal("duplicate execution")
	}
	stale := read()
	if job := step().Current; job.Status != "queued" || job.Retries != 1 || len(job.Outputs) != 1 {
		t.Fatalf("truncation %+v", job)
	}
	if err := store.WriteTutorMailbox(ctx, db, s.secrets, &stale, 0); err != store.ErrVersionConflict {
		t.Fatal("stale worker committed")
	}
	box2 := read()
	_, others, _ := createUserAndLogin(t, s, db, "seconduser")
	path := "/api/v1/agent/tasks"
	if r := jsonRequest(t, s, "GET", path, "", others, ""); r.Code != 200 || strings.Contains(r.Body.String(), "learner goal") {
		t.Fatal("account boundary", r.Code)
	}
	owner := userPublicID(t, db, uid)
	cmd := fmt.Sprintf(`{"account":%q,"id":%q,"action":"cancel","revision":%d}`, owner, box2.Current.ID, box2.Revision)
	if r := jsonRequest(t, s, "POST", path, cmd, cookies, ""); r.Code != 403 {
		t.Fatal("missing csrf", r.Code)
	}
	if job := step().Current; len(job.Outputs) != 2 || job.Outputs[1] != "step-4" || job.Retries != 0 || job.Outputs[0] != "step-2" {
		t.Fatal("bad resume")
	}
	final := step().Current
	if final.Status != "completed" || final.Result != "step-5" || calls.Load() != 5 {
		t.Fatalf("final %+v", final)
	}
	if r := jsonRequest(t, s, "POST", path, cmd, cookies, csrf); r.Code != 409 {
		t.Fatal("stale command", r.Code)
	}
	window := ielts.TutorWindow{Messages: []ielts.Message{{Role: "user", Content: final.Goal}, {Role: "assistant", Content: queuedReply}}}
	s.restoreTaskAnswers(context.Background(), uid, thread, &window)
	if window.Messages[1].Content != final.Result {
		t.Fatal("followup context")
	}
}

func TestTemplateBoundaries(t *testing.T) {
	s, db, _, admin, csrf := newNotesServer(t)
	s.secrets = mustCodec(t)
	_, student, token := createUserAndLogin(t, s, db, "student")
	path := "/api/v1/practice/templates"
	body := `{"source":"wr:private-id","skill":"writing","revision":0,"data":{"taskKind":"task2","prompt":"Discuss urban design","response":"private essay","feedback":"secret"}}`
	if r := jsonRequest(t, s, "PUT", path, body, student, token); r.Code != 403 {
		t.Fatal("non-admin publish", r.Code)
	}
	if r := jsonRequest(t, s, "PUT", path, body, admin, csrf); r.Code != 200 {
		t.Fatal("admin publish", r.Code)
	}
	if r := jsonRequest(t, s, "PUT", path, body, admin, csrf); r.Code != 409 {
		t.Fatal("overwrote new version", r.Code)
	}
	r := jsonRequest(t, s, "GET", path, "", student, "")
	if r.Code != 200 || strings.Contains(r.Body.String(), "private") || strings.Contains(r.Body.String(), "secret") || !strings.Contains(r.Body.String(), "urban design") {
		t.Fatal("catalog projection")
	}
	if r = jsonRequest(t, s, "PUT", path, `{"skill":"writing","revision":1,"source":""}`, admin, csrf); r.Code != 200 {
		t.Fatal("withdraw")
	}
	if r = jsonRequest(t, s, "GET", path, "", student, ""); strings.Contains(r.Body.String(), "urban design") {
		t.Fatal("withdrawn item visible")
	}
}

func TestStudyUpdatePolicy(t *testing.T) {
	now := time.Date(2026, 12, 28, 5, 0, 0, 0, time.UTC)
	plans := []byte(`{"plans":[{"id":"a"},{"id":"b"},{"id":"c"},{"id":"d"}]}`)
	if validStudyChange(nil, plans, false, now) || !validStudyChange(nil, plans, true, now) {
		t.Fatal("plan limit")
	}
	locked := []byte(`{"plans":[{"id":"a","lockedDay":"2026-12-28","dailyCount":10}]}`)
	if validStudyChange(locked, []byte(`{"plans":[{"id":"a","lockedDay":"2026-12-28","dailyCount":15}]}`), false, now) {
		t.Fatal("same day lock")
	}
	if validStudyChange(nil, []byte(`{"notebooks":[{"id":"1","entries":[{"word":" apple "},{"word":"Apple"}]}]}`), false, now) {
		t.Fatal("duplicate")
	}
	exam := func(status, response string) []byte {
		return []byte(fmt.Sprintf(`{"exams":[{"id":"one","parts":[{"skill":"reading","state":%q,"deadline":%d,"tasks":[{"id":"1","response":%q}]}]}]}`, status, now.UnixMilli(), response))
	}
	if !validStudyChange(exam("running", ""), exam("submitted", "a"), false, now.Add(time.Minute)) || validStudyChange(exam("running", ""), exam("submitted", "a"), false, now.Add(61*time.Second)) || validStudyChange(exam("submitted", "a"), exam("submitted", "b"), false, now) {
		t.Fatal("deadline or closed attempt")
	}
}

func TestWorkflowReceiptBoundaries(t *testing.T) {
	s, db, uid, cookies, _ := newNotesServer(t)
	s.secrets = mustCodec(t)
	_, other, _ := createUserAndLogin(t, s, db, "outsider")
	t.Setenv("AIELTS_MODEL_URL", "")
	t.Setenv("AIELTS_AUDIO_URL", "")
	t.Setenv("AIELTS_MODEL_ALLOWLIST", "")
	var calls atomic.Int32
	fixture := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		fmt.Fprint(w, `{"choices":[{"message":{"content":"{\"prompt\":\"hello\"}"}}],"usage":{"total_tokens":22}}`)
	}))
	defer fixture.Close()
	model := ielts.Model{Endpoint: fixture.URL, Name: "fixture"}
	input := ielts.WorkflowInput{Skill: "translate", Text: "你好"}
	key := workflowKey(uid, "generate", model, input, "demo")
	if key == workflowKey(uid+1, "generate", model, input, "demo") {
		t.Fatal("same key across users")
	}
	submit := func() {
		recorder := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(recorder)
		c.Request = httptest.NewRequest("POST", "/", nil)
		c.Request.Header.Set("X-Workflow-Slot", "demo")
		c.Header("X-Request-ID", uuid.NewString())
		s.workflowStart(c, uid, "generate", model, input)
		if recorder.Code != 202 && recorder.Code != 200 {
			t.Fatalf("job status %d", recorder.Code)
		}
	}
	submit()
	submit()
	endpoint := "/api/v1/workflows/jobs/" + key
	for range 100 {
		r := jsonRequest(t, s, "GET", endpoint, "", cookies, "")
		if r.Code == 202 {
			time.Sleep(20 * time.Millisecond)
			continue
		}
		if r.Code != 200 || !strings.Contains(r.Body.String(), "hello") {
			t.Fatalf("result %d %v", r.Code, r.Body.String())
		}
		if r = jsonRequest(t, s, "GET", endpoint, "", other, ""); r.Code != 404 {
			t.Fatalf("unexpected access %d", r.Code)
		}
		submit()
		if calls.Load() != 1 {
			t.Fatal("duplicate provider call")
		}
		return
	}
	t.Fatal("no result")
}

func TestHistoricalTutorCheckpoints(t *testing.T) {
	s, db, id, _, _ := newNotesServer(t)
	s.secrets = mustCodec(t)
	ctx := t.Context()
	thread := uuid.NewString()
	task := &store.TutorTask{ID: uuid.NewString(), Thread: thread, Status: "completed", Goal: "lesson", Result: "completed answer"}
	box := &store.TutorMailbox{UserID: id, Current: task}
	data, _ := json.Marshal(ielts.TutorWindow{Messages: []ielts.Message{{Role: "user", Content: task.Goal}, {Role: "assistant", Content: queuedReply}}})
	if err := store.SaveStudy(ctx, db, s.secrets, store.StudyValue{UserID: id, Name: "tutor:" + thread, Data: data}); err != nil {
		t.Fatal(err)
	}
	if err := s.saveTutorProgress(ctx, box, 0); err != nil {
		t.Fatal(err)
	}
	box.Current = &store.TutorTask{ID: uuid.NewString(), Status: "queued"}
	if err := store.WriteTutorMailbox(ctx, db, s.secrets, box, 1); err != nil {
		t.Fatal(err)
	}
	doc, err := store.LoadStudy(ctx, db, s.secrets, id, "tutor:"+thread)
	var history ielts.TutorWindow
	if err != nil || history.Load(doc.Data) != nil || history.Messages[1].Content != task.Result {
		t.Fatal("eviction must not erase a saved answer")
	}
}

func TestTutorStepRetryCheckpoint(t *testing.T) {
	task := &store.TutorTask{Updated: 1000, Outputs: []string{"done"}}
	for n := 1; n <= 10; n++ {
		wake := scheduleTutorStep(task, "temporary")
		if wake <= task.Updated || task.Status != "queued" || task.Retries != n || task.Problem != "" {
			t.Fatalf("retry %d %+v", n, task)
		}
	}
	if scheduleTutorStep(task, "format") != 0 || task.Status != "failed" || task.Problem != "format" || task.Retries != 10 {
		t.Fatal("retry limit")
	}
	if scheduleTutorStep(task, "") == 0 || task.Retries != 0 || task.Outputs[0] != "done" {
		t.Fatal("step reset")
	}
	for _, stop := range []string{"unknown", "quota", "model", "access", "provider", "interrupted"} {
		if scheduleTutorStep(task, stop) != 0 || task.Retries != 0 {
			t.Fatal(stop)
		}
	}
}
